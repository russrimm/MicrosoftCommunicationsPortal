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

function loadExporter() {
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
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'static', 'outlook-export.js'), 'utf8'), context);
  const source = [
    slice('const MC_DIGEST_COLUMNS', 'function getWeeklyPowerPlatformRows'),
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
  const headers = [...html.matchAll(/<th\b[^>]*>([^<]*)<\/th>/g)].map(m => m[1].replace('&#39;', "'"));
  assert.deepEqual(headers, DIGEST_COLUMNS);
  for (const removed of ['Category', 'Severity', 'Status', 'Last Modified']) {
    assert.ok(!headers.includes(removed), `${removed} column must be removed`);
  }
  assert.equal((html.match(/<td\b[^>]*data-label=/g) || []).length, 5);
});

test('weekly digest keeps escaping, links, and plain-text summaries', () => {
  const { html } = runDigest();
  assert.match(html, /<a href="https:\/\/example\.test\/message\/MC1"/);
  assert.match(html, /Title &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.match(html, /Summary text/);
});

test('weekly digest table is fluid and responsive', () => {
  const { html } = runDigest();
  assert.match(html, /class="oe-data"[^>]*width="100%"/);
  assert.match(html, /class="oe-scroll"/);
  assert.match(html, /@media screen and \(max-width:640px\)/);
  assert.match(html, /@media print/);
  assert.ok(!/width:\d+px/.test(html.match(/<thead>[\s\S]*<\/thead>/)[0]), 'no fixed pixel column widths');
});

test('the full Message Center export keeps its nine columns', () => {
  const { exportMessagesToHtml, captured } = loadExporter();
  exportMessagesToHtml([MESSAGE], 'html', {});
  assert.equal(captured[0].columns.length, 9);
  assert.ok(!captured[0].responsive);
});
