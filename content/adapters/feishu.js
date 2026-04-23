/**
 * Table Friendly - Feishu / Lark Sheets Adapter
 */
(function () {
  'use strict';

  const { TableAdapter, registerAdapter } = window;

  class FeishuAdapter extends TableAdapter {
    constructor() {
      super('飞书表格');
      this._delegatedEventsBound = false;
      this._lastHoverRowIndex = -1;
    }

    detect() {
      const isFeishuHost = ['feishu', 'larksuite', 'bytedance'].some(
        h => location.hostname.includes(h)
      );
      if (!isFeishuHost) return false;

      // Strongest signal: real per-row markers. Generic ARIA roles
      // (role=grid / row / gridcell) are intentionally excluded here because
      // Feishu's shell/navigation UIs also use them, which caused the wrong
      // frame to claim the adapter.
      if (document.querySelector('[data-row], [aria-rowindex]')) return true;

      // Sheet container classes are specific to sheet frames.
      if (document.querySelector(
        '.feishu-grid, .feishu-spreadsheet, ' +
        '.lark-spreadsheet, .lark-grid, .lark-sheet, ' +
        '[data-sheet-id]'
      )) return true;

      // Soft fallback: canvas-based virtualized sheet that hasn't mounted
      // rows yet. Canvas is rare on Feishu's shell/navigation UIs, so even
      // off the /sheets/ path it is a strong-enough hint that we're inside
      // a sheet-rendering frame (embedded sheets in Docs, forms, etc.).
      return !!document.querySelector('canvas');
    }

    get _rowSelector() {
      return '[data-row], [aria-rowindex]';
    }

    _parseRowIndex(el) {
      if (!el) return null;
      const direct = this._extractRowIndexFromElement(el);
      if (Number.isFinite(direct)) return direct;

      const carrier = el.closest?.(
        '[data-row], [data-row-index], [row-index], [aria-rowindex], [role="row"], [role="gridcell"]'
      ) || el;
      const nested = this._extractRowIndexFromElement(carrier);
      if (Number.isFinite(nested)) return nested;

      let node = el;
      let hops = 0;
      while (node && hops < 12) {
        const idx = this._extractRowIndexFromElement(node);
        if (Number.isFinite(idx)) return idx;
        node = node.parentElement;
        hops += 1;
      }
      return null;
    }

    _getRowCells(el) {
      return Array.from(el.querySelectorAll('.cell, [role="gridcell"], [data-col]'));
    }

    onRowHover(cb) {
      this._hoverCbs.push(cb);
      this._bindDelegatedEvents();
      this._bindAllRowEvents();
    }

    onRowClick(cb) {
      this._clickCbs.push(cb);
      this._bindDelegatedEvents();
      this._bindAllRowEvents();
    }

    getHeaders() {
      const headerCells = document.querySelectorAll(
        '.feishu-grid .header-row .cell, ' +
        '.feishu-spreadsheet .column-header .cell, ' +
        '.lark-sheet .col-header .cell, ' +
        '[class*="spread-sheet"] [class*="header"] .cell, ' +
        '.feishu-grid [class*="row-0"] .cell, ' +
        '.feishu-grid [data-row="0"] .cell, ' +
        '[aria-rowindex="1"] [role="columnheader"], ' +
        '[aria-rowindex="1"] .cell'
      );
      if (headerCells.length > 0) {
        return Array.from(headerCells).map(el => el.textContent.trim() || '未命名');
      }
      const ariaHeaders = document.querySelectorAll('[role="columnheader"], [aria-colindex][role="columnheader"]');
      if (ariaHeaders.length > 0) {
        return Array.from(ariaHeaders).map((el, i) => el.textContent.trim() || `列 ${i + 1}`);
      }
      const firstRow = document.querySelectorAll(
        '.feishu-grid [data-row="1"] .cell, .feishu-grid .row:not(.header) .cell'
      );
      if (firstRow.length > 0) {
        return Array.from(firstRow).map((el, i) => el.textContent.trim() || `列 ${i + 1}`);
      }
      const colCount = this.getColumnCount();
      if (colCount > 0) {
        return Array.from({ length: colCount }, (_, i) => `列 ${i + 1}`);
      }
      return [];
    }

    getColumnCount() {
      const headerCells = document.querySelectorAll('[role="columnheader"], .header-row .cell, [data-row="0"] .cell');
      if (headerCells.length > 0) return headerCells.length;
      const currentRow = this.getCurrentRowIndex();
      if (this._isValidDataRowIndex(currentRow)) {
        return this._collectRowCells(currentRow).length;
      }
      const maxAriaCol = Array.from(document.querySelectorAll('[aria-colindex]'))
        .reduce((max, el) => {
          const idx = Number.parseInt(el.getAttribute('aria-colindex') || '', 10);
          return Number.isFinite(idx) ? Math.max(max, idx) : max;
        }, 0);
      if (maxAriaCol > 0) return maxAriaCol;
      return 0;
    }

    getRowCount() {
      const rowIds = new Set();
      document.querySelectorAll('[data-row], [aria-rowindex]').forEach((el) => {
        const idx = this._parseRowIndex(el);
        if (idx != null && idx >= 1) rowIds.add(idx);
      });
      return rowIds.size;
    }

    getCell(rowIndex, colIndex) {
      const rowCells = this._collectRowCells(rowIndex);
      if (rowCells.length > 0 && rowCells[colIndex]) return rowCells[colIndex];
      const byCol = document.querySelector(`[data-row="${rowIndex}"][data-col="${colIndex}"]`);
      if (byCol) return byCol.textContent.trim();
      const byAriaCol = document.querySelector(
        `[aria-rowindex="${rowIndex + 1}"][aria-colindex="${colIndex + 1}"], ` +
        `[aria-rowindex="${rowIndex + 1}"] [aria-colindex="${colIndex + 1}"]`
      );
      if (byAriaCol) return byAriaCol.textContent.trim();
      const byIndex = document.querySelectorAll(
        `[data-row="${rowIndex}"] .cell, ` +
        `[data-row="${rowIndex}"] [role="gridcell"], ` +
        `[aria-rowindex="${rowIndex + 1}"] [role="gridcell"], ` +
        `[aria-rowindex="${rowIndex + 1}"] .cell`
      )[colIndex];
      return byIndex ? byIndex.textContent.trim() : '';
    }

    getRowKey(rowIndex) {
      return `feishu-row-${rowIndex}`;
    }

    getTableKey() {
      const href = String(location.href || '');
      const sheetMatch = href.match(/\/sheets\/([^/?#]+)/i);
      if (sheetMatch?.[1]) {
        return `飞书表格::sheet::${sheetMatch[1]}`;
      }
      return `飞书表格::page::${location.origin}${location.pathname}`;
    }

    getRowValues(rowIndex, colCount) {
      const expectedCols = Number.isFinite(colCount) ? Math.max(0, colCount) : 0;
      const fillToCount = (values) => {
        if (expectedCols <= 0) return values;
        const out = values.slice(0, expectedCols);
        while (out.length < expectedCols) out.push('');
        return out;
      };

      const rowValues = this._collectRowCells(rowIndex);
      if (rowValues.length) return fillToCount(rowValues);

      const fallbackValues = [];
      const count = expectedCols > 0 ? expectedCols : 0;
      for (let i = 0; i < count; i += 1) {
        fallbackValues.push(this.getCell(rowIndex, i));
      }
      return fallbackValues;
    }

    _collectRowCells(rowIndex) {
      const candidates = document.querySelectorAll(
        '[role="gridcell"], .cell, [data-col], [aria-colindex]'
      );
      if (!candidates.length) return [];
      const byCol = new Map();
      let fallbackOrder = 0;
      candidates.forEach((el) => {
        const rowFromSelf = this._parseRowIndex(el);
        const rowFromCarrier = this._parseRowIndex(el.closest?.('[data-row], [aria-rowindex], [role="row"]'));
        const matchedRow = Number.isFinite(rowFromSelf) ? rowFromSelf : rowFromCarrier;
        if (!Number.isFinite(matchedRow) || matchedRow !== rowIndex) return;
        const rawDataCol = el.getAttribute?.('data-col') || el.closest?.('[data-col]')?.getAttribute?.('data-col');
        const rawAriaCol = el.getAttribute?.('aria-colindex') || el.closest?.('[aria-colindex]')?.getAttribute?.('aria-colindex');
        let colIdx = Number.parseInt(rawDataCol || '', 10);
        if (!Number.isFinite(colIdx)) {
          const aria = Number.parseInt(rawAriaCol || '', 10);
          if (Number.isFinite(aria)) colIdx = Math.max(0, aria - 1);
        }
        if (!Number.isFinite(colIdx)) {
          colIdx = fallbackOrder;
          fallbackOrder += 1;
        }
        const value = String(
          el.textContent ||
          el.getAttribute?.('aria-label') ||
          el.getAttribute?.('title') ||
          ''
        ).trim();
        if (!byCol.has(colIdx) || (!byCol.get(colIdx) && value)) {
          byCol.set(colIdx, value);
        }
      });
      return Array.from(byCol.entries())
        .sort((a, b) => a[0] - b[0])
        .map((entry) => entry[1] || '');
    }

    resolveRowIndexFromEventTarget(target) {
      const fromCarrier = this._resolveRowIndexFromCarrier(target);
      if (this._isValidDataRowIndex(fromCarrier)) return fromCarrier;
      return this.getCurrentRowIndex();
    }

    getCurrentRowIndex() {
      const activeCell = this._getCurrentCellElement();
      if (activeCell) {
        const idxFromCell = this._parseRowIndex(activeCell);
        if (this._isValidDataRowIndex(idxFromCell)) return idxFromCell;
      }

      const selectors = [
        '[data-row][aria-selected="true"]',
        '[data-row][data-selected="true"]',
        '[data-row][class*="selected"]',
        '[data-row][class*="active"]',
        '[data-row][class*="current"]',
        '[aria-rowindex][aria-selected="true"]',
        '[aria-rowindex][class*="selected"]',
        '[aria-rowindex][class*="active"]',
        '[role="row"][aria-selected="true"]',
        '[role="gridcell"][aria-selected="true"]',
        '[role="gridcell"][class*="selected"]',
        '[role="gridcell"][class*="active"]',
        '[role="gridcell"][tabindex="0"]',
      ];
      for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const idx = this._parseRowIndex(el);
        if (this._isValidDataRowIndex(idx)) return idx;
      }
      const focused = document.activeElement;
      if (focused) {
        const idx = this._parseRowIndex(focused);
        if (this._isValidDataRowIndex(idx)) return idx;
      }
      const fromNameBox = this._getRowIndexFromNameBox();
      if (this._isValidDataRowIndex(fromNameBox)) return fromNameBox;
      return null;
    }

    _bindDelegatedEvents() {
      if (this._delegatedEventsBound) return;
      this._delegatedEventsBound = true;

      document.addEventListener('mousemove', (event) => {
        const rowIdx = this.resolveRowIndexFromEventTarget(event.target);
        if (!this._isValidDataRowIndex(rowIdx)) {
          if (this._lastHoverRowIndex !== -1) {
            this._lastHoverRowIndex = -1;
            this._emitHover(-1);
          }
          return;
        }
        if (rowIdx !== this._lastHoverRowIndex) {
          this._lastHoverRowIndex = rowIdx;
          this._emitHover(rowIdx);
        }
      }, { passive: true });

      document.addEventListener('click', (event) => {
        const rowIdx = this.resolveRowIndexFromEventTarget(event.target);
        if (!this._isValidDataRowIndex(rowIdx)) return;
        this._emitClick(rowIdx);
      });
    }

    _extractRowIndexFromElement(el) {
      if (!el) return null;
      const attrNames = ['data-row', 'data-row-index', 'row-index', 'data-record-row', 'aria-rowindex'];
      for (const name of attrNames) {
        const raw = el.getAttribute?.(name);
        const parsed = Number.parseInt(raw || '', 10);
        if (!Number.isFinite(parsed)) continue;
        if (name === 'aria-rowindex') return Math.max(0, parsed - 1);
        return parsed;
      }
      const dataset = el.dataset || {};
      const datasetKeys = ['row', 'rowIndex', 'rowindex', 'recordRow', 'recordrow'];
      for (const key of datasetKeys) {
        const parsed = Number.parseInt(dataset[key] || '', 10);
        if (Number.isFinite(parsed)) return parsed;
      }
      return null;
    }

    _resolveRowIndexFromCarrier(target) {
      if (!target || typeof target.closest !== 'function') return null;
      const carrier = target.closest(
        '[data-row][data-col], [data-row-index], [row-index], [aria-rowindex][aria-colindex], [aria-rowindex], [data-row], [role="row"], [role="gridcell"]'
      );
      return this._parseRowIndex(carrier);
    }

    _parseRowIndexFromAddressText(text) {
      const raw = String(text || '').trim();
      if (!raw) return null;
      const match = raw.match(/(?:^|!|\s)\$?[A-Za-z]{1,4}\$?(\d+)(?:\s|:|$)/);
      if (!match) return null;
      const rowNumber = Number.parseInt(match[1], 10);
      if (!Number.isFinite(rowNumber)) return null;
      return Math.max(0, rowNumber - 1);
    }

    _getRowIndexFromNameBox() {
      const candidates = [];
      const selectors = [
        '[data-testid*="name-box" i]',
        '[class*="name-box" i]',
        '[class*="cell-ref" i]',
        '[class*="address" i]',
        'input[aria-label*="name" i]',
        'input[aria-label*="cell" i]',
        'input[aria-label*="名称" i]',
        'input[placeholder*="A1" i]',
      ];
      selectors.forEach((selector) => {
        document.querySelectorAll(selector).forEach((el) => candidates.push(el));
      });
      document.querySelectorAll('input[type="text"], input:not([type]), [role="textbox"]').forEach((el) => {
        candidates.push(el);
      });
      for (const el of candidates) {
        const value = el.value || el.textContent || '';
        const idx = this._parseRowIndexFromAddressText(value);
        if (this._isValidDataRowIndex(idx)) return idx;
      }
      return null;
    }

    _getCurrentCellElement() {
      const directSelectors = [
        '[role="gridcell"][aria-selected="true"]',
        '[role="gridcell"][tabindex="0"]',
        '[role="gridcell"][class*="selected"]',
        '[role="gridcell"][class*="active"]',
        '[data-row][data-col][aria-selected="true"]',
      ];
      for (const selector of directSelectors) {
        const el = document.querySelector(selector);
        if (el) return el;
      }

      const grid = document.querySelector('[role="grid"][aria-activedescendant]');
      const activeId = grid?.getAttribute('aria-activedescendant');
      if (activeId) {
        const cell = document.getElementById(activeId);
        if (cell) return cell;
      }
      return null;
    }

  }

  registerAdapter(FeishuAdapter);
})();
