// Tests for the Message Center "Power Platform: last 7 days" export: the digest
// must contain exactly five columns and render a responsive, escaped table.
// messagecenter.html's inline export code and static/outlook-export.js are
// loaded into a Node `vm` context with minimal browser stubs.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'messagecenter.html'), 'utf8');
const DIGEST_COLUMNS = ['Message ID', 'Product / Service', 'Title', 'Published', 'Summary'];

function slice(startMarker, endMarker) {
  const start = PAGE.indexOf(startMarker);
  const end = PAGE.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `markers not found: ${startMarker}`);
  return PAGE.slice(start, end);
}

function loadExporter(overrides) {
  const captured = [];
  const window = {
    CPUtil: { formatDateInput: () => '2026-01-01' },
    ExportFormats: { download: (spec) => captured.push(spec) },
  };
  const context = {
    window,
    document: { getElementById: () => null },
    alert: () => {},
    messageCenterWarning: '',
    currentFiltered: [],
    getServiceName: (s) => String(s),
    getMessageDescription: (m) => m.description,
    messageExternalUrl: (id) => 'https://example.test/message/' + id,
    ...(overrides || {}),
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'static', 'outlook-export.js'), 'utf8'), context);
  const source = [
    slice('const MC_WEEKLY_DAYS', 'function getWeeklyPowerPlatformRows'),
    slice('function exportMessagesToHtml', '\n    if (window.CPUtil) {'),
    'this.exportMessagesToHtml = exportMessagesToHtml;',
  ].join('\n');
  vm.runInContext(source, context);
  return { exportMessagesToHtml: context.exportMessagesToHtml, captured, OutlookExport: window.OutlookExport };
}

const MESSAGE = {
  id: 'MC1',
  title: 'Title <script>alert(1)</script>',
  services: ['Power Apps'],
  category: 'Plan for change',
  severity: 'high',
  tags: ['Updated'],
  startDateTime: '2026-01-01T10:00:00Z',
  lastModifiedDateTime: '2026-01-02T10:00:00Z',
  description: '<p>Summary <b>text</b> <img src=x onerror=alert(1)></p>',
};

function runDigest() {
  const { exportMessagesToHtml, captured, OutlookExport } = loadExporter();
  exportMessagesToHtml([MESSAGE], 'html', { digest: true, title: 'Digest', filenamePrefix: 'd-' });
  assert.equal(captured.length, 1);
  return { spec: captured[0], html: OutlookExport.buildHtml(captured[0]) };
}

test('weekly digest has exactly the five requested columns in order', () => {
  const { spec, html } = runDigest();
  assert.deepEqual(Array.from(spec.columns), DIGEST_COLUMNS);
  assert.equal(spec.rows[0].length, 5);
  const headers = [...html.matchAll(/<th\b[^>]*><div[^>]*><span style="font-weight:normal">([^<]*)<\/span>/g)]
    .map(m => m[1].replace('&#39;', "'"));
  assert.deepEqual(headers, DIGEST_COLUMNS);
  for (const removed of ['Category', 'Severity', 'Status', 'Last Modified']) {
    assert.ok(!headers.includes(removed), `${removed} column must be removed`);
  }
  assert.equal((html.match(/<td style="text-align:left; line-height:1\.45;/g) || []).length, 5);
});

test('weekly digest keeps escaping, plain links, and plain-text summaries', () => {
  const { html } = runDigest();
  assert.match(html, /<a href="https:\/\/example\.test\/message\/MC1" target="_blank" rel="noopener noreferrer">MC1<\/a>/);
  assert.match(html, /Title &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.match(html, /Summary text/);
  assert.ok(!/<strong>|font-weight:(bold|700)/.test(html), 'dates are not bold by default');
});

test('weekly digest uses the exact section bar and data table markup', () => {
  const { html } = runDigest();
  const font = "'Segoe UI',Aptos,Calibri,Arial,sans-serif";
  const bar = '<table cellspacing="0" cellpadding="0" style="margin-top:22px; width:100%; box-sizing:border-box; '
    + 'border-collapse:collapse; border-spacing:0px"><tbody><tr><td style="line-height:normal; '
    + 'background-color:rgb(15,61,122); padding:10px 14px; color:rgb(255,255,255)">'
    + `<div style="line-height:normal; font-family:${font}; font-size:16px">`
    + '<span style="font-weight:600">Power Platform and Copilot Studio: last 7 days</span></div></td></tr></tbody></table>';
  const table = '<table cellspacing="0" cellpadding="0" style="border:1px solid rgb(209,213,219); width:100%; '
    + 'box-sizing:border-box; border-collapse:collapse; border-spacing:0px"><thead>';
  assert.ok(html.includes(bar + table), 'bar table is immediately followed by the data table');

  const th = (label, width) => '<th style="text-align:left; line-height:1.45; border:1px solid rgb(209,213,219); '
    + 'background-color:rgb(243,244,246); padding:10px 12px; vertical-align:top; color:rgb(17,24,39)'
    + (width ? `; width:${width}px` : '') + '">'
    + `<div style="text-align:left; line-height:1.45; font-family:${font}; font-size:13px">`
    + `<span style="font-weight:normal">${label}</span></div></th>`;
  assert.ok(html.includes(table + '<tr>' + th('Message ID', 110) + th('Product / Service', 170)
    + th('Title', 260) + th('Published', 110) + th('Summary')));

  const td = '<td style="text-align:left; line-height:1.45; border:1px solid rgb(209,213,219); '
    + 'padding:10px 12px; vertical-align:top; color:rgb(31,41,55)">'
    + `<div style="text-align:left; line-height:1.45; font-family:${font}; font-size:13px">Power Apps</div></td>`;
  assert.ok(html.includes(td));
});

test('weekly digest is wrapped for narrow screens without changing table styles', () => {
  const { html } = runDigest();
  assert.match(html, /<div class="oe-scroll"><table/);
  assert.match(html, /\.oe-scroll \{ width:100%; overflow-x:auto/);
  assert.match(html, /@media screen and \(max-width:640px\)/);
  assert.match(html, /@media print/);
});

test('the full Message Center export keeps its nine columns', () => {
  const { exportMessagesToHtml, captured } = loadExporter();
  exportMessagesToHtml([MESSAGE], 'html', {});
  assert.equal(captured[0].columns.length, 9);
  assert.ok(!captured[0].layout);
});

test('a failing export resets the Export button and tells the user instead of hanging', () => {
  const button = { disabled: false, textContent: '⬇ Export' };
  const alerts = [];
  const { exportMessagesToHtml, OutlookExport } = loadExporter({
    document: { getElementById: (id) => (id === 'mc-export-btn' ? button : null) },
    alert: (message) => alerts.push(message),
  });
  // Simulates a stale cached outlook-export.js that predates plainLink.
  delete OutlookExport.plainLink;
  exportMessagesToHtml([MESSAGE], 'html', { digest: true });
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, '⬇ Export');
  assert.equal(alerts.length, 1);
});

test('every page loads the export scripts with the same cache-busting version', () => {
  const versions = new Set();
  for (const file of fs.readdirSync(ROOT).filter(name => name.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const match of html.matchAll(/\/static\/(?:outlook-export|export-formats)\.js(\?v=[^"']+)?/g)) {
      assert.ok(match[1], `${file} loads ${match[0]} without a ?v= cache-busting tag`);
      versions.add(match[1]);
    }
  }
  assert.equal(versions.size, 1, `export scripts use different versions: ${[...versions].join(', ')}`);
});
