/**
 * Table Friendly - Popup Script v4
 * - Paste-to-parse for canvas-based spreadsheets
 * - "Open in new window" for resizable panel
 * - Vertical field display (label above, value below)
 */

(function () {
  'use strict';

  const UI = {
    colList: document.getElementById('col-list'),
    emptyState: document.getElementById('empty-state'),
    onboarding: document.getElementById('onboarding'),
    onboardingText: document.getElementById('onboarding-text'),
    onboardingDismiss: document.getElementById('onboarding-dismiss'),
    tableCount: document.getElementById('table-count'),
    selectAllBtn: document.getElementById('select-all'),
    deselectAllBtn: document.getElementById('deselect-all'),
    applyBtn: document.getElementById('apply-btn'),
    applyStatus: document.getElementById('apply-status'),
    resetLink: document.getElementById('reset-link'),
    modeHint: document.getElementById('mode-hint'),
    headerSubtitle: document.getElementById('header-subtitle'),
    fieldTitle: document.getElementById('field-title'),
    langSelect: document.getElementById('lang-select'),
    pasteSection: document.querySelector('.paste-section'),
    pasteInput: document.getElementById('paste-input'),
    modeHeaderBtn: document.getElementById('mode-header'),
    modeDataBtn: document.getElementById('mode-data'),
  };

  const state = {
    headers: [],
    workingVisible: new Set(),
    adapterName: '',
    tableKey: '',
    boundTabId: null,
    boundFrameId: null,
    pasteMode: 'data',
    lang: 'en',
    lastDataRow: [],
    lastSyncedRowKey: '',
    onboardingDismissed: false,
    isPanel: new URLSearchParams(location.search).has('panel'),
  };

  const I18N = {
    en: {
      headerSubtitle: 'Auto mode: detects columns and reads the row you select in the sheet.',
      inputTitle: 'Input Data',
      inputHint: 'Auto',
      modeHeader: 'Paste Headers',
      modeData: 'Paste Data',
      modeHintHeader: 'Fallback mode: paste one header row.',
      modeHintData: 'Fallback mode: paste one data row.',
      placeholderHeader: '',
      placeholderData: '',
      fieldTitle: 'Record Details',
      onboardingText: 'First use tip: copy one header row first, then copy one data row.',
      onboardingDismiss: 'Got it',
      selectAll: 'Select All',
      clearAll: 'Clear',
      apply: 'Apply',
      reset: 'Reset Defaults',
      applyOk: 'Applied',
      applyUnavailable: 'Page unavailable',
      applyFailed: 'Apply failed',
      applyReset: 'Reset',
      tableCount: '{name} · {count} cols · {selected} selected',
      pasteModeName: 'Auto',
      emptyNoSelection: 'No field selected yet',
      emptyNoSelectionSub: 'Use "Select All" or restore from hidden fields below',
      shown: 'Visible',
      hiddenTitle: '{count} hidden fields, click to restore',
      restoreField: 'Restore this field',
      emptyDataMode: 'No row selected yet',
      emptyDataModeSub: 'Click a row in the sheet to load record details',
      emptyCell: '(empty)',
      emptyInitial: 'No fields yet',
      emptyInitialSub: 'Open a supported sheet and click a row',
      columnN: 'Column {n}',
      adapterHtml: 'HTML Table',
      adapterFeishu: 'Feishu Sheets',
      adapterGoogle: 'Google Sheets',
      adapterGeneric: 'Table',
    },
    'zh-CN': {
      headerSubtitle: '自动模式：识别表头，并读取你在表格中选中的行。',
      inputTitle: '输入数据',
      inputHint: '自动',
      modeHeader: '粘贴表头',
      modeData: '粘贴数据',
      modeHintHeader: '兜底模式：粘贴一行表头。',
      modeHintData: '兜底模式：粘贴一行数据。',
      placeholderHeader: '',
      placeholderData: '',
      fieldTitle: '记录详情',
      onboardingText: '首次使用提示：先复制一行表头，再复制一行数据记录。',
      onboardingDismiss: '知道了',
      selectAll: '全选',
      clearAll: '清空',
      apply: '应用',
      reset: '恢复默认',
      applyOk: '已应用',
      applyUnavailable: '页面不可用',
      applyFailed: '应用失败',
      applyReset: '已重置',
      tableCount: '{name} · {count} 列 · 已选 {selected}',
      pasteModeName: '自动',
      emptyNoSelection: '当前未选择任何列',
      emptyNoSelectionSub: '可点击“全选”或下方“已隐藏列”恢复',
      shown: '已显示',
      hiddenTitle: '已隐藏 {count} 列，点击可恢复显示',
      restoreField: '恢复此列',
      emptyDataMode: '当前还未选中行',
      emptyDataModeSub: '请先在表格中点击一行以读取记录',
      emptyCell: '(空)',
      emptyInitial: '当前还没有可展示的字段',
      emptyInitialSub: '请打开支持的表格并点击一行',
      columnN: '列 {n}',
      adapterHtml: 'HTML 表格',
      adapterFeishu: '飞书表格',
      adapterGoogle: 'Google 表格',
      adapterGeneric: '表格',
    }
  };

  const storage = {
    load(callback) {
      chrome.storage.local.get(
        ['tf_headers', 'tf_visibleCols', 'tf_adapter', 'tf_tableKey', 'tf_boundTabId', 'tf_boundFrameId', 'tf_pasteMode', 'tf_lastRow', 'tf_lang', 'tf_onboarding_dismissed'],
        callback
      );
    },
    saveCore() {
      chrome.storage.local.set({
        tf_headers: state.headers,
        tf_visibleCols: Array.from(state.workingVisible),
        tf_adapter: state.adapterName || helpers.t('pasteModeName'),
        tf_tableKey: state.tableKey || '',
        tf_boundFrameId: typeof state.boundFrameId === 'number' ? state.boundFrameId : null,
        tf_lastRow: state.lastDataRow,
      });
    },
    savePasteMode(mode) {
      chrome.storage.local.set({ tf_pasteMode: mode });
    },
    saveLang(lang) {
      chrome.storage.local.set({ tf_lang: lang });
    },
    saveOnboardingDismissed(dismissed) {
      chrome.storage.local.set({ tf_onboarding_dismissed: !!dismissed });
    },
    resetConfig() {
      chrome.storage.local.remove([
        'tf_headers',
        'tf_visibleCols',
        'tf_adapter',
        'tf_pasteMode',
        'tf_lastRow',
        'tf_panelSize',
        'tf_panelLabelWidth',
      ]);
    },
  };

  const helpers = {
    getAllColumnIndexes() {
      return state.headers.map((_, i) => i);
    },
    getVisibleIndexes() {
      return helpers.getAllColumnIndexes().filter(i => state.workingVisible.has(i));
    },
    getHiddenIndexes() {
      return helpers.getAllColumnIndexes().filter(i => !state.workingVisible.has(i));
    },
    toggleColumnVisibility(colIndex) {
      if (state.workingVisible.has(colIndex)) {
        state.workingVisible.delete(colIndex);
      } else {
        state.workingVisible.add(colIndex);
      }
    },
    selectAll() {
      state.workingVisible = new Set(helpers.getAllColumnIndexes());
    },
    clearSelection() {
      state.workingVisible.clear();
    },
    t(key, params) {
      const langPack = I18N[state.lang] || I18N.en;
      const template = langPack[key] || I18N.en[key] || key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (_, token) => {
        return Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : '';
      });
    },
    defaultColumnName(index) {
      return helpers.t('columnN', { n: index + 1 });
    },
    getDisplayAdapterName(rawName) {
      const value = String(rawName || '').trim();
      if (!value) return '';
      const map = {
        'HTML 表格': helpers.t('adapterHtml'),
        'HTML Table': helpers.t('adapterHtml'),
        '飞书表格': helpers.t('adapterFeishu'),
        'Feishu Sheets': helpers.t('adapterFeishu'),
        'Google 表格': helpers.t('adapterGoogle'),
        'Google Sheets': helpers.t('adapterGoogle'),
        '表格': helpers.t('adapterGeneric'),
        'Table': helpers.t('adapterGeneric'),
      };
      return map[value] || value;
    },
    parseRows(rawText) {
      const text = String(rawText || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\u00a0/g, ' ')
        .trim();
      if (!text) return [];
      return text
        .split('\n')
        .map((line) => line.split('\t').map((cell) => String(cell || '').trim()))
        .filter((row) => row.some((cell) => cell !== ''));
    },
  };

  const view = {
    updateStaticText() {
      UI.headerSubtitle.textContent = helpers.t('headerSubtitle');
      UI.fieldTitle.textContent = helpers.t('fieldTitle');
      UI.selectAllBtn.textContent = helpers.t('selectAll');
      UI.deselectAllBtn.textContent = helpers.t('clearAll');
      UI.applyBtn.textContent = `✓ ${helpers.t('apply')}`;
      UI.resetLink.textContent = helpers.t('reset');
      if (UI.onboardingText) UI.onboardingText.textContent = helpers.t('onboardingText');
      if (UI.onboardingDismiss) UI.onboardingDismiss.textContent = helpers.t('onboardingDismiss');
      const p = UI.emptyState.querySelector('p');
      if (p) {
        p.innerHTML = `${helpers.t('emptyInitial')}<br>${helpers.t('emptyInitialSub')}`;
      }
    },
    updateModeUI() {
      if (UI.pasteSection) UI.pasteSection.style.display = '';
      const isHeaderMode = state.pasteMode === 'header';
      if (UI.modeHeaderBtn) UI.modeHeaderBtn.classList.toggle('active', isHeaderMode);
      if (UI.modeDataBtn) UI.modeDataBtn.classList.toggle('active', !isHeaderMode);
      UI.langSelect.value = state.lang;
      if (UI.modeHint) {
        UI.modeHint.textContent = isHeaderMode ? helpers.t('modeHintHeader') : helpers.t('modeHintData');
      }
      if (UI.pasteInput) UI.pasteInput.value = '';
    },
    updateOnboarding() {
      if (!UI.onboarding) return;
      UI.onboarding.classList.toggle('visible', !state.onboardingDismissed);
    },
    updateTableCount() {
      if (!state.headers.length) {
        UI.tableCount.textContent = '';
        return;
      }
      UI.tableCount.textContent = helpers.t('tableCount', {
        name: helpers.getDisplayAdapterName(state.adapterName) || helpers.t('pasteModeName'),
        count: state.headers.length,
        selected: state.workingVisible.size,
      });
    },
    showApplyStatus(text, type) {
      UI.applyStatus.textContent = text || '';
      UI.applyStatus.classList.remove('success', 'error');
      if (type) UI.applyStatus.classList.add(type);
      if (text) {
        setTimeout(() => {
          if (UI.applyStatus.textContent === text) {
            UI.applyStatus.textContent = '';
            UI.applyStatus.classList.remove('success', 'error');
          }
        }, 1600);
      }
    },
    renderColumns() {
      UI.emptyState.style.display = 'none';
      UI.colList.innerHTML = '';
      view.updateTableCount();

      state.headers.forEach((header, i) => {
        const item = document.createElement('div');
        const isActive = state.workingVisible.has(i);
        item.className = 'col-item' + (isActive ? '' : ' inactive');
        item.innerHTML = `
          <span class="col-num">${i + 1}</span>
          <span class="col-name" title="${escapeHtml(header)}">${escapeHtml(header)}</span>
          <span class="col-check">${isActive ? '✓' : ''}</span>
        `;
        item.addEventListener('click', () => {
          actions.toggleColumn(i);
        });
        UI.colList.appendChild(item);
      });
    },
    renderDataRow(values) {
      UI.emptyState.style.display = 'none';
      UI.colList.innerHTML = '';
      view.updateTableCount();

      const visibleIndexes = helpers.getVisibleIndexes();
      const hiddenIndexes = helpers.getHiddenIndexes();

      if (visibleIndexes.length === 0) {
        UI.colList.innerHTML = `
          <div class="empty">
            <div class="empty-icon">🙈</div>
            <p>${helpers.t('emptyNoSelection')}<br>${helpers.t('emptyNoSelectionSub')}</p>
          </div>
        `;
      } else {
        visibleIndexes.forEach((i) => {
          const header = state.headers[i];
          const val = (values[i] || '').trim();
          const item = document.createElement('div');
          item.className = 'data-row-item';
          item.innerHTML = `
            <div class="data-row-label">
              <span class="data-row-label-text">${escapeHtml(header)}</span>
              <button class="data-row-toggle active" data-col="${i}">${helpers.t('shown')}</button>
            </div>
            <div class="data-row-value">
              ${val ? escapeHtml(val) : `<span class="data-row-empty">${helpers.t('emptyCell')}</span>`}
            </div>
          `;
          item.querySelector('.data-row-toggle').addEventListener('click', (e) => {
            e.stopPropagation();
            actions.toggleColumn(i);
          });
          UI.colList.appendChild(item);
        });
      }

      if (hiddenIndexes.length > 0) {
        const hiddenWrap = document.createElement('div');
        hiddenWrap.className = 'hidden-cols-wrap';
        hiddenWrap.innerHTML = `
          <div class="hidden-cols-title">${helpers.t('hiddenTitle', { count: hiddenIndexes.length })}</div>
          <div class="hidden-cols-list">
            ${hiddenIndexes.map((i) => `
              <button class="hidden-col-chip" data-col="${i}" title="${helpers.t('restoreField')}">
                + ${escapeHtml(state.headers[i] || helpers.defaultColumnName(i))}
              </button>
            `).join('')}
          </div>
        `;
        hiddenWrap.querySelectorAll('.hidden-col-chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            const col = parseInt(btn.dataset.col, 10);
            state.workingVisible.add(col);
            actions.persistAndRender();
          });
        });
        UI.colList.appendChild(hiddenWrap);
      }
    },
    renderCurrentView() {
      if (state.pasteMode === 'data') {
        if (state.lastDataRow.length) {
          view.renderDataRow(state.lastDataRow);
        } else {
          UI.emptyState.style.display = 'none';
          UI.colList.innerHTML = `
            <div class="empty">
              <div class="empty-icon">📌</div>
              <p>${helpers.t('emptyDataMode')}<br>${helpers.t('emptyDataModeSub')}</p>
            </div>
          `;
          view.updateTableCount();
        }
        return;
      }
      view.renderColumns();
    },
  };

  const actions = {
    setPasteMode(mode) {
      state.pasteMode = mode === 'header' ? 'header' : 'data';
      storage.savePasteMode(state.pasteMode);
      view.updateModeUI();
      view.renderCurrentView();
    },
    applyPastedText(rawText) {
      const rows = helpers.parseRows(rawText);
      if (!rows.length) return;
      const firstRow = rows[0] || [];
      if (!firstRow.length) return;

      if (state.pasteMode === 'header') {
        state.headers = firstRow.map((cell, i) => cell || helpers.defaultColumnName(i));
        helpers.selectAll();
        if (rows[1] && rows[1].length) {
          state.lastDataRow = rows[1].slice();
        }
      } else {
        if (!state.headers.length) {
          state.headers = firstRow.map((_, i) => helpers.defaultColumnName(i));
          helpers.selectAll();
        }
        state.lastDataRow = firstRow.slice();
      }

      storage.saveCore();
      view.renderCurrentView();
      view.showApplyStatus(helpers.t('applyOk'), 'success');
      if (UI.pasteInput) UI.pasteInput.value = '';
    },
    scoreFrameProbe(probe) {
      if (!probe?.ok) return -1;
      const url = String(probe.url || '');
      const path = String(probe.path || '');
      const hasFeishu = /feishu|larksuite|bytedance/.test(url);
      const isSheetPath = /\/sheets?\b/i.test(path) || /\/sheets?\b/i.test(url);
      const dataRowCount = probe.dataRowCount || 0;
      const ariaRowCount = probe.ariaRowCount || 0;
      const gridCellCount = probe.gridCellCount || 0;
      const hasActiveRow = Number.isFinite(probe.activeRowIndex) && probe.activeRowIndex >= 1;
      // Frames that claim to be an adapter but expose no row/cell structure
      // are almost certainly shell/navigation frames piggy-backing on generic
      // ARIA roles. Strongly penalize so real sheet frames win easily.
      const looksEmpty = dataRowCount === 0 && ariaRowCount === 0 && gridCellCount === 0;
      const shellPenalty = looksEmpty ? -250 : 0;

      return (probe.hasAdapter ? 100 : 0) +
        (hasFeishu ? 40 : 0) +
        (isSheetPath ? 60 : 0) +
        (hasActiveRow ? 150 : 0) +
        dataRowCount * 5 +
        ariaRowCount * 3 +
        gridCellCount * 1 +
        (probe.gridCount || 0) * 10 +
        (probe.tableCount || 0) * 5 +
        shellPenalty;
    },
    async bindBestFrameForTab(tabId) {
      if (typeof tabId !== 'number') return null;
      let frames = [];
      try {
        frames = await chrome.webNavigation.getAllFrames({ tabId });
      } catch (e) {
        frames = [];
      }
      if (!Array.isArray(frames) || frames.length === 0) {
        state.boundFrameId = null;
        return null;
      }
      let bestFrameId = null;
      let bestScore = -1;
      for (const frame of frames) {
        const frameId = frame?.frameId;
        if (typeof frameId !== 'number') continue;
        try {
          const probe = await chrome.tabs.sendMessage(tabId, { type: 'TF_FRAME_PROBE' }, { frameId });
          const score = actions.scoreFrameProbe(probe);
          if (score > bestScore) {
            bestScore = score;
            bestFrameId = frameId;
          }
        } catch (e) {
          // frame without content script
        }
      }
      state.boundFrameId = typeof bestFrameId === 'number' ? bestFrameId : null;
      return state.boundFrameId;
    },
    async safeSendToTab(tabId, message) {
      if (typeof tabId !== 'number') return null;
      if (message?.type === 'TF_GET_ACTIVE_ROW') {
        const responses = [];
        const collect = (resp, frameId = null) => {
          if (!resp || !resp.ok || !resp.row) return;
          const headers = Array.isArray(resp.row.headers) ? resp.row.headers : [];
          const values = Array.isArray(resp.row.values) ? resp.row.values : [];
          const nonEmptyValues = values.reduce(
            (acc, v) => acc + (String(v || '').trim() !== '' ? 1 : 0),
            0
          );
          responses.push({
            resp,
            frameId,
            hasNonEmpty: nonEmptyValues > 0,
            // Non-empty values dominate, then header coverage, then value width.
            score: nonEmptyValues * 100 + headers.length * 5 + values.length,
          });
        };
        if (typeof state.boundFrameId === 'number') {
          try {
            const boundResp = await chrome.tabs.sendMessage(tabId, message, { frameId: state.boundFrameId });
            collect(boundResp, state.boundFrameId);
          } catch (e) {
            // ignore stale frame
          }
        }
        try {
          const topResp = await chrome.tabs.sendMessage(tabId, message);
          collect(topResp, 0);
        } catch (e) {
          // ignore
        }
        try {
          const frames = await chrome.webNavigation.getAllFrames({ tabId });
          if (Array.isArray(frames)) {
            for (const frame of frames) {
              const frameId = frame?.frameId;
              if (typeof frameId !== 'number' || frameId === 0 || frameId === state.boundFrameId) continue;
              try {
                const resp = await chrome.tabs.sendMessage(tabId, message, { frameId });
                collect(resp, frameId);
              } catch (e) {
                // ignore frame errors
              }
            }
          }
        } catch (e) {
          // ignore webNavigation issues
        }
        if (responses.length === 0) return null;
        // If any frame returned at least one non-empty value, ignore the
        // empty-shell responses entirely. This prevents shell frames that
        // happen to reply with empty headers/values from stealing the
        // selection away from the real sheet frame.
        const nonEmpty = responses.filter((r) => r.hasNonEmpty);
        const pool = nonEmpty.length > 0 ? nonEmpty : responses;
        pool.sort((a, b) => b.score - a.score);
        if (typeof pool[0].frameId === 'number') {
          state.boundFrameId = pool[0].frameId;
        }
        return pool[0].resp;
      }
      if (typeof state.boundFrameId === 'number') {
        try {
          const boundResp = await chrome.tabs.sendMessage(tabId, message, { frameId: state.boundFrameId });
          if (boundResp) return boundResp;
        } catch (e) {
          // bound frame may be stale; continue probing
        }
      }
      try {
        const topResp = await chrome.tabs.sendMessage(tabId, message);
        if (topResp) return topResp;
      } catch (e) {
        // ignore and continue with frame probing
      }

      try {
        const frames = await chrome.webNavigation.getAllFrames({ tabId });
        if (!Array.isArray(frames) || frames.length === 0) return null;
        for (const frame of frames) {
          const frameId = frame?.frameId;
          if (typeof frameId !== 'number' || frameId === 0) continue;
          try {
            const resp = await chrome.tabs.sendMessage(tabId, message, { frameId });
            if (resp) return resp;
          } catch (e) {
            // frame may not host content script; try next
          }
        }
      } catch (e) {
        // webNavigation unavailable or blocked
      }
      return null;
    },
    canMessageTab(tab) {
      const url = tab?.url || '';
      if (!url) return true;
      return /^(https?:|file:)/.test(url);
    },
    async safeSendToActiveTab(message) {
      if (typeof state.boundTabId === 'number') {
        const byBound = await actions.safeSendToTab(state.boundTabId, message);
        if (byBound) return byBound;
      }
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !actions.canMessageTab(tab)) return null;
        state.boundTabId = tab.id;
        if (state.boundFrameId == null) {
          await actions.bindBestFrameForTab(tab.id);
        }
        const byCurrent = await actions.safeSendToTab(tab.id, message);
        if (byCurrent) {
          state.boundTabId = tab.id;
          return byCurrent;
        }
        const [lastFocused] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!lastFocused?.id || !actions.canMessageTab(lastFocused)) return null;
        if (state.boundTabId !== lastFocused.id) {
          state.boundFrameId = null;
          await actions.bindBestFrameForTab(lastFocused.id);
        }
        const byLastFocused = await actions.safeSendToTab(lastFocused.id, message);
        if (byLastFocused) {
          state.boundTabId = lastFocused.id;
        }
        return byLastFocused;
      } catch (e) {
        return null;
      }
    },
    async fetchColumnsFromContent() {
      const resp = await actions.safeSendToActiveTab({ type: 'TF_GET_COLUMNS' });
      if (!resp?.ok || !Array.isArray(resp.headers)) return null;
      return resp;
    },
    async fetchActiveRowFromContent() {
      const resp = await actions.safeSendToActiveTab({ type: 'TF_GET_ACTIVE_ROW' });
      if (!resp?.ok || !resp.row || !Array.isArray(resp.row.headers) || !Array.isArray(resp.row.values)) {
        return null;
      }
      return resp.row;
    },
    applyActiveRowSnapshot(row) {
      const rowIdentity = `${row.tableKey || ''}::${row.rowKey || ''}`;
      state.adapterName = row.adapterName || state.adapterName;
      state.tableKey = row.tableKey || state.tableKey;
      state.headers = row.headers.slice();
      state.lastDataRow = row.values.slice();
      state.lastSyncedRowKey = rowIdentity;
      state.pasteMode = 'data';
      if (Array.isArray(row.visibleCols) && row.visibleCols.length > 0) {
        state.workingVisible = new Set(row.visibleCols);
      } else {
        helpers.selectAll();
      }
      view.updateModeUI();
      storage.saveCore();
      storage.savePasteMode('data');
      view.renderCurrentView();
    },
    async syncFromSelectedRow() {
      const row = await actions.fetchActiveRowFromContent();
      if (!row || !row.headers.length) return false;
      const rowIdentity = `${row.tableKey || ''}::${row.rowKey || ''}`;
      if (rowIdentity && rowIdentity === state.lastSyncedRowKey) return false;
      actions.applyActiveRowSnapshot(row);
      return true;
    },
    async syncFromPageColumns() {
      const fromPage = await actions.fetchColumnsFromContent();
      if (!fromPage?.headers?.length) return false;
      const nextHeaders = fromPage.headers.slice();
      const nextAdapter = fromPage.name || state.adapterName;
      const nextTableKey = fromPage.tableKey || state.tableKey;
      const nextVisible = Array.isArray(fromPage.visibleCols) && fromPage.visibleCols.length > 0
        ? new Set(fromPage.visibleCols)
        : new Set(nextHeaders.map((_, i) => i));

      const headersChanged = JSON.stringify(state.headers) !== JSON.stringify(nextHeaders);
      const adapterChanged = state.adapterName !== nextAdapter;
      const tableChanged = state.tableKey !== nextTableKey;
      const visibleChanged = JSON.stringify(Array.from(state.workingVisible)) !== JSON.stringify(Array.from(nextVisible));
      if (!headersChanged && !adapterChanged && !tableChanged && !visibleChanged) return false;

      state.headers = nextHeaders;
      state.adapterName = nextAdapter;
      state.tableKey = nextTableKey;
      state.workingVisible = nextVisible;
      storage.saveCore();
      view.renderCurrentView();
      return true;
    },
    async syncFromContentState() {
      const rowChanged = await actions.syncFromSelectedRow();
      if (rowChanged) return true;
      return actions.syncFromPageColumns();
    },
    async setLanguage(lang) {
      state.lang = I18N[lang] ? lang : 'en';
      storage.saveLang(state.lang);
      view.updateStaticText();
      view.updateModeUI();
      view.renderCurrentView();
      await actions.safeSendToActiveTab({ type: 'TF_SET_LANG', lang: state.lang });
    },
    toggleColumn(index) {
      helpers.toggleColumnVisibility(index);
      actions.persistAndRender();
    },
    persistAndRender() {
      storage.saveCore();
      view.renderCurrentView();
    },
    async applyToContentScript() {
      storage.saveCore();
      const resp = await actions.safeSendToActiveTab({
        type: 'TF_UPDATE_COLUMNS',
        tableKey: state.tableKey || undefined,
        headers: state.headers,
        visibleCols: Array.from(state.workingVisible),
      });
      if (resp?.ok) {
        view.showApplyStatus(helpers.t('applyOk'), 'success');
      } else {
        view.showApplyStatus(helpers.t('applyFailed'), 'error');
      }
    },
    async resetConfig() {
      state.headers = [];
      state.workingVisible = new Set();
      state.lastDataRow = [];
      state.lastSyncedRowKey = '';
      state.pasteMode = 'data';
      state.adapterName = '';
      view.updateModeUI();
      storage.resetConfig();

      const fromPage = await actions.fetchColumnsFromContent();
      if (fromPage?.headers?.length) {
        state.headers = fromPage.headers.slice();
        state.adapterName = fromPage.name || state.adapterName;
        state.tableKey = fromPage.tableKey || state.tableKey;
        if (Array.isArray(fromPage.visibleCols) && fromPage.visibleCols.length > 0) {
          state.workingVisible = new Set(fromPage.visibleCols);
        } else {
          helpers.selectAll();
        }
      }

      storage.saveCore();
      view.renderCurrentView();
      view.showApplyStatus(helpers.t('applyReset'), 'success');
    },
  };

  async function init() {
    document.body.classList.add(state.isPanel ? 'panel-mode' : 'popup-mode');
    bindEvents();
    view.updateStaticText();
    view.updateModeUI();

    storage.load((result) => {
      state.headers = result.tf_headers || [];
      state.workingVisible = new Set(result.tf_visibleCols || helpers.getAllColumnIndexes());
      state.adapterName = result.tf_adapter || '';
      state.tableKey = result.tf_tableKey || '';
      state.boundTabId = typeof result.tf_boundTabId === 'number' ? result.tf_boundTabId : null;
      state.boundFrameId = typeof result.tf_boundFrameId === 'number' ? result.tf_boundFrameId : null;
      state.lastDataRow = result.tf_lastRow || [];
      state.lastSyncedRowKey = '';
      state.pasteMode = result.tf_pasteMode === 'header' ? 'header' : 'data';
      state.lang = I18N[result.tf_lang] ? result.tf_lang : 'en';
      state.onboardingDismissed = !!result.tf_onboarding_dismissed;
      view.updateStaticText();
      view.updateModeUI();
      view.updateOnboarding();
      if (state.headers.length) {
        view.renderCurrentView();
      }
    });

    try {
      const resp = await actions.safeSendToActiveTab({ type: 'TF_PING' });
      if (resp?.ok) {
        state.adapterName = resp.name || state.adapterName;
        state.tableKey = resp.tableKey || state.tableKey;
        if (state.headers.length) view.updateTableCount();
      } else if (!state.adapterName) {
        view.showApplyStatus(helpers.t('applyUnavailable'), 'error');
      }
      await actions.syncFromContentState();
      storage.saveCore();
      if (state.isPanel) {
        setInterval(() => {
          void actions.syncFromContentState();
        }, 1200);
      }
    } catch (e) {
      // Content script not available — paste mode still works
    }
  }

  function bindEvents() {
    UI.langSelect.addEventListener('change', (e) => {
      void actions.setLanguage(e.target.value);
    });
    if (UI.onboardingDismiss) {
      UI.onboardingDismiss.addEventListener('click', () => {
        state.onboardingDismissed = true;
        storage.saveOnboardingDismissed(true);
        view.updateOnboarding();
      });
    }

    UI.selectAllBtn.addEventListener('click', () => {
      helpers.selectAll();
      actions.persistAndRender();
    });

    UI.deselectAllBtn.addEventListener('click', () => {
      helpers.clearSelection();
      actions.persistAndRender();
    });

    UI.applyBtn.addEventListener('click', () => {
      actions.applyToContentScript();
    });

    UI.resetLink.addEventListener('click', (e) => {
      e.preventDefault();
      void actions.resetConfig();
    });

    if (UI.modeHeaderBtn) {
      UI.modeHeaderBtn.addEventListener('click', () => {
        actions.setPasteMode('header');
      });
    }
    if (UI.modeDataBtn) {
      UI.modeDataBtn.addEventListener('click', () => {
        actions.setPasteMode('data');
      });
    }
    if (UI.pasteInput) {
      UI.pasteInput.addEventListener('paste', (e) => {
        const pastedText = e.clipboardData?.getData('text/plain') || '';
        if (!pastedText.trim()) return;
        e.preventDefault();
        actions.applyPastedText(pastedText);
      });
    }
  }

  // ─── Utility ──────────────────────────────────────────────────────────────

  // Use shared TFUtils if available (content script context), otherwise local fallback
  const escapeHtml = (window.TFUtils && window.TFUtils.escapeHtml) || function (str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };

  init();
})();
