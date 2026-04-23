/**
 * Table Friendly - Floating Panel
 * Creates and manages the floating panel that shows row data.
 * Exposed as window.TFPanel.
 */
(function () {
  'use strict';

  const { escapeHtml } = window.TFUtils;
  let currentLang = 'en';

  const I18N = {
    en: {
      pickCols: 'Columns ▾',
      pickColsOpen: 'Columns ▴',
      pickColsTitle: 'Choose visible columns',
      selectAll: 'Select All',
      clearAll: 'Clear',
      close: 'Close',
      noColumns: 'No columns detected',
      selectAtLeastOne: 'Please select at least one column',
      hideCol: 'Hide this column',
      rowHint: 'Row {row} · {visible}/{total} selected · click "✕" to hide',
      resizePanel: 'Drag to resize panel',
      resizeCols: 'Drag to resize column width',
      emptyCell: '(empty)',
      colN: 'Column {n}',
      selectAllCols: 'Select all columns',
      clearAllCols: 'Clear all columns',
      pin: 'Pin',
      unpin: 'Unpin',
    },
    'zh-CN': {
      pickCols: '选列 ▾',
      pickColsOpen: '选列 ▴',
      pickColsTitle: '选择显示的列',
      selectAll: '全选',
      clearAll: '清空',
      close: '关闭',
      noColumns: '未检测到列名',
      selectAtLeastOne: '请至少选择一个列',
      hideCol: '隐藏此列',
      rowHint: '第 {row} 行 · 已选 {visible}/{total} 列 · 点击「✕」隐藏列',
      resizePanel: '拖拽调整窗口大小',
      resizeCols: '拖拽调整整体列宽',
      emptyCell: '(空)',
      colN: '列 {n}',
      selectAllCols: '全选列',
      clearAllCols: '清空列',
      pin: '固定',
      unpin: '取消固定',
    }
  };

  let panelEl = null;
  let activeRowIndex = -1;
  let hideTimer = null;
  let docClickHandler = null;
  let isResizing = false;
  let isDragging = false;
  let hasManualPosition = false;
  let isPinned = false;
  let dismissedRowSignature = '';
  /** @type {TableAdapter|null} */
  let currentAdapter = null;
  const DEFAULT_PANEL_WIDTH = 420;
  const DEFAULT_PANEL_HEIGHT = 360;
  const MIN_PANEL_WIDTH = 320;
  const MIN_PANEL_HEIGHT = 220;

  // ── Public API ───────────────────────────────────────────────────────────────

  window.TFPanel = {
    /**
     * Show the panel for a given row.
     * @param {number} rowIndex
     * @param {TableAdapter} adapter
     */
    showRow(rowIndex, adapter) {
      if (isResizing) return;
      const nextSignature = `${adapter?.name || ''}::${rowIndex}`;
      if (dismissedRowSignature && dismissedRowSignature === nextSignature) return;
      currentAdapter = adapter;
      activeRowIndex = rowIndex;
      ensurePanel();

      const state = window.TFState;
      const tableKey = typeof adapter.getTableKey === 'function'
        ? (adapter.getTableKey(rowIndex) || `${adapter.name}::default`)
        : `${adapter.name}::default`;
      if (typeof state.setCurrentTableKey === 'function') {
        state.setCurrentTableKey(tableKey);
      }

      if (!state.hasHeaders()) {
        let h = adapter.getHeaders();
        if (!h.length && typeof adapter.getRowValues === 'function') {
          const rowValues = adapter.getRowValues(rowIndex, 0);
          if (Array.isArray(rowValues) && rowValues.length) {
            h = rowValues.map((_, i) => t('colN', { n: i + 1 }));
          }
        }
        if (!h.length) {
          const colCount = adapter.getColumnCount();
          if (colCount > 0) {
            h = Array.from({ length: colCount }, (_, i) => t('colN', { n: i + 1 }));
          } else {
            h = inferHeadersFromDOM();
          }
        }
        state.setHeaders(h);
        state.setAdapterName(adapter.name);
        state.save();
      }
      dismissedRowSignature = '';

      renderPanel();
      if (isPinned) {
        applyPinnedLayout();
      } else if (!hasManualPosition) {
        positionPanel();
      } else {
        keepPanelInViewport();
      }
      panelEl.classList.add('tf-visible');
    },

    /**
     * Hide the panel with an optional delay.
     * @param {number} [delay=0] - Delay in ms
     */
    hide(delay = 0, manual = false) {
      if (!manual && (isDragging || isResizing)) return;
      clearTimeout(hideTimer);
      if (delay > 0) {
        hideTimer = setTimeout(() => doHide(manual), delay);
      } else {
        doHide(manual);
      }
    },

    /**
     * Cancel a pending hide (e.g. when mouse re-enters panel).
     */
    cancelHide() {
      clearTimeout(hideTimer);
    },

    /**
     * Re-render the panel (e.g. after state change from messaging).
     */
    refresh() {
      if (panelEl && activeRowIndex >= 0 && currentAdapter) {
        renderPanel();
      }
    },
    setLang(lang) {
      currentLang = I18N[lang] ? lang : 'en';
      if (panelEl && activeRowIndex >= 0 && currentAdapter) {
        renderPanel();
      }
    },

    /**
     * Clean up panel DOM and listeners (for testing).
     */
    destroy() {
      if (docClickHandler) {
        document.removeEventListener('click', docClickHandler);
        docClickHandler = null;
      }
      if (panelEl) {
        panelEl.remove();
        panelEl = null;
      }
      activeRowIndex = -1;
      currentAdapter = null;
    }
  };

  // ── Private ──────────────────────────────────────────────────────────────────

  function doHide(manual = false) {
    if (isPinned && !manual) return;
    if (manual && currentAdapter && activeRowIndex >= 0) {
      dismissedRowSignature = `${currentAdapter.name}::${activeRowIndex}`;
    }
    activeRowIndex = -1;
    if (panelEl) panelEl.classList.remove('tf-visible');
  }

  function ensurePanel() {
    if (panelEl) return;
    panelEl = document.createElement('div');
    panelEl.id = 'tf-panel';
    panelEl.addEventListener('mouseenter', () => window.TFPanel.cancelHide());
    panelEl.addEventListener('mouseleave', () => {
      if (isDragging || isResizing) return;
      if (!isPinned) window.TFPanel.hide(150);
    });
    document.body.appendChild(panelEl);
    applySavedPanelSize();
    loadLanguage();

    // Global click listener to close column picker dropdown
    docClickHandler = (e) => {
      if (!panelEl) return;
      const picker = panelEl.querySelector('#tf-col-picker');
      const pickerBtn = panelEl.querySelector('#tf-col-picker-btn');
      if (!picker || !pickerBtn) return;
      if (picker.style.display !== 'none' && !picker.contains(e.target)) {
        picker.style.display = 'none';
        pickerBtn.textContent = t('pickCols');
      }
    };
    document.addEventListener('click', docClickHandler);
  }

  function renderPanel() {
    if (!currentAdapter || activeRowIndex < 0) return;

    const state = window.TFState;
    const headers = state.getHeaders();
    const visibleCols = state.getVisibleCols();
    const visible = Array.from(visibleCols);

    // Read cell values for the active row
    const allRows = currentAdapter.getAllRows();
    const rowData = allRows.find(r => r.index === activeRowIndex);

    const values = headers.map((_, colIdx) => {
      if (rowData?.cells?.[colIdx]) {
        return rowData.cells[colIdx].textContent.trim();
      }
      return currentAdapter.getCell(activeRowIndex, colIdx);
    });
    const hasAnyValue = values.some(v => String(v || '').trim() !== '');
    if (!hasAnyValue && typeof currentAdapter.getRowValues === 'function') {
      const fromAdapter = currentAdapter.getRowValues(activeRowIndex, headers.length);
      if (Array.isArray(fromAdapter) && fromAdapter.length > 0) {
        for (let i = 0; i < headers.length; i += 1) {
          values[i] = (fromAdapter[i] || '').trim();
        }
      }
    }
    const hasValueAfterAdapterFallback = values.some(v => String(v || '').trim() !== '');
    if (!hasValueAfterAdapterFallback && window.TFCopiedRowCache) {
      let tableKey = '';
      try {
        tableKey = typeof currentAdapter.getTableKey === 'function'
          ? (currentAdapter.getTableKey(activeRowIndex) || '')
          : '';
      } catch (e) {
        tableKey = '';
      }
      const cachedRow = window.TFCopiedRowCache.get(tableKey);
      if (Array.isArray(cachedRow) && cachedRow.length > 0) {
        for (let i = 0; i < headers.length; i += 1) {
          values[i] = (cachedRow[i] || '').trim();
        }
      }
    }

    panelEl.innerHTML = `
      <div class="tf-header">
        <div class="tf-title">${escapeHtml(currentAdapter.name)}</div>
        <div class="tf-controls">
          <button class="tf-btn tf-btn-sm" id="tf-pin-toggle" title="${isPinned ? t('unpin') : t('pin')}">${isPinned ? t('unpin') : t('pin')}</button>
          <button class="tf-btn tf-btn-sm tf-col-picker-btn" id="tf-col-picker-btn" title="${t('pickColsTitle')}">${t('pickCols')}</button>
          <button class="tf-btn tf-btn-sm" id="tf-select-all" title="${t('selectAllCols')}">${t('selectAll')}</button>
          <button class="tf-btn tf-btn-sm" id="tf-deselect-all" title="${t('clearAllCols')}">${t('clearAll')}</button>
          <button class="tf-btn tf-btn-close" id="tf-close" title="${t('close')}">✕</button>
        </div>
      </div>
      <div class="tf-col-picker" id="tf-col-picker" style="display:none">
        ${headers.map((h, i) => `
          <label class="tf-col-picker-item${visibleCols.has(i) ? ' active' : ''}" data-col="${i}">
            <input type="checkbox" ${visibleCols.has(i) ? 'checked' : ''} />
            <span>${escapeHtml(h || t('colN', { n: i + 1 }))}</span>
          </label>
        `).join('')}
        ${!headers.length ? `<div class="tf-col-picker-empty">${t('noColumns')}</div>` : ''}
      </div>
      <div class="tf-body" id="tf-body">
        ${visible.length === 0 ? `<div class="tf-empty-hint">${t('selectAtLeastOne')}</div>` : ''}
        ${visible.map((colIdx) => {
          const label = headers[colIdx];
          const val = values[colIdx] || '';
          return `
            <div class="tf-row" data-col="${colIdx}">
              <div class="tf-row-head">
                <div class="tf-label" title="${escapeHtml(label)}">${escapeHtml(label)}</div>
                <button class="tf-hide-col" data-col="${colIdx}" title="${t('hideCol')}">✕</button>
              </div>
              <div class="tf-value" title="${escapeHtml(val)}">
                ${val ? escapeHtml(val) : `<span class="tf-empty">${t('emptyCell')}</span>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="tf-footer">
        <span class="tf-hint">${t('rowHint', { row: activeRowIndex + 1, visible: visible.length, total: headers.length })}</span>
      </div>
      <div class="tf-resize-zone tf-resize-zone-n" data-resize-dir="n" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-e" data-resize-dir="e" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-s" data-resize-dir="s" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-w" data-resize-dir="w" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-ne" data-resize-dir="ne" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-se" data-resize-dir="se" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-sw" data-resize-dir="sw" title="${t('resizePanel')}"></div>
      <div class="tf-resize-zone tf-resize-zone-nw" data-resize-dir="nw" title="${t('resizePanel')}"></div>
    `;

    bindPanelEvents();
  }

  function bindPanelEvents() {
    const state = window.TFState;

    // Column picker toggle
    const pickerBtn = panelEl.querySelector('#tf-col-picker-btn');
    const picker = panelEl.querySelector('#tf-col-picker');

    pickerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = picker.style.display !== 'none';
      picker.style.display = isOpen ? 'none' : 'block';
      pickerBtn.textContent = isOpen ? t('pickCols') : t('pickColsOpen');
    });
    picker.addEventListener('click', e => e.stopPropagation());

    // Column picker checkboxes
    picker.querySelectorAll('.tf-col-picker-item').forEach(item => {
      item.addEventListener('click', () => {
        const col = Number.parseInt(item.dataset.col, 10);
        const vc = state.getVisibleCols();
        if (vc.has(col)) {
          vc.delete(col);
        } else {
          vc.add(col);
        }
        state.save();
        renderPanel();
      });
    });

    // Per-row hide buttons
    panelEl.querySelectorAll('.tf-hide-col').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const col = Number.parseInt(btn.dataset.col, 10);
        state.getVisibleCols().delete(col);
        state.save();
        renderPanel();
      });
    });

    // Select all
    panelEl.querySelector('#tf-select-all').addEventListener('click', () => {
      state.resetVisibleCols();
      state.save();
      renderPanel();
    });

    // Deselect all
    panelEl.querySelector('#tf-deselect-all').addEventListener('click', () => {
      state.getVisibleCols().clear();
      state.save();
      renderPanel();
    });

    // Close button
    panelEl.querySelector('#tf-close').addEventListener('click', () => {
      window.TFPanel.hide(0, true);
    });

    const pinBtn = panelEl.querySelector('#tf-pin-toggle');
    if (pinBtn) {
      pinBtn.classList.toggle('tf-btn-pin-active', isPinned);
      pinBtn.addEventListener('click', () => {
        setPinned(!isPinned);
      });
    }

    panelEl.querySelectorAll('.tf-resize-zone').forEach((zone) => {
      zone.addEventListener('mousedown', startResize);
    });

    const header = panelEl.querySelector('.tf-header');
    if (header) {
      header.addEventListener('mousedown', startDrag);
    }
  }

  function positionPanel() {
    if (!currentAdapter || !panelEl) return;

    let refCell = null;
    const allRows = currentAdapter.getAllRows();
    const row = allRows.find(r => r.index === activeRowIndex);

    if (row?.cells?.[0]) {
      refCell = row.cells[0];
    } else {
      // Fallback: scan DOM for first cell of this row
      refCell = document.querySelector(
        `[data-row="${activeRowIndex}"] .cell, ` +
        `[data-row="${activeRowIndex}"] [role="gridcell"], ` +
        `[data-row="${activeRowIndex}"].cell, ` +
        `[data-row="${activeRowIndex}"] td, ` +
        `[data-row="${activeRowIndex}"] .grid-cell`
      );
    }

    const rect = refCell?.getBoundingClientRect() || {
      top: 12,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      bottom: 12,
    };
    const panelWidth = panelEl.offsetWidth || DEFAULT_PANEL_WIDTH;
    const rightGap = 12;
    // Default placement: stick to right side for consistent reading flow.
    let left = window.scrollX + window.innerWidth - panelWidth - rightGap;
    let top = rect.top + window.scrollY;

    panelEl.style.left = left + 'px';
    panelEl.style.top = top + 'px';
    panelEl.style.maxHeight = (window.innerHeight - 20) + 'px';
    keepPanelInViewport();
  }

  function applySavedPanelSize() {
    const saved = window.TFState.getPanelSize();
    const width = saved?.width || DEFAULT_PANEL_WIDTH;
    const height = saved?.height || DEFAULT_PANEL_HEIGHT;
    panelEl.style.width = clamp(width, MIN_PANEL_WIDTH, window.innerWidth - 20) + 'px';
    panelEl.style.height = clamp(height, MIN_PANEL_HEIGHT, window.innerHeight - 20) + 'px';
  }

  function startResize(e) {
    e.preventDefault();
    e.stopPropagation();
    const dir = e.currentTarget?.dataset?.resizeDir || 'se';
    isResizing = true;
    const startX = e.clientX;
    const startY = e.clientY;
    const rect = panelEl.getBoundingClientRect();
    const startLeft = rect.left + window.scrollX;
    const startTop = rect.top + window.scrollY;
    const startWidth = panelEl.offsetWidth;
    const startHeight = panelEl.offsetHeight;

    const onMouseMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaY = moveEvt.clientY - startY;
      const fromWest = dir.includes('w');
      const fromEast = dir.includes('e');
      const fromNorth = dir.includes('n');
      const fromSouth = dir.includes('s');

      let nextWidth = startWidth;
      let nextHeight = startHeight;
      let nextLeft = startLeft;
      let nextTop = startTop;

      if (fromEast) {
        nextWidth = clamp(startWidth + deltaX, MIN_PANEL_WIDTH, window.innerWidth - 20);
      } else if (fromWest) {
        nextWidth = clamp(startWidth - deltaX, MIN_PANEL_WIDTH, window.innerWidth - 20);
        nextLeft = startLeft + (startWidth - nextWidth);
      }

      if (fromSouth) {
        nextHeight = clamp(startHeight + deltaY, MIN_PANEL_HEIGHT, window.innerHeight - 20);
      } else if (fromNorth) {
        nextHeight = clamp(startHeight - deltaY, MIN_PANEL_HEIGHT, window.innerHeight - 20);
        nextTop = startTop + (startHeight - nextHeight);
      }

      panelEl.style.width = nextWidth + 'px';
      panelEl.style.height = nextHeight + 'px';
      panelEl.style.left = nextLeft + 'px';
      panelEl.style.top = nextTop + 'px';
      keepPanelInViewport();
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      isResizing = false;
      window.TFState.setPanelSize({
        width: panelEl.offsetWidth,
        height: panelEl.offsetHeight,
      });
      window.TFState.save();
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  function startDrag(e) {
    if (e.button !== 0) return;
    if (typeof e.target?.closest === 'function' && e.target.closest('.tf-controls, .tf-col-picker, .tf-btn')) return;
    e.preventDefault();
    e.stopPropagation();
    isDragging = true;
    hasManualPosition = true;
    const panelRect = panelEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = panelRect.left + window.scrollX;
    const startTop = panelRect.top + window.scrollY;

    const onMouseMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaY = moveEvt.clientY - startY;
      panelEl.style.left = startLeft + deltaX + 'px';
      panelEl.style.top = startTop + deltaY + 'px';
      keepPanelInViewport();
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      isDragging = false;
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  function setPinned(nextPinned) {
    isPinned = !!nextPinned;
    if (!panelEl) return;
    if (isPinned) {
      const rect = panelEl.getBoundingClientRect();
      panelEl.classList.add('tf-pinned');
      applyPinnedLayout(rect);
    } else {
      panelEl.classList.remove('tf-pinned');
      panelEl.style.position = 'absolute';
      panelEl.style.right = 'auto';
      applySavedPanelSize();
      if (!hasManualPosition) {
        positionPanel();
      } else {
        keepPanelInViewport();
      }
    }
    renderPanel();
  }

  function applyPinnedLayout(anchorRect) {
    if (!panelEl) return;
    const rect = anchorRect || panelEl.getBoundingClientRect();
    panelEl.style.position = 'fixed';
    panelEl.style.right = 'auto';
    panelEl.style.left = `${Math.max(10, rect.left)}px`;
    panelEl.style.top = `${Math.max(10, rect.top)}px`;
    panelEl.style.width = `${Math.max(MIN_PANEL_WIDTH, rect.width)}px`;
    panelEl.style.height = `${Math.max(MIN_PANEL_HEIGHT, rect.height)}px`;
    panelEl.style.maxHeight = `calc(100vh - 20px)`;
  }

  function keepPanelInViewport() {
    if (!panelEl) return;
    const rect = panelEl.getBoundingClientRect();
    let left = parseFloat(panelEl.style.left || '0');
    let top = parseFloat(panelEl.style.top || '0');

    const maxLeft = window.scrollX + window.innerWidth - rect.width - 10;
    const minLeft = window.scrollX + 10;
    const maxTop = window.scrollY + window.innerHeight - rect.height - 10;
    const minTop = window.scrollY + 10;

    left = clamp(left, minLeft, Math.max(minLeft, maxLeft));
    top = clamp(top, minTop, Math.max(minTop, maxTop));

    panelEl.style.left = left + 'px';
    panelEl.style.top = top + 'px';
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  // Column-resize was removed in detail-card mode.

  function t(key, params) {
    const dict = I18N[currentLang] || I18N.en;
    const template = dict[key] || I18N.en[key] || key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (_, token) => {
      return Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : '';
    });
  }

  function loadLanguage() {
    try {
      chrome.storage.local.get(['tf_lang'], (result) => {
        currentLang = I18N[result.tf_lang] ? result.tf_lang : 'en';
        if (panelEl && activeRowIndex >= 0 && currentAdapter) {
          renderPanel();
        }
      });
    } catch (e) {
      currentLang = 'en';
    }
  }

  /**
   * Last-resort header inference from DOM scan.
   * Counts cells across the page to estimate column count.
   */
  function inferHeadersFromDOM() {
    const allCells = document.querySelectorAll(
      '[role="gridcell"], [role="grid"] [role="row"] [role="gridcell"], td, .grid-cell, [data-col]'
    );
    if (allCells.length === 0) return [];

    const seen = new Set();
    let firstRowCells = 0;
    for (const c of allCells) {
      const rowId =
        c.closest('[role="row"]')?.dataset?.rowIndex ||
        c.closest('[data-row]')?.dataset?.row ||
        c.parentElement?.dataset?.row;
      if (!rowId) { firstRowCells++; continue; }
      if (!seen.has(rowId)) { seen.add(rowId); firstRowCells = 0; }
      firstRowCells++;
    }
    const uniqueRows = seen.size || 1;
    const avgCells = Math.round(allCells.length / uniqueRows);
    return Array.from({ length: avgCells }, (_, i) => t('colN', { n: i + 1 }));
  }
})();
