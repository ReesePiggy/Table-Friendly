/**
 * Table Friendly - Main Entry Point
 * Initialises adapter detection, wires events, and starts MutationObserver.
 */
(function () {
  'use strict';

  const FALLBACK_GRID_PATTERNS = [
    { selector: '.waffle, .waffle-editor', index: 0 },
    { selector: '.feishu-grid, .feishu-spreadsheet, .lark-spreadsheet, .lark-grid, .lark-sheet, [data-sheet-id]', index: 1 },
    { selector: '[role="grid"]', index: 2 },
    { selector: 'table', index: 3 },
  ];
  const OBSERVE_GRID_SELECTOR = '.waffle, .feishu-grid, [role="grid"], table';
  const ATTACH_RETRY_DELAYS = [0, 1500, 4000];
  const ADAPTER_DETECT_DEBOUNCE_MS = 1000;

  let spreadsheet = null;
  let eventsBound = false;
  let latestRowSnapshot = null;
  let lastFallbackRowSignature = '';
  const copiedRowCacheByTableKey = new Map();
  const state = window.TFState;
  window.TFCopiedRowCache = window.TFCopiedRowCache || {
    get(tableKey) {
      return copiedRowCacheByTableKey.get(tableKey) || null;
    },
    set(tableKey, rowValues) {
      if (!tableKey || !Array.isArray(rowValues)) return;
      copiedRowCacheByTableKey.set(tableKey, rowValues.slice());
    }
  };

  /**
   * Instantiate adapter classes in order and return the first detected one.
   * @returns {TableAdapter | null}
   */
  function detectFromRegistry(registry) {
    for (const AdapterClass of registry) {
      try {
        const instance = new AdapterClass();
        if (instance.detect()) return instance;
      } catch (e) {
        // Skip broken adapters without failing the chain.
      }
    }
    return null;
  }

  /**
   * Scan known DOM patterns as a fallback when detect() methods fail.
   * @param {Function[]} registry
   * @returns {TableAdapter | null}
   */
  function detectFromDomPatterns(registry) {
    for (const { selector, index } of FALLBACK_GRID_PATTERNS) {
      if (!document.querySelector(selector) || !registry[index]) continue;
      try {
        return new registry[index]();
      } catch (e) {
        // Continue trying the remaining fallback patterns.
      }
    }
    return null;
  }

  /**
   * Detect which adapter can handle the current page.
   * @returns {TableAdapter | null}
   */
  function detectAdapter() {
    const registry = window.TFAdapterRegistry || [];
    return detectFromRegistry(registry) || detectFromDomPatterns(registry);
  }

  function getFallbackHeaders(adapter) {
    const colCount = adapter.getColumnCount();
    if (colCount <= 0) return [];
    return Array.from({ length: colCount }, (_, i) => `列 ${i + 1}`);
  }

  function getTableKeyForContext(adapter, rowIdx) {
    try {
      const key = adapter.getTableKey(rowIdx);
      return key || `${adapter.name}::default`;
    } catch (e) {
      return `${adapter.name}::default`;
    }
  }

  function ensureAdapterState(adapter, tableKey) {
    state.setCurrentTableKey(tableKey);
    const previousAdapterName = state.getAdapterName();
    const adapterChanged = !!previousAdapterName && previousAdapterName !== adapter.name;

    state.setAdapterName(adapter.name);

    if (adapterChanged) {
      state.setHeaders([]);
      state.setVisibleCols([]);
    }

    if (!state.hasHeaders()) {
      const headers = adapter.getHeaders();
      const usableHeaders = headers.length ? headers : getFallbackHeaders(adapter);
      if (usableHeaders.length) {
        state.setHeaders(usableHeaders);
        state.save();
      }
      return;
    }
  }

  function buildActiveRowSnapshot(adapter, rowIdx) {
    if (rowIdx == null || rowIdx < 0) return null;
    const tableKey = getTableKeyForContext(adapter, rowIdx);
    ensureAdapterState(adapter, tableKey);
    const headers = state.getHeaders();
    if (!headers.length) return null;
    const rowData = adapter.getAllRows().find(r => r.index === rowIdx);
    const values = headers.map((_, colIdx) => {
      if (rowData?.cells?.[colIdx]) {
        return rowData.cells[colIdx].textContent.trim();
      }
      return adapter.getCell(rowIdx, colIdx);
    });
    const hasRealValues = values.some(v => String(v || '').trim() !== '');
    if (!hasRealValues) {
      const copiedRow = window.TFCopiedRowCache.get(tableKey);
      if (Array.isArray(copiedRow) && copiedRow.length > 0) {
        for (let i = 0; i < headers.length; i += 1) {
          values[i] = String(copiedRow[i] || '').trim();
        }
      }
    }
    return {
      adapterName: adapter.name,
      tableKey,
      rowIndex: rowIdx,
      rowKey: typeof adapter.getRowKey === 'function' ? adapter.getRowKey(rowIdx) : String(rowIdx),
      headers,
      values,
      visibleCols: Array.from(state.getVisibleCols()),
      timestamp: Date.now(),
    };
  }

  function resolveRowIndexFromSelection(adapter) {
    if (typeof adapter.getCurrentRowIndex === 'function') {
      const custom = adapter.getCurrentRowIndex();
      if (adapter._isValidDataRowIndex(custom)) return custom;
    }
    const candidateSelectors = [
      '[aria-selected="true"]',
      '[data-selected="true"]',
      '.selected',
      '.is-selected',
      '.active',
      '.current',
    ];
    const candidates = [];
    const activeEl = document.activeElement;
    if (activeEl) candidates.push(activeEl);
    candidateSelectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((el) => candidates.push(el));
    });

    for (const el of candidates) {
      if (!el || typeof el.closest !== 'function') continue;
      const rowEl = el.closest('[data-row], [role="row"], tr');
      if (!rowEl) continue;
      try {
        const rowIdx = adapter._parseRowIndex(rowEl);
        if (adapter._isValidDataRowIndex(rowIdx)) {
          return rowIdx;
        }
      } catch (e) {
        // ignore parse failures
      }
    }
    return null;
  }

  function getBestActiveRowSnapshot() {
    const adapter = spreadsheet || detectAdapter();
    if (!adapter) return latestRowSnapshot;
    spreadsheet = adapter;

    // First prefer explicit live selection, then cached snapshot.
    const selectedIdx = resolveRowIndexFromSelection(adapter);
    if (selectedIdx != null) {
      const snapshot = buildActiveRowSnapshot(adapter, selectedIdx);
      if (snapshot) {
        latestRowSnapshot = snapshot;
        return latestRowSnapshot;
      }
    }
    return latestRowSnapshot;
  }

  function bindAdapterEvents(adapter) {
    adapter.onRowHover((rowIdx) => {
      if (rowIdx < 0) {
        window.TFPanel.hide(150);
        return;
      }
      const tableKey = getTableKeyForContext(adapter, rowIdx);
      ensureAdapterState(adapter, tableKey);
      latestRowSnapshot = buildActiveRowSnapshot(adapter, rowIdx);
      window.TFPanel.cancelHide();
      window.TFPanel.showRow(rowIdx, adapter);
    });

    adapter.onRowClick((rowIdx) => {
      const tableKey = getTableKeyForContext(adapter, rowIdx);
      ensureAdapterState(adapter, tableKey);
      latestRowSnapshot = buildActiveRowSnapshot(adapter, rowIdx);
      window.TFPanel.cancelHide();
      window.TFPanel.showRow(rowIdx, adapter);
    });
  }

  function resolveRowFromEventTarget(adapter, target) {
    if (!target) return null;
    if (typeof adapter.resolveRowIndexFromEventTarget === 'function') {
      const customIdx = adapter.resolveRowIndexFromEventTarget(target);
      if (adapter._isValidDataRowIndex(customIdx)) {
        const tableKey = getTableKeyForContext(adapter, customIdx);
        return { rowIdx: customIdx, tableKey };
      }
    }
    if (typeof target.composedPath === 'function') {
      const path = target.composedPath();
      for (const node of path) {
        if (!node || node === window || node === document || typeof node.closest !== 'function') continue;
        const fromPath = typeof adapter.resolveRowIndexFromEventTarget === 'function'
          ? adapter.resolveRowIndexFromEventTarget(node)
          : null;
        if (adapter._isValidDataRowIndex(fromPath)) {
          const tableKey = getTableKeyForContext(adapter, fromPath);
          return { rowIdx: fromPath, tableKey };
        }
      }
    }
    if (typeof target.closest !== 'function') return null;
    const rowEl = target.closest('[data-row], [aria-rowindex], [role="row"], tr');
    if (!rowEl) return null;
    try {
      const rowIdx = adapter._parseRowIndex(rowEl);
      if (!adapter._isValidDataRowIndex(rowIdx)) return null;
      const tableKey = getTableKeyForContext(adapter, rowIdx);
      return { rowIdx, tableKey };
    } catch (e) {
      return null;
    }
  }

  function setupGlobalRowTracking() {
    const tryEmitFromTarget = (target, source) => {
      const adapter = spreadsheet || detectAdapter();
      if (!adapter) return;
      spreadsheet = adapter;
      const row = resolveRowFromEventTarget(adapter, target);
      if (!row) {
        return;
      }
      const signature = `${row.tableKey}::${row.rowIdx}`;
      if (signature === lastFallbackRowSignature && source === 'hover') return;
      lastFallbackRowSignature = signature;
      ensureAdapterState(adapter, row.tableKey);
      latestRowSnapshot = buildActiveRowSnapshot(adapter, row.rowIdx);
      window.TFPanel.cancelHide();
      window.TFPanel.showRow(row.rowIdx, adapter);
    };

    document.addEventListener('mousemove', (event) => {
      tryEmitFromTarget(event.target, 'hover');
    }, { passive: true });

    document.addEventListener('click', (event) => {
      tryEmitFromTarget(event.target, 'click');
    });

    // Hard fallback for virtualized sheets (Feishu/Google):
    // poll active selection even when hover/click events are swallowed.
    setInterval(() => {
      const adapter = spreadsheet || detectAdapter();
      if (!adapter) return;
      const selectedIdx = resolveRowIndexFromSelection(adapter);
      if (!adapter._isValidDataRowIndex(selectedIdx)) return;
      const row = {
        rowIdx: selectedIdx,
        tableKey: getTableKeyForContext(adapter, selectedIdx),
      };
      const signature = `${row.tableKey}::${row.rowIdx}`;
      if (signature === lastFallbackRowSignature) return;
      lastFallbackRowSignature = signature;
      ensureAdapterState(adapter, row.tableKey);
      latestRowSnapshot = buildActiveRowSnapshot(adapter, row.rowIdx);
      window.TFPanel.cancelHide();
      window.TFPanel.showRow(row.rowIdx, adapter);
    }, 900);
  }

  function setupClipboardHeaderLearning() {
    const splitCells = (line) => {
      const text = String(line || '').trim();
      if (!text) return [];
      let cells = text.split('\t').map(s => String(s || '').trim());
      if (cells.length < 2) {
        cells = text.split(/[，,]/).map(s => String(s || '').trim());
      }
      if (cells.length < 2) {
        cells = text.split(/\s{2,}/).map(s => String(s || '').trim());
      }
      return cells;
    };

    const parseRows = (raw) => {
      const normalized = String(raw || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .trim();
      if (!normalized) return [];
      return normalized
        .split('\n')
        .map(splitCells)
        .filter((cells) => cells.length > 0);
    };

    const normalized = (v) => String(v || '').trim().toLowerCase();
    const isPlaceholderHeader = (v) => {
      const s = String(v || '').trim();
      if (!s) return true;
      return /^列\s*\d+$/i.test(s) || /^column\s*\d+$/i.test(s);
    };
    const hasMeaningfulHeaders = (headers) => {
      if (!Array.isArray(headers) || headers.length === 0) return false;
      return headers.some(h => !isPlaceholderHeader(h));
    };
    const isLikelyHeaderRow = (candidate, existingHeaders) => {
      if (!Array.isArray(candidate) || candidate.length < 2) return false;
      if (!Array.isArray(existingHeaders) || existingHeaders.length === 0) return true;
      const size = Math.min(candidate.length, existingHeaders.length);
      if (size <= 0) return false;
      let same = 0;
      for (let i = 0; i < size; i += 1) {
        if (normalized(candidate[i]) && normalized(candidate[i]) === normalized(existingHeaders[i])) {
          same += 1;
        }
      }
      return same / size >= 0.5;
    };

    const learnFromRows = (rows, source) => {
      const adapter = spreadsheet || detectAdapter();
      if (!adapter || !Array.isArray(rows) || rows.length === 0) return;
      const selectedIdx = resolveRowIndexFromSelection(adapter);
      const tableKey = getTableKeyForContext(adapter, selectedIdx);
      ensureAdapterState(adapter, tableKey);
      const existingHeaders = state.getHeaders();

      const headerCandidate = rows[0] || [];
      const rowCandidate = rows.length > 1 ? rows[1] : rows[0];
      const canOverwriteHeaders = !hasMeaningfulHeaders(existingHeaders);
      const shouldLearnHeader = canOverwriteHeaders &&
        (
          !existingHeaders.length ||
          rows.length > 1 ||
          isLikelyHeaderRow(headerCandidate, existingHeaders)
        );

      if (shouldLearnHeader) {
        const headers = headerCandidate.map((cell, i) => String(cell || '').trim() || `列 ${i + 1}`);
        if (headers.length > 0) {
          state.setHeaders(headers);
          state.resetVisibleCols();
          state.setAdapterName(adapter.name);
          state.save();
          if (rows.length > 1 && Array.isArray(rowCandidate) && rowCandidate.length > 0) {
            window.TFCopiedRowCache.set(tableKey, rowCandidate);
          }
          if (window.TFPanel && typeof window.TFPanel.refresh === 'function') {
            window.TFPanel.refresh();
          }
          return;
        }
      }

      if (Array.isArray(rowCandidate) && rowCandidate.length > 0) {
        window.TFCopiedRowCache.set(tableKey, rowCandidate);
        const snapshot = buildActiveRowSnapshot(adapter, selectedIdx);
        if (snapshot) {
          latestRowSnapshot = snapshot;
          if (window.TFPanel && typeof window.TFPanel.showRow === 'function') {
            window.TFPanel.showRow(selectedIdx, adapter);
          } else if (window.TFPanel && typeof window.TFPanel.refresh === 'function') {
            window.TFPanel.refresh();
          }
        }
      }
    };

    const learnFromRawText = (rawText, source) => {
      const rows = parseRows(rawText);
      if (rows.length === 0) return;
      learnFromRows(rows, source);
    };

    const tryReadClipboardAsync = (source) => {
      setTimeout(async () => {
        try {
          const text = await navigator.clipboard.readText();
          learnFromRawText(text, source);
        } catch (e) {
          // ignore clipboard permission/runtime failures
        }
      }, 50);
    };

    document.addEventListener('copy', (event) => {
      const directText = event?.clipboardData?.getData('text/plain') || '';
      if (directText) {
        learnFromRawText(directText, 'copy-event');
      }
      tryReadClipboardAsync('clipboard-read');
    }, true);

    document.addEventListener('keydown', (event) => {
      const key = String(event.key || '').toLowerCase();
      if (key !== 'c') return;
      if (!event.metaKey && !event.ctrlKey) return;
      tryReadClipboardAsync('copy-shortcut');
    }, true);
  }

  function tryAttach() {
    if (eventsBound) return;

    const adapter = detectAdapter();
    if (!adapter) return;

    spreadsheet = adapter;
    const tableKey = getTableKeyForContext(adapter);
    ensureAdapterState(adapter, tableKey);
    bindAdapterEvents(adapter);
    eventsBound = true;
    console.log(`[Table Friendly] Adapter: ${adapter.name}, Headers: ${state.getHeaders().length}`);
  }

  function handleColumnsUpdate(msg) {
    if (msg?.tableKey) {
      state.setCurrentTableKey(msg.tableKey);
    }
    if (msg.headers) state.setHeaders(msg.headers);
    if (Array.isArray(msg.visibleCols)) state.setVisibleCols(msg.visibleCols);
    state.save();
    window.TFPanel.refresh();
    return { ok: true };
  }

  function handlePing() {
    const adapter = spreadsheet || detectAdapter();
    if (!adapter) return null;
    return {
      ok: true,
      name: state.getAdapterName() || adapter.name || 'unknown',
      tableKey: state.getCurrentTableKey(),
    };
  }

  function handleSetLang(msg) {
    if (msg.lang) {
      try {
        chrome.storage.local.set({ tf_lang: msg.lang });
      } catch (e) {
        // Ignore storage errors on restricted pages/tests.
      }
      if (window.TFPanel && typeof window.TFPanel.setLang === 'function') {
        window.TFPanel.setLang(msg.lang);
      }
    }
    return { ok: true };
  }

  function handleGetColumns() {
    const adapter = spreadsheet || detectAdapter();
    if (!adapter) return null;
    return {
      ok: true,
      name: state.getAdapterName() || 'unknown',
      tableKey: state.getCurrentTableKey(),
      headers: state.getHeaders(),
      visibleCols: Array.from(state.getVisibleCols()),
    };
  }

  function handleGetActiveRow() {
    const row = getBestActiveRowSnapshot();
    if (!row) return null;
    return {
      ok: true,
      row,
    };
  }

  function handleFrameProbe() {
    const gridCount = document.querySelectorAll('[role="grid"]').length;
    const tableCount = document.querySelectorAll('table').length;
    const dataRowCount = document.querySelectorAll('[data-row]').length;
    const ariaRowCount = document.querySelectorAll('[aria-rowindex]').length;
    const gridCellCount = document.querySelectorAll('[role="gridcell"]').length;
    const adapter = detectAdapter();
    let activeRowIndex = null;
    if (adapter && typeof adapter.getCurrentRowIndex === 'function') {
      try {
        const idx = adapter.getCurrentRowIndex();
        if (adapter._isValidDataRowIndex(idx)) activeRowIndex = idx;
      } catch (e) {
        // ignore adapter errors and leave activeRowIndex null
      }
    }
    return {
      ok: true,
      hasAdapter: !!adapter,
      adapterName: adapter?.name || '',
      gridCount,
      gridCellCount,
      tableCount,
      dataRowCount,
      ariaRowCount,
      activeRowIndex,
      url: location.href,
      path: location.pathname,
    };
  }

  function setupMessaging() {
    const handlers = {
      TF_UPDATE_COLUMNS: handleColumnsUpdate,
      TF_PING: handlePing,
      TF_SET_LANG: handleSetLang,
      TF_GET_COLUMNS: handleGetColumns,
      TF_GET_ACTIVE_ROW: handleGetActiveRow,
      TF_FRAME_PROBE: handleFrameProbe,
    };

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      const handler = handlers[msg?.type];
      if (!handler) return true;
      const result = handler(msg);
      if (result == null) return false;
      sendResponse(result);
      return true;
    });
  }

  function observeNewContent() {
    let debounceTimer = null;
    const observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!document.querySelector(OBSERVE_GRID_SELECTOR)) return;
        const newAdapter = detectAdapter();
        if (newAdapter && newAdapter.name !== (spreadsheet?.name || '')) {
          // Adapter changed (e.g. SPA navigation), re-attach.
          eventsBound = false;
          tryAttach();
        }
      }, ADAPTER_DETECT_DEBOUNCE_MS);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    const adapter = detectAdapter();
    if (!adapter) {
      console.log('[Table Friendly] No supported table/spreadsheet detected on this page.');
    }

    // Load persisted state before binding UI interactions.
    window.TFState.load(() => {
      ATTACH_RETRY_DELAYS.forEach((delay) => {
        if (delay === 0) {
          tryAttach();
          return;
        }
        setTimeout(tryAttach, delay);
      });
    });

    setupMessaging();
    observeNewContent();
    setupGlobalRowTracking();
    setupClipboardHeaderLearning();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
