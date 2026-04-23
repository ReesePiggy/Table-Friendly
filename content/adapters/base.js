/**
 * Table Friendly - Adapter Base Class & Registry
 *
 * Design:
 *   Subclasses inherit onRowHover / onRowClick / getAllRows from this base.
 *   They only override: detect(), getHeaders(), getRowCount(), getCell(),
 *   getRowKey(), _rowSelector, _parseRowIndex(), _getRowCells().
 *
 *   Adapters call registerAdapter(MyAdapter) at the bottom of their file to
 *   add themselves to the global registry. main.js reads from that registry.
 */

(function () {
  'use strict';

  // ─── Registry ────────────────────────────────────────────────────────────

  /** @type {Function[]} Adapter constructor functions */
  window.TFAdapterRegistry = [];

  /**
   * Register an adapter class. Safe to call multiple times (idempotent).
   * @param {Function} cls - Adapter constructor function
   */
  window.registerAdapter = function (cls) {
    if (window.TFAdapterRegistry.indexOf(cls) === -1) {
      window.TFAdapterRegistry.push(cls);
    }
  };

  // ─── Base Class ───────────────────────────────────────────────────────────

  /**
   * @typedef {Object} AdapterRow
   * @property {number} index - Row index (0-based data row index)
   * @property {HTMLElement[]} cells - Array of cell DOM elements
   */

  /**
   * Abstract base class for table/spreadsheet adapters.
   * Extend this class and implement the abstract members, then call
   * registerAdapter(YourAdapter) to add it to the detection chain.
   */
  class TableAdapter {
    /**
     * @param {string} name - Human-readable name shown in the panel title
     */
    constructor(name) {
      this.name = name;
      /** @type {Function[]} */
      this._hoverCbs = [];
      /** @type {Function[]} */
      this._clickCbs = [];
      /** @type {boolean} */
      this._eventsBound = false;
    }

    // ── Abstract: must override ────────────────────────────────────────────

    /**
     * Return true if this adapter can handle the current page.
     * @returns {boolean}
     */
    detect() {
      throw new Error('Abstract: detect() must be implemented by subclass');
    }

    /**
     * Return an array of column header names.
     * @returns {string[]}
     */
    getHeaders() {
      throw new Error('Abstract: getHeaders() must be implemented by subclass');
    }

    /**
     * Return the number of data rows (excluding header rows).
     * @returns {number}
     */
    getRowCount() {
      return 0;
    }

    /**
     * Return the number of columns in the current sheet/table.
     * Adapters can override for better performance/accuracy.
     * @returns {number}
     */
    getColumnCount() {
      const headers = this.getHeaders();
      if (headers.length > 0) return headers.length;
      const firstRow = this.getAllRows()[0];
      return firstRow?.cells?.length || 0;
    }

    /**
     * Return the text content of a specific cell.
     * @param {number} rowIndex - 0-based row index
     * @param {number} colIndex - 0-based column index
     * @returns {string}
     */
    getCell(rowIndex, colIndex) {
      return '';
    }

    /**
     * Return a unique string key for a row (used for caching/identity).
     * @param {number} rowIndex
     * @returns {string}
     */
    getRowKey(rowIndex) {
      return `row-${rowIndex}`;
    }

    /**
     * Return a stable key for the active table/grid container.
     * Used by TFState to keep per-table column preferences.
     * @param {number} [rowIndex]
     * @returns {string}
     */
    getTableKey(rowIndex) {
      return `${this.name || 'table'}::default`;
    }

    // ── Hooks: optionally override ─────────────────────────────────────────

    /**
     * CSS selector for row-level DOM elements.
     * Used by getAllRows() and _bindRowEvents().
     * Override if rows don't have data-row attributes.
     * @returns {string}
     */
    get _rowSelector() {
      return '[data-row]';
    }

    /**
     * Extract the numeric row index from a row DOM element.
     * Override for adapters that don't use data-row attributes.
     * @param {HTMLElement} el - Row element
     * @returns {number|null} Row index or null if not a data row
     */
    _parseRowIndex(el) {
      return Number.parseInt(el.dataset.row, 10);
    }

    /**
     * Return the cell elements within a row.
     * @param {HTMLElement} rowEl - Row element
     * @returns {HTMLElement[]}
     */
    _getRowCells(rowEl) {
      return Array.from(
        rowEl.querySelectorAll('[role="gridcell"], .cell, .grid-cell, td, th')
      );
    }

    /**
     * Override this to customise row event binding.
     * Default binds mouseenter / mouseleave / click on each row element.
     * @param {HTMLElement} rowEl
     * @param {number} rowIdx
     */
    _bindRowEventsToEl(rowEl, rowIdx) {
      const emitCurrentHover = (fallback) => {
        const liveIdx = this._parseRowIndex(rowEl);
        if (this._isValidDataRowIndex(liveIdx)) {
          this._emitHover(liveIdx);
          return;
        }
        this._emitHover(fallback);
      };
      const emitCurrentClick = () => {
        const liveIdx = this._parseRowIndex(rowEl);
        if (this._isValidDataRowIndex(liveIdx)) {
          this._emitClick(liveIdx);
          return;
        }
        if (this._isValidDataRowIndex(rowIdx)) {
          this._emitClick(rowIdx);
        }
      };
      rowEl.addEventListener('mouseenter', () => {
        emitCurrentHover(rowIdx);
      });
      rowEl.addEventListener('mouseleave', () => {
        this._emitHover(-1);
      });
      rowEl.addEventListener('click', () => {
        emitCurrentClick();
      });
    }

    // ── Public API (don't override) ────────────────────────────────────────

    /**
     * Subscribe to row hover events.
     * @param {Function} cb - Callback(rowIndex). rowIndex = -1 on leave.
     */
    onRowHover(cb) {
      this._hoverCbs.push(cb);
      this._bindAllRowEvents();
    }

    /**
     * Subscribe to row click events.
     * @param {Function} cb - Callback(rowIndex)
     */
    onRowClick(cb) {
      this._clickCbs.push(cb);
      this._bindAllRowEvents();
    }

    /**
     * Return all data rows with their cell elements.
     * @returns {AdapterRow[]}
     */
    getAllRows() {
      const els = document.querySelectorAll(this._rowSelector);
      const result = [];
      els.forEach(el => {
        const rowIdx = this._parseRowIndex(el);
        if (!this._isValidDataRowIndex(rowIdx)) return;
        const cells = this._getRowCells(el);
        if (cells.length > 0) {
          result.push({ index: rowIdx, cells });
        }
      });
      return result;
    }

    // ── Private ─────────────────────────────────────────────────────────────

    _bindAllRowEvents() {
      if (this._eventsBound) return;
      this._eventsBound = true;
      document.querySelectorAll(this._rowSelector).forEach(el => {
        const rowIdx = this._parseRowIndex(el);
        if (!this._isValidDataRowIndex(rowIdx)) return;
        this._bindRowEventsToEl(el, rowIdx);
      });
    }

    _isValidDataRowIndex(rowIdx) {
      return rowIdx != null && !isNaN(rowIdx) && rowIdx >= 1;
    }

    _emitHover(rowIdx) {
      this._hoverCbs.forEach(cb => cb(rowIdx));
    }

    _emitClick(rowIdx) {
      this._clickCbs.forEach(cb => cb(rowIdx));
    }
  }

  window.TableAdapter = TableAdapter;
})();
