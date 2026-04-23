/**
 * Table Friendly - Generic ARIA Grid Adapter
 * Handles pages that expose a role="grid" / role="row" / role="gridcell" structure.
 */
(function () {
  'use strict';

  const { TableAdapter, registerAdapter } = window;

  class GenericGridAdapter extends TableAdapter {
    constructor() {
      super('表格');
    }

    detect() {
      return !!document.querySelector('[role="grid"]');
    }

    get _rowSelector() {
      return '[role="grid"] [role="row"]';
    }

    _parseRowIndex(el) {
      // Generic grid rows have no data-row; use DOM position (0 = header).
      const rows = document.querySelectorAll('[role="grid"] [role="row"]');
      return Array.from(rows).indexOf(el);
    }

    _getRowCells(el) {
      return Array.from(el.querySelectorAll('[role="gridcell"]'));
    }

    // Override _bindRowEventsToEl: generic grid rows need to skip header (index 0)
    _bindRowEventsToEl(rowEl, rowIdx) {
      // rowIdx here is the DOM index; only attach if it's a data row (not header)
      if (rowIdx < 1) return;
      const resolveLiveRowIdx = () => {
        const liveIdx = this._parseRowIndex(rowEl);
        return liveIdx >= 1 ? liveIdx : rowIdx;
      };
      rowEl.addEventListener('mouseenter', () => {
        this._emitHover(resolveLiveRowIdx());
      });
      rowEl.addEventListener('mouseleave', () => {
        this._emitHover(-1);
      });
      rowEl.addEventListener('click', () => {
        this._emitClick(resolveLiveRowIdx());
      });
    }

    getHeaders() {
      const headers = document.querySelectorAll('[role="columnheader"]');
      if (headers.length > 0) {
        return Array.from(headers).map(el => el.textContent.trim() || '列');
      }
      const firstRow = document.querySelector('[role="grid"] [role="row"]');
      if (!firstRow) return [];
      return Array.from(firstRow.querySelectorAll('[role="gridcell"], td, th')).map(
        (el, i) => el.textContent.trim() || `列 ${i + 1}`
      );
    }

    getRowCount() {
      const rows = document.querySelectorAll('[role="grid"] [role="row"]');
      return Math.max(0, rows.length - 1); // subtract header row
    }

    getCell(rowIndex, colIndex) {
      // rowIndex here is DOM index (0 = header row); data row starts at 1.
      const rows = document.querySelectorAll('[role="grid"] [role="row"]');
      const dataRow = rows[rowIndex];
      if (!dataRow) return '';
      const cells = dataRow.querySelectorAll('[role="gridcell"]');
      return cells[colIndex] ? cells[colIndex].textContent.trim() : '';
    }

    getRowKey(rowIndex) {
      return `generic-row-${rowIndex}`;
    }
  }

  registerAdapter(GenericGridAdapter);
})();
