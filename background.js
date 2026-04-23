/**
 * Table Friendly - Background Service Worker
 * Keep a single resizable panel window instance.
 */

const PANEL_PATH = chrome.runtime.getURL('popup.html');

async function findExistingPanelWindow() {
  const windows = await chrome.windows.getAll({ populate: true });
  for (const win of windows) {
    const hasPanelTab = (win.tabs || []).some((tab) => {
      const url = tab.pendingUrl || tab.url || '';
      if (typeof url !== 'string' || !url.startsWith(PANEL_PATH)) return false;
      try {
        const parsed = new URL(url);
        return parsed.searchParams.get('panel') === '1';
      } catch (e) {
        return url.includes('popup.html?panel=1');
      }
    });
    if (hasPanelTab) return win;
  }
  return null;
}

function openOrFocusPanelWindow(boundTabId) {
  const persistBoundTab = (next) => {
    if (typeof boundTabId !== 'number') return Promise.resolve(next);
    return chrome.storage.local.set({ tf_boundTabId: boundTabId }).then(() => next);
  };

  return findExistingPanelWindow()
    .then((existing) => {
      if (existing?.id != null) {
        return chrome.windows.update(existing.id, { focused: true }).then(persistBoundTab);
      }
      return chrome.windows.create({
        url: `${PANEL_PATH}?panel=1`,
        type: 'popup',
        width: 560,
        height: 680,
      }).then(persistBoundTab);
    })
    .catch(() => {
      return chrome.windows.create({
        url: `${PANEL_PATH}?panel=1`,
        type: 'popup',
        width: 560,
        height: 680,
      }).then(persistBoundTab);
    });
}

chrome.action.onClicked.addListener((tab) => {
  void openOrFocusPanelWindow(tab?.id);
});
