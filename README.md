# Table Friendly (v2)

Table Friendly is a Chrome extension for reading row details from web tables and cloud spreadsheets with a cleaner, card-style panel.

中文文档: `README.zh-CN.md`

It currently focuses on:
- Standard HTML tables
- Generic ARIA grids
- Google Sheets
- Feishu/Lark Sheets (with practical fallbacks for virtualized/canvas rendering)

## Features

- Detect table columns and show selected-row values in a floating panel
- Column visibility control (`Select All` / `Clear` / per-field hide & restore)
- Drag and resize panel (all edges + corners)
- Pin/Unpin panel in-page (pinned panel stays visible)
- Persist per-table column preferences
- Feishu fallback flow:
  - Learn headers by copying header row once
  - Cache copied row values for fallback filling when DOM values are empty

## Install (Developer Mode)

1. Open Chrome extensions page: `chrome://extensions/`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this project folder

## Usage

### General

1. Open a supported table page
2. Hover/click/select a row
3. Read details in the floating panel
4. Use column controls to tailor visible fields

### First-time Hint (Feishu recommended)

For first use, Table Friendly shows an onboarding hint in the popup:

1. Copy one header row first
2. Copy one data row next

This significantly improves reliability on Feishu/Lark virtualized pages.

### Pin behavior

- Click **Pin** in the floating panel header to keep the panel visible
- Pinned panel can still be moved/resized
- Click **Unpin** to restore hover-style hide behavior

## Feishu / Lark limitations

Feishu often renders grid content via canvas + virtualization. In some views:
- Row index may be detectable while direct cell DOM text is unavailable
- Header/value extraction may depend on copied content fallback

Current strategy:
- Prefer direct DOM extraction
- Fall back to copied headers and copied row cache when needed

## Troubleshooting

- **No headers shown**
  - Copy header row once (`Cmd/Ctrl + C`)
  - Ensure page is a real sheet frame (not shell frame)

- **Values empty after row selection**
  - Copy one data row once (same table)
  - Re-select row

- **Clear appears ineffective**
  - In v2, empty visible selection is valid and persisted
  - Re-open row to confirm state is retained

## Development

### Run tests

```bash
npm test
```

### Project structure

- `content/main.js` - adapter detection, row tracking, messaging, clipboard learning
- `content/panel.js` - in-page floating panel UI/interaction
- `content/state.js` - persisted state (per table)
- `content/adapter-*.js` - platform adapters
- `popup.html` / `popup.js` - extension popup/panel page
- `background.js` - extension action/window behavior
- `tests/adapters.test.js` - adapter regressions (jsdom)

## Version

Current project version: **2.0.0**
