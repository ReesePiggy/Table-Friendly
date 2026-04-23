/**
 * Table Friendly - Google Sheets Adapter
 */
(function () {
  'use strict';

  const { TableAdapter, registerAdapter } = window;

  class GoogleSheetsAdapter extends TableAdapter {
    constructor() {
      super('Google 表格');
    }

    detect() {
      if (!location.hostname.includes('google.com')) return false;
      if (location.pathname.includes('/spreadsheets')) return true;
      return !!document.querySelector('[role="grid"][aria-label], .waffle-editor');
    }

    get _rowSelector() {
      return '.waffle [data-row]';
    }

    _parseRowIndex(el) {
      return Number.parseInt(el.dataset.row, 10);
    }

    _getRowCells(el) {
      return Array.from(el.querySelectorAll('.grid-cell, [role="gridcell"]'));
    }

    getHeaders() {
      // 1. Column header cells (frozen header bar)
      const colHeaders = document.querySelectorAll(
        '.waffle .column-header, .waffle .col-header, [data-pane-column-header]'
      );
      if (colHeaders.length > 0) {
        return Array.from(colHeaders).map(el => el.textContent.trim() || `列 ${colHeaders.length}`);
      }
      // 2. Frozen row 0 (data-row="0")
      const row0 = document.querySelectorAll(
        '.waffle [data-row="0"] .grid-cell, .waffle [data-row="0"] [role="gridcell"]'
      );
      if (row0.length > 0) {
        return Array.from(row0).map(el => el.textContent.trim() || '未命名');
      }
      // 3. First data row (data-row="1")
      const firstRow = document.querySelectorAll(
        '.waffle [data-row="1"] .grid-cell, .waffle [data-row="1"] [role="gridcell"]'
      );
      if (firstRow.length > 0) {
        return Array.from(firstRow).map((el, i) => el.textContent.trim() || `列 ${i + 1}`);
      }
      return [];
    }

    getRowCount() {
      return Math.max(0, document.querySelectorAll('.waffle [data-row]').length - 2);
    }

    getCell(rowIndex, colIndex) {
      const byCol = document.querySelector(
        `.waffle [data-row="${rowIndex}"][data-col="${colIndex}"] .grid-cell`
      );
      if (byCol) return byCol.textContent.trim();
      const byIndex = document.querySelectorAll(
        `.waffle [data-row="${rowIndex}"] .grid-cell`
      )[colIndex];
      return byIndex ? byIndex.textContent.trim() : '';
    }

    getRowKey(rowIndex) {
      return `row-${rowIndex}`;
    }
  }

  registerAdapter(GoogleSheetsAdapter);
})();
