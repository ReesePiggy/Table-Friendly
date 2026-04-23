/**
 * Table Friendly - Shared Utilities
 * Provides window.TFUtils for use by all content scripts and popup.
 */
(function () {
  'use strict';

  window.TFUtils = {
    /**
     * Escape HTML special characters to prevent XSS in innerHTML.
     * @param {string} str - Raw string
     * @returns {string} Escaped string
     */
    escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  };
})();
