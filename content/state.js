/**
 * Table Friendly - State Management
 * Centralises headers, visibleCols, and persistence.
 * Exposed as window.TFState for use by panel.js, messaging.js, and main.js.
 */
(function () {
  'use strict';

  const DEFAULT_TABLE_KEY = '__default__';
  let currentTableKey = DEFAULT_TABLE_KEY;
  let tableStates = {};
  let panelSize = null;
  let panelLabelWidth = null;

  function normalizeTableKey(key) {
    return key || DEFAULT_TABLE_KEY;
  }

  function ensureScope(tableKey) {
    const key = normalizeTableKey(tableKey);
    if (!tableStates[key]) {
      tableStates[key] = { headers: [], visibleCols: new Set(), adapterName: '' };
    }
    return tableStates[key];
  }

  function getScope(tableKey) {
    return ensureScope(tableKey == null ? currentTableKey : tableKey);
  }

  function getLegacySnapshot() {
    const scope = getScope();
    return {
      headers: scope.headers,
      visibleCols: new Set(scope.visibleCols),
      adapterName: scope.adapterName,
    };
  }

  // ── Persistence ──────────────────────────────────────────────────────────────

  function save() {
    const snapshot = getLegacySnapshot();
    const serializedTables = {};
    Object.keys(tableStates).forEach((key) => {
      const scope = ensureScope(key);
      serializedTables[key] = {
        headers: scope.headers,
        visibleCols: Array.from(scope.visibleCols),
        adapterName: scope.adapterName || '',
      };
    });
    try {
      chrome.storage.local.set({
        tf_headers: snapshot.headers,
        tf_visibleCols: Array.from(snapshot.visibleCols),
        tf_adapter: snapshot.adapterName || '',
        tf_tables: serializedTables,
        tf_currentTableKey: currentTableKey,
        tf_panelSize: panelSize,
        tf_panelLabelWidth: panelLabelWidth,
      });
    } catch (e) {
      // storage API may not be available in tests
    }
  }

  function load(callback) {
    try {
      chrome.storage.local.get(
        ['tf_headers', 'tf_visibleCols', 'tf_adapter', 'tf_tables', 'tf_currentTableKey', 'tf_panelSize', 'tf_panelLabelWidth'],
        (result) => {
          tableStates = {};
          if (result.tf_tables && typeof result.tf_tables === 'object') {
            Object.keys(result.tf_tables).forEach((key) => {
              const raw = result.tf_tables[key] || {};
              const headers = Array.isArray(raw.headers) ? raw.headers : [];
              const visible = Array.isArray(raw.visibleCols)
                ? raw.visibleCols
                : headers.map((_, i) => i);
              tableStates[key] = {
                headers,
                visibleCols: new Set(visible),
                adapterName: raw.adapterName || '',
              };
            });
          }

          if (Object.keys(tableStates).length === 0 && result.tf_headers?.length) {
            tableStates[DEFAULT_TABLE_KEY] = {
              headers: result.tf_headers,
              visibleCols: new Set(
                Array.isArray(result.tf_visibleCols)
                  ? result.tf_visibleCols
                  : result.tf_headers.map((_, i) => i)
              ),
              adapterName: result.tf_adapter || '',
            };
          }

          currentTableKey = normalizeTableKey(result.tf_currentTableKey);
          ensureScope(currentTableKey);
          panelSize = result.tf_panelSize || null;
          panelLabelWidth = typeof result.tf_panelLabelWidth === 'number'
            ? result.tf_panelLabelWidth
            : null;
          const snapshot = getLegacySnapshot();
          if (callback) {
            callback({
              headers: snapshot.headers,
              visibleCols: snapshot.visibleCols,
              adapterName: snapshot.adapterName,
              panelSize,
              panelLabelWidth,
              currentTableKey,
            });
          }
        }
      );
    } catch (e) {
      ensureScope(currentTableKey);
      const snapshot = getLegacySnapshot();
      if (callback) {
        callback({
          headers: snapshot.headers,
          visibleCols: snapshot.visibleCols,
          adapterName: snapshot.adapterName,
          panelSize,
          panelLabelWidth,
          currentTableKey,
        });
      }
    }
  }

  // ── Mutators ─────────────────────────────────────────────────────────────────

  function setCurrentTableKey(tableKey) {
    currentTableKey = normalizeTableKey(tableKey);
    ensureScope(currentTableKey);
  }

  function setHeaders(h) {
    const scope = getScope();
    scope.headers = Array.isArray(h) ? h : [];
    scope.visibleCols = new Set(scope.headers.map((_, i) => i));
  }

  function setVisibleCols(cols) {
    const scope = getScope();
    scope.visibleCols = new Set(Array.isArray(cols) ? cols : []);
  }

  function setAdapterName(name) {
    const scope = getScope();
    scope.adapterName = name || '';
  }

  function resetVisibleCols() {
    const scope = getScope();
    scope.visibleCols = new Set(scope.headers.map((_, i) => i));
  }

  function setPanelSize(size) {
    if (!size || typeof size.width !== 'number' || typeof size.height !== 'number') {
      panelSize = null;
      return;
    }
    panelSize = { width: size.width, height: size.height };
  }

  function setPanelLabelWidth(width) {
    if (typeof width !== 'number' || Number.isNaN(width)) {
      panelLabelWidth = null;
      return;
    }
    panelLabelWidth = width;
  }

  // ── Accessors ────────────────────────────────────────────────────────────────

  function getHeaders() { return getScope().headers; }
  function getVisibleCols() { return getScope().visibleCols; }
  function getAdapterName() { return getScope().adapterName; }
  function getPanelSize() { return panelSize; }
  function getPanelLabelWidth() { return panelLabelWidth; }
  function hasHeaders() { return getScope().headers.length > 0; }
  function hasVisibleCols() { return getScope().visibleCols.size > 0; }
  function getCurrentTableKey() { return currentTableKey; }

  // ── Export ───────────────────────────────────────────────────────────────────

  window.TFState = {
    save, load,
    setCurrentTableKey, setHeaders, setVisibleCols, setAdapterName, resetVisibleCols, setPanelSize, setPanelLabelWidth,
    getCurrentTableKey, getHeaders, getVisibleCols, getAdapterName, getPanelSize, getPanelLabelWidth,
    hasHeaders, hasVisibleCols,
  };
})();
