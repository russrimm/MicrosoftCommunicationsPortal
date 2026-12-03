'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const releasePlans = require('../releaseplans.js');

const ROOT = path.join(__dirname, '..');
const POWER_APPS_ID = 'e72f17ac-715d-e911-a968-000d3a4e32b5';
const PRO_DEV_ID = 'f3f92645-5223-ea11-a810-000d3a8f0f1e';

function rawItem(overrides) {
  return {
    id: 570865,
    title: 'Power Apps: Modern look for the mail app',
    description: '<p>Extends the refreshed look to the mail app.</p>',
    moreInfoUrls: ['https://learn.microsoft.com/en-us/power-apps/user/modern-fluent-design'],
    products: ['Power Apps'],
    generalAvailabilityDate: '2026-10',
    previewAvailabilityDate: '2026-08',
    status: 'Launched',
    ...overrides,
  };
}

test('release plan products are allow-listed by legacy GUID and never include unmapped products', () => {
  const powerApps = releasePlans.releasePlanProduct(POWER_APPS_ID.toUpperCase());
  assert.equal(powerApps.roadmapProduct, 'Power Apps');
  assert.equal(releasePlans.releasePlanProduct(PRO_DEV_ID), null);
  assert.equal(releasePlans.releasePlanProduct("x' or 1 eq 1"), null);
  assert.equal(releasePlans.releasePlanProduct(''), null);
});

test('releasePlanQueryPath targets only the roadmap API for the allow-listed product', () => {
  for (const product of releasePlans.RELEASE_PLAN_PRODUCTS) {
    const p = releasePlans.releasePlanQueryPath(product);
    assert.ok(p.startsWith('/releasecommunications/api/v2/m365?$top=500&$filter='), product.name);
    assert.equal(decodeURIComponent(p.split('$filter=')[1]), `products/any(p:p eq '${product.roadmapProduct}')`);
  }
});

test('toReleasePlans reshapes roadmap items into the legacy record layout without inventing fields', () => {
  const product = releasePlans.releasePlanProduct(POWER_APPS_ID);
  const [plan] = releasePlans.toReleasePlans([rawItem()], product);
  assert.equal(plan.ReleasePlanID, 'roadmap-570865');
  assert.equal(plan.FeatureName, 'Power Apps: Modern look for the mail app');
  assert.equal(plan.Product, 'Power Apps');
  assert.equal(plan.ProductId, POWER_APPS_ID);
  assert.equal(plan.GAStatus, 'Launched');
  assert.equal(plan.GADate, '10/01/2026');
  assert.equal(plan.GADateValue, 'October 2026');
  assert.equal(plan.PublicPreviewDate, '08/01/2026');
  assert.equal(plan.PPDateValue, 'August 2026');
  assert.equal(plan.DocsUrl, 'https://learn.microsoft.com/en-us/power-apps/user/modern-fluent-design');
  assert.equal(plan.RoadmapUrl, 'https://www.microsoft.com/en-us/microsoft-365/roadmap?id=570865');
  // The roadmap publishes none of these, so they stay empty.
  for (const key of ['ProductArea', 'FeatureType', 'EnabledFor', 'FeatureDetails']) assert.equal(plan[key], '');
  assert.equal('GAReleaseWaveName' in plan, false);

  const [undated] = releasePlans.toReleasePlans([rawItem({ id: 7, generalAvailabilityDate: null, previewAvailabilityDate: null })], product);
  assert.equal(undated.GADate, '');
  assert.equal(undated.GADateValue, '');
});

test('toReleasePlans drops cancelled, duplicate, and malformed records', () => {
  const product = releasePlans.releasePlanProduct(POWER_APPS_ID);
  const plans = releasePlans.toReleasePlans([
    rawItem(),
    rawItem(),
    rawItem({ id: 2, status: 'Cancelled' }),
    rawItem({ id: 3, title: '' }),
    rawItem({ id: 'abc' }),
    null,
  ], product);
  assert.deepEqual(plans.map(p => p.ReleasePlanID), ['roadmap-570865']);
  assert.deepEqual(releasePlans.toReleasePlans(undefined, product), []);
});

test('server code and pages no longer contact the retired Release Planner host', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.doesNotMatch(server, /requestReleasePlans|releaseplanner-json|feature-geo\/|API_HOST|empty-products|ADMIN_TOKEN/);
  assert.doesNotMatch(server, /hostname:\s*['"]releaseplans\.microsoft\.com/);
  for (const page of ['powerplatform.html', 'guidedreport.html', 'featuregeo.html']) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.doesNotMatch(html, /https:\/\/releaseplans\.microsoft\.com/, `${page} still calls the retired host`);
  }
  const nav = fs.readFileSync(path.join(ROOT, 'static', 'nav.js'), 'utf8');
  assert.doesNotMatch(nav, /featuregeo/);
});

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer(t) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes(`http://localhost:${port}`)) { clearTimeout(timer); resolve(); }
    });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited early (${code})`)); });
  });
  return `http://127.0.0.1:${port}`;
}

test('/api/proxy validates ids, answers unmapped products locally, and /api/featuregeo is retired', async (t) => {
  const base = await startServer(t);

  const invalid = await fetch(`${base}/api/proxy?productId=${encodeURIComponent("x' or 1 eq 1")}`);
  assert.equal(invalid.status, 400);

  const missing = await fetch(`${base}/api/proxy`);
  assert.equal(missing.status, 400);

  const unmapped = await fetch(`${base}/api/proxy?langCode=en-US&productId=${PRO_DEV_ID}`);
  assert.equal(unmapped.status, 200);
  assert.deepEqual(await unmapped.json(), { results: [], source: 'AI at Work roadmap', unsupported: true });

  const geo = await fetch(`${base}/api/featuregeo`);
  assert.equal(geo.status, 410);
  const body = await geo.json();
  assert.equal(body.retired, true);
  assert.deepEqual(body.items, []);

  const page = await fetch(`${base}/featuregeo`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /This page is retired/);
});
