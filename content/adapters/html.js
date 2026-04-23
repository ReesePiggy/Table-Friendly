/**
 * Table Friendly - HTML Table Adapter (fallback)
 * Handles any page containing one or more <table> elements.
 */
(function () {
  'use strict';

  const { TableAdapter, registerAdapter } = window;

  class HtmlTableAdapter extends TableAdapter {
    constructor() {
      super('HTML 表格');
      this._activeTable = null;
      this._activeTableMarker = 'tfActiveTable';
    }

    detect() {
      return !!this._getActiveTable();
    }

    get _rowSelector() {
      // Bind on all table rows so hovering any table can switch active table.
      return 'table tbody tr, table > tr';
    }

    _parseRowIndex(el) {
      const table = el.closest('table') || this._getActiveTable();
      if (!table) return null;
      const allRows = this._getRowsForTable(table);
      const rowIdx = allRows.indexOf(el);
      if (rowIdx < 0 || this._isHeaderRow(el, rowIdx)) return null;
      return this._getDataRowsForTable(table).indexOf(el);
    }

    _isValidDataRowIndex(rowIdx) {
      return rowIdx != null && !isNaN(rowIdx) && rowIdx >= 0;
    }

    _getRowCells(el) {
      return Array.from(el.querySelectorAll('td, th'));
    }

    _bindRowEventsToEl(rowEl, rowIdx) {
      const table = rowEl.closest('table');
      const resolveLiveRowIdx = () => {
        const liveIdx = this._parseRowIndex(rowEl);
        return this._isValidDataRowIndex(liveIdx) ? liveIdx : rowIdx;
      };
      rowEl.addEventListener('mouseenter', () => {
        if (table) this._setActiveTable(table);
        this._emitHover(resolveLiveRowIdx());
      });
      rowEl.addEventListener('mouseleave', () => {
        this._emitHover(-1);
      });
      rowEl.addEventListener('click', () => {
        if (table) this._setActiveTable(table);
        this._emitClick(resolveLiveRowIdx());
      });
    }

    getHeaders() {
      const table = this._getActiveTable();
      if (!table) return [];
      const thead = table.querySelector('thead');
      if (thead) {
        return Array.from(thead.querySelectorAll('th, td')).map(
          c =>
            c.getAttribute('aria-label') ||
            c.getAttribute('data-label') ||
            c.textContent.trim() ||
            '列'
        );
      }
      const allRows = this._getRowsForTable(table);
      const explicitHeaderRow = allRows.find((rowEl, idx) => this._isStrongHeaderRow(rowEl, idx));
      if (explicitHeaderRow) {
        const headerCells = Array.from(explicitHeaderRow.querySelectorAll('th, td, [role="columnheader"]'));
        if (headerCells.length > 0) {
          return headerCells.map((cell, i) => this._extractHeaderFromCell(cell, i));
        }
      }

      const colCount = this._getColumnCountForTable(table);
      const nearbyHeaderTable = this._findNearbyHeaderTable(table, colCount);
      if (nearbyHeaderTable) {
        const headerRows = this._getRowsForTable(nearbyHeaderTable);
        const headerRow = headerRows.find((rowEl, idx) => this._isStrongHeaderRow(rowEl, idx)) || headerRows[0];
        if (headerRow) {
          const headerCells = Array.from(headerRow.querySelectorAll('th, td, [role="columnheader"]'));
          if (headerCells.length > 0) {
            return headerCells.map((cell, i) => this._extractHeaderFromCell(cell, i));
          }
        }
      }

      const firstDataRow = this._getDataRowsForTable(table)[0];
      if (firstDataRow) {
        const dataCells = Array.from(firstDataRow.querySelectorAll('td, th, [role="gridcell"]'));
        const attrHeaders = dataCells.map((cell, i) => this._extractHeaderFromCell(cell, i, true));
        if (attrHeaders.some(Boolean)) {
          return attrHeaders.map((h, i) => h || `列 ${i + 1}`);
        }
        if (dataCells.length > 0) return dataCells.map((_, i) => `列 ${i + 1}`);
      }
      return [];
    }

    getRowCount() {
      const table = this._getActiveTable();
      if (!table) return 0;
      return this._getDataRowsForTable(table).length;
    }

    getCell(rowIndex, colIndex) {
      const table = this._getActiveTable();
      if (!table) return '';
      const rows = this._getDataRowsForTable(table);
      const cells = rows[rowIndex]?.querySelectorAll('td, th');
      return cells?.[colIndex]?.textContent.trim() || '';
    }

    getRowKey(rowIndex) {
      return `html-row-${rowIndex}`;
    }

    getTableKey(rowIndex) {
      const table = this._getActiveTable();
      if (!table) return `${this.name}::default`;
      return `${this.name}::${this._getTableSignature(table)}`;
    }

    getAllRows() {
      const table = this._getActiveTable();
      if (!table) return [];
      const rows = this._getDataRowsForTable(table);
      return rows
        .map((rowEl, idx) => ({ rowEl, idx }))
        .filter(({ idx }) => this._isValidDataRowIndex(idx))
        .map(({ rowEl, idx }) => ({
          index: idx,
          cells: this._getRowCells(rowEl),
        }))
        .filter(row => row.cells.length > 0);
    }

    _getRowsForTable(table) {
      const tbody = table.querySelector('tbody');
      if (tbody) return Array.from(tbody.querySelectorAll('tr'));
      return Array.from(table.querySelectorAll(':scope > tr'));
    }

    _getDataRowsForTable(table) {
      const rows = this._getRowsForTable(table);
      return rows.filter((rowEl, idx) => !this._isHeaderRow(rowEl, idx));
    }

    _isHeaderRow(rowEl, rowIdx) {
      if (!rowEl) return false;
      if (rowEl.closest('thead')) return true;
      const thCount = rowEl.querySelectorAll('th, [role="columnheader"]').length;
      const tdCount = rowEl.querySelectorAll('td, [role="gridcell"]').length;
      if (thCount > 0 && tdCount === 0) return true;
      if (rowIdx === 0 && thCount > 0) return true;
      return false;
    }

    _isStrongHeaderRow(rowEl, rowIdx) {
      if (!rowEl) return false;
      if (rowEl.closest('thead')) return true;
      if (rowEl.querySelectorAll('[role="columnheader"]').length > 0) return true;
      const thCount = rowEl.querySelectorAll('th').length;
      if (thCount > 0) return true;
      return rowIdx === 0 && rowEl.getAttribute('role') === 'rowheader';
    }

    _getActiveTable() {
      if (this._activeTable && this._activeTable.isConnected) {
        return this._activeTable;
      }

      const tables = Array.from(document.querySelectorAll('table'));
      if (tables.length === 0) return null;

      let best = tables[0];
      let bestScore = -1;
      tables.forEach((table) => {
        const rows = this._getRowsForTable(table);
        const colCount = this._getColumnCountForTable(table);
        // Prefer richer tables; heavily penalize single-column fragments.
        const score = rows.length * Math.max(colCount, 1) + (colCount > 1 ? 200 : -200);
        if (score > bestScore) {
          best = table;
          bestScore = score;
        }
      });

      if (this._activeTable && this._activeTable !== best) {
        this._activeTable.removeAttribute(`data-${this._activeTableMarker}`);
      }
      return this._setActiveTable(best);
    }

    _setActiveTable(table) {
      if (!table) return null;
      const resolved = this._resolveBestTableForContext(table) || table;
      if (this._activeTable && this._activeTable !== resolved) {
        this._activeTable.removeAttribute(`data-${this._activeTableMarker}`);
      }
      this._activeTable = resolved;
      this._activeTable.setAttribute(`data-${this._activeTableMarker}`, '1');
      return this._activeTable;
    }

    _getTableSignature(table) {
      const idPart = table.id ? `id=${table.id}` : '';
      const clsPart = table.className ? `class=${String(table.className).trim().slice(0, 80)}` : '';
      const attrs = ['data-table-id', 'data-sheet-id', 'aria-label']
        .map((name) => table.getAttribute(name))
        .find(Boolean);
      const attrPart = attrs ? `attr=${attrs}` : '';
      const rows = this._getRowsForTable(table).length;
      const cols = this._getColumnCountForTable(table);
      return [idPart, clsPart, attrPart, `r=${rows}`, `c=${cols}`].filter(Boolean).join('|');
    }

    _getColumnCountForTable(table) {
      return this._getRowsForTable(table)[0]?.querySelectorAll('td, th').length || 0;
    }

    _resolveBestTableForContext(table) {
      const baseRows = this._getRowsForTable(table).length;
      const baseCols = this._getColumnCountForTable(table);

      const scopedCandidates = this._collectScopedTableCandidates(table);
      if (scopedCandidates.length <= 1) return table;

      let best = table;
      let bestScore = -1;
      scopedCandidates.forEach(({ candidate, distance }) => {
        const rows = this._getRowsForTable(candidate).length;
        const cols = this._getColumnCountForTable(candidate);
        if (rows === 0 || cols === 0) return;
        const hasHeaderRow = this._getRowsForTable(candidate).some((rowEl, idx) => this._isHeaderRow(rowEl, idx));
        const rowSimilarity = 1 / (1 + Math.abs(rows - baseRows));
        const colGain = cols - baseCols;
        const distancePenalty = distance * 10;
        const headerBonus = hasHeaderRow ? 120 : 0;
        const score = cols * 120 + rowSimilarity * 40 + rows + colGain * 25 + headerBonus - distancePenalty;
        if (score > bestScore) {
          best = candidate;
          bestScore = score;
        }
      });
      return best;
    }

    _collectScopedTableCandidates(table) {
      const seen = new Set();
      const scoped = [];
      let current = table.parentElement;
      let depth = 0;

      while (current && depth < 12) {
        Array.from(current.querySelectorAll('table')).forEach((candidate) => {
          if (seen.has(candidate)) return;
          seen.add(candidate);
          scoped.push({ candidate, distance: depth });
        });
        current = current.parentElement;
        depth += 1;
      }

      if (!seen.has(table)) {
        scoped.push({ candidate: table, distance: 0 });
      }
      return scoped;
    }

    _findNearbyHeaderTable(baseTable, targetCols) {
      const scoped = this._collectScopedTableCandidates(baseTable);
      let best = null;
      let bestScore = -1;
      scoped.forEach(({ candidate, distance }) => {
        if (candidate === baseTable) return;
        const cols = this._getColumnCountForTable(candidate);
        if (cols <= 0) return;
        const rows = this._getRowsForTable(candidate);
        if (rows.length === 0) return;
        const colSimilarity = targetCols > 0 ? 1 / (1 + Math.abs(cols - targetCols)) : 0.5;
        const hasStrongHeader = rows.some((rowEl, idx) => this._isStrongHeaderRow(rowEl, idx));
        const lightHeaderBonus = hasStrongHeader ? 90 : (rows.length <= 2 ? 20 : 0);
        const compactBonus = rows.length <= 2 ? 15 : 0;
        const score = colSimilarity * 120 - distance * 10 + cols + lightHeaderBonus + compactBonus;
        if (score > bestScore) {
          best = candidate;
          bestScore = score;
        }
      });
      return best;
    }

    _extractHeaderFromCell(cell, idx, attributeOnly = false) {
      if (!cell) return attributeOnly ? '' : `列 ${idx + 1}`;
      const attrBased = [
        cell.getAttribute('aria-label'),
        cell.getAttribute('data-label'),
        cell.getAttribute('data-column'),
        cell.getAttribute('data-col-name'),
        cell.getAttribute('data-field'),
        cell.getAttribute('title'),
      ].find((v) => typeof v === 'string' && v.trim());
      if (attrBased) return attrBased.trim();
      if (attributeOnly) return '';
      const text = cell.textContent ? cell.textContent.trim() : '';
      return text || `列 ${idx + 1}`;
    }
  }

  registerAdapter(HtmlTableAdapter);
})();
