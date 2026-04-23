/**
 * Table Friendly — Node.js Unit Tests
 *
 * Loads real adapter scripts from content/adapters/ and runs against jsdom fixtures.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'https://example.com',
  runScripts: 'dangerously',
});
const { window } = dom;
global.window = window;
global.document = window.document;
global.location = window.location;

const ROOT = path.resolve(__dirname, '..');
[
  'content/adapters/base.js',
  'content/adapters/google.js',
  'content/adapters/feishu.js',
  'content/adapters/generic.js',
  'content/adapters/html.js',
].forEach((file) => {
  window.eval(fs.readFileSync(path.join(ROOT, file), 'utf8'));
});

const AdapterRegistry = window.TFAdapterRegistry || [];

let pass = 0;
let fail = 0;

function assert(condition, msg) {
  if (condition) {
    pass++;
    return;
  }
  fail++;
  console.error(`  FAIL: ${msg}`);
}

function assertEqual(a, b, msg) {
  assert(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`);
}

function assertArrayEqual(a, b, msg) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg}`);
}

function suite(name) {
  console.log(`\n  ${name}`);
}

function test(name, fn) {
  try {
    fn();
    console.log(`    ✓ ${name}`);
  } catch (e) {
    fail++;
    console.error(`    ✗ ${name}: ${e.message}`);
  }
}

function setPage({ url, html }) {
  dom.reconfigure({ url });
  window.document.body.innerHTML = html;
}

function createAdapterByName(name) {
  const AdapterClass = AdapterRegistry.find((Cls) => {
    try {
      return new Cls().name === name;
    } catch (e) {
      return false;
    }
  });
  if (!AdapterClass) throw new Error(`Adapter not found: ${name}`);
  return new AdapterClass();
}

console.log('\n🧪 Table Friendly — Real Adapter Tests\n');

suite('Registry & Base');
test('注册了 4 个适配器', () => {
  assertEqual(AdapterRegistry.length, 4, 'adapter registry length');
});
test('基类 getColumnCount 从 header 推导', () => {
  class T extends window.TableAdapter {
    detect() { return true; }
    getHeaders() { return ['A', 'B']; }
  }
  assertEqual(new T('x').getColumnCount(), 2, 'column count from headers');
});

suite('HTML Adapter');
setPage({
  url: 'https://example.com/page',
  html: `
    <table>
      <thead><tr><th>姓名</th><th>年龄</th><th>城市</th></tr></thead>
      <tbody>
        <tr><td>Alice</td><td>28</td><td>北京</td></tr>
        <tr><td>Bob</td><td>34</td><td>上海</td></tr>
      </tbody>
    </table>
  `,
});
const htmlAdapter = createAdapterByName('HTML 表格');
test('detect 返回 true', () => {
  assert(htmlAdapter.detect(), 'html detect');
});
test('读取 headers', () => {
  assertArrayEqual(htmlAdapter.getHeaders(), ['姓名', '年龄', '城市'], 'html headers');
});
test('读取 row/cell', () => {
  assertEqual(htmlAdapter.getRowCount(), 2, 'html row count');
  assertEqual(htmlAdapter.getCell(1, 0), 'Bob', 'html cell');
});

suite('HTML Adapter - Frozen Column Layout');
setPage({
  url: 'https://example.com/frozen-columns',
  html: `
    <div class="sheet-wrap">
      <div class="left-frozen">
        <table id="frozen-col">
          <tbody>
            <tr><td>General Search</td></tr>
            <tr><td>Image Search</td></tr>
            <tr><td>Visual Search</td></tr>
          </tbody>
        </table>
      </div>
      <div class="main-scroll">
        <table id="main-table">
          <thead>
            <tr><th>工具</th><th>具体能力</th><th>版本</th></tr>
          </thead>
          <tbody>
            <tr><td>General Search</td><td>通用搜索</td><td>2.0</td></tr>
            <tr><td>Image Search</td><td>图片搜索</td><td>2.0</td></tr>
            <tr><td>Visual Search</td><td>视觉搜索</td><td>2.0</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `,
});
const frozenLayoutAdapter = createAdapterByName('HTML 表格');
test('冻结列布局应优先识别主表头', () => {
  assert(frozenLayoutAdapter.detect(), 'frozen layout detect');
  const frozenTable = document.getElementById('frozen-col');
  frozenLayoutAdapter._setActiveTable(frozenTable);
  assertArrayEqual(frozenLayoutAdapter.getHeaders(), ['工具', '具体能力', '版本'], 'headers should come from main table');
});
test('冻结列布局读取的记录应来自主表', () => {
  assertEqual(frozenLayoutAdapter.getCell(1, 1), '图片搜索', 'row values should come from main table');
  assertEqual(frozenLayoutAdapter.getRowCount(), 3, 'row count should match main table');
});

suite('HTML Adapter - Header in Separate TD Table');
setPage({
  url: 'https://example.com/split-header-td',
  html: `
    <div class="split-grid">
      <table class="header-table">
        <tr><td>工具</td><td>具体能力</td><td>版本</td></tr>
      </table>
      <table class="data-table">
        <tr><td>General Search</td><td>通用搜索</td><td>2.0</td></tr>
        <tr><td>Image Search</td><td>图片搜索</td><td>2.0</td></tr>
      </table>
    </div>
  `,
});
const splitHeaderAdapter = createAdapterByName('HTML 表格');
test('分离表头(仅td)不应误把首条数据当字段名', () => {
  assert(splitHeaderAdapter.detect(), 'split header detect');
  const dataTable = document.querySelector('.data-table');
  splitHeaderAdapter._setActiveTable(dataTable);
  assertArrayEqual(splitHeaderAdapter.getHeaders(), ['工具', '具体能力', '版本'], 'headers from separate td table');
});
test('分离表头(仅td)数据读取仍应命中数据表', () => {
  assertEqual(splitHeaderAdapter.getCell(0, 0), 'General Search', 'first data row value');
  assertEqual(splitHeaderAdapter.getRowCount(), 2, 'data row count');
});

suite('Generic Adapter');
setPage({
  url: 'https://example.com/grid',
  html: `
    <div role="grid" aria-label="ARIA 表格">
      <div role="row"><div role="columnheader">书名</div><div role="columnheader">作者</div></div>
      <div role="row"><div role="gridcell">三体</div><div role="gridcell">刘慈欣</div></div>
      <div role="row"><div role="gridcell">活着</div><div role="gridcell">余华</div></div>
    </div>
  `,
});
const genericAdapter = createAdapterByName('表格');
test('detect/getHeaders', () => {
  assert(genericAdapter.detect(), 'generic detect');
  assertArrayEqual(genericAdapter.getHeaders(), ['书名', '作者'], 'generic headers');
});
test('getAllRows/getCell', () => {
  assertEqual(genericAdapter.getAllRows().length, 2, 'generic rows');
  assertEqual(genericAdapter.getCell(2, 1), '余华', 'generic cell');
});

suite('Feishu Adapter');
setPage({
  url: 'https://feishu.cn/sheets/abc',
  html: `
    <div class="feishu-grid">
      <div data-row="0"><div class="cell">项目</div><div class="cell">状态</div></div>
      <div data-row="1"><div class="cell">Alpha</div><div class="cell">进行中</div></div>
      <div data-row="2"><div class="cell">Beta</div><div class="cell">待启动</div></div>
    </div>
  `,
});
const feishuAdapter = createAdapterByName('飞书表格');
test('detect/getHeaders', () => {
  assert(feishuAdapter.detect(), 'feishu detect');
  assertArrayEqual(feishuAdapter.getHeaders(), ['项目', '状态'], 'feishu headers');
});
test('getRowCount/getCell', () => {
  assertEqual(feishuAdapter.getRowCount(), 2, 'feishu row count');
  assertEqual(feishuAdapter.getCell(2, 0), 'Beta', 'feishu cell');
});
test('无 data-row 时可从名称框 A1 地址解析当前行', () => {
  setPage({
    url: 'https://feishu.cn/sheets/abc',
    html: `
      <div class="feishu-spreadsheet">
        <canvas width="800" height="600"></canvas>
        <input class="name-box" type="text" value="C7" />
      </div>
    `,
  });
  const byNameBox = createAdapterByName('飞书表格');
  assert(byNameBox.detect(), 'feishu detect by canvas fallback');
  assertEqual(byNameBox.getCurrentRowIndex(), 6, 'row index from name box C7');
});

suite('Feishu Adapter - Shell-Frame Rejection');
setPage({
  // Feishu shell/drawer UIs re-use ARIA roles for menus and file lists.
  // On a non-/sheets/ URL we must not claim to be the adapter based on
  // those generic signals alone, or the popup will bind to the wrong frame.
  url: 'https://feishu.cn/drive/me',
  html: `
    <aside class="side-nav">
      <div role="grid">
        <div role="row"><div role="gridcell">文件</div></div>
        <div role="row"><div role="gridcell">最近</div></div>
      </div>
    </aside>
  `,
});
const feishuShellAdapter = createAdapterByName('飞书表格');
test('仅有导航 ARIA role 的 shell frame 不应被识别为飞书表格', () => {
  assert(!feishuShellAdapter.detect(), 'feishu should reject shell nav frame');
});

setPage({
  // Shell frame that happens to share a /sheets/ URL but has no sheet
  // markup (e.g. a top frame wrapping an actual sheet iframe). It must
  // not win adapter detection just because the URL contains /sheets/.
  url: 'https://feishu.cn/sheets/shtcnXYZ',
  html: `
    <div class="page-shell">
      <div role="grid"><div role="row"><div role="gridcell">菜单</div></div></div>
    </div>
  `,
});
const feishuShellOnSheetsPath = createAdapterByName('飞书表格');
test('/sheets/ 路径下无真实行或 canvas 的 shell frame 不应通过 detect', () => {
  assert(
    !feishuShellOnSheetsPath.detect(),
    'shell frame on /sheets/ path without rows/canvas should not detect'
  );
});

setPage({
  // Real virtualized sheet that has rendered its canvas but has no
  // row markers yet — detect must still succeed so the content script
  // attaches and observes further mutations.
  url: 'https://feishu.cn/sheets/shtcnABC',
  html: `
    <div class="feishu-spreadsheet">
      <canvas width="800" height="600"></canvas>
    </div>
  `,
});
const feishuCanvasOnly = createAdapterByName('飞书表格');
test('仅有 canvas 的飞书表格 frame 仍应通过 detect', () => {
  assert(feishuCanvasOnly.detect(), 'canvas-only feishu frame should detect');
});

setPage({
  // Non-Feishu host must never match regardless of markup.
  url: 'https://example.com/sheets/abc',
  html: `<div class="feishu-grid"><div data-row="1"><div class="cell">x</div></div></div>`,
});
const feishuForeignHost = createAdapterByName('飞书表格');
test('非飞书域名不应被识别', () => {
  assert(!feishuForeignHost.detect(), 'non-feishu host should not detect');
});

suite('Google Adapter');
setPage({
  url: 'https://docs.google.com/spreadsheets/d/abc/edit',
  html: `
    <div class="waffle">
      <div data-row="0" data-col="0"><div class="grid-cell">名称</div></div>
      <div data-row="0" data-col="1"><div class="grid-cell">金额</div></div>
      <div data-row="1" data-col="0"><div class="grid-cell">预算</div></div>
      <div data-row="1" data-col="1"><div class="grid-cell">100</div></div>
    </div>
  `,
});
const googleAdapter = createAdapterByName('Google 表格');
test('detect/getHeaders', () => {
  assert(googleAdapter.detect(), 'google detect');
  assertArrayEqual(googleAdapter.getHeaders(), ['名称', '金额'], 'google headers');
});
test('getCell/getColumnCount', () => {
  assertEqual(googleAdapter.getCell(1, 1), '100', 'google cell');
  assertEqual(googleAdapter.getColumnCount(), 2, 'google columns');
});

console.log(`\n${'─'.repeat(50)}`);
if (fail === 0) {
  console.log(`\n✅ 全部通过 (${pass} tests)\n`);
  process.exit(0);
}
console.log(`\n❌ ${fail} 失败, ${pass} 通过\n`);
process.exit(1);
