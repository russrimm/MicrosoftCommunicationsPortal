'use strict';

// Release-plan data for /proxy and /api/proxy (Power Platform Release Planner
// page and Guided Report), served from the AI at Work roadmap through the
// Release Communications API. The retired Release Planner host
// (releaseplans.microsoft.com) is never contacted.
//
// The pages still identify products by their Release Planner GUIDs, so this
// module maps each GUID to the roadmap product name (the allow-list: only these
// names are ever sent upstream) and reshapes roadmap items into the record
// layout the pages already read. Fields the roadmap does not publish (wave,
// feature type, product area, "enabled for") are left empty, never invented.

const { docsUrl, parseRoadmapDate, ROADMAP_API_PATH, ROADMAP_ITEM_URL } = require('./briefing.js');

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// Legacy Release Planner product GUID -> roadmap product. Power Platform pro
// development and Microsoft Sustainability Manager have no roadmap product, so
// they are intentionally absent and resolve to an empty result.
const RELEASE_PLAN_PRODUCTS = [
  { id: 'e72f17ac-715d-e911-a968-000d3a4e32b5', name: 'Power Apps', roadmapProduct: 'Power Apps' },
  { id: 'e92f17ac-715d-e911-a968-000d3a4e32b5', name: 'Power Automate', roadmapProduct: 'Power Automate' },
  { id: 'a0e02858-50a4-ea11-a812-000d3a8faea9', name: 'Microsoft Dataverse', roadmapProduct: 'Microsoft Dataverse' },
  { id: 'dbedfa94-1517-ea11-a811-000d3a8f010c', name: 'Power Platform governance and administration', roadmapProduct: 'Microsoft Power Platform governance and administration' },
  { id: '1197f7de-0a44-ec11-8c62-00224829b77f', name: 'Power Pages', roadmapProduct: 'Power Pages' },
  { id: 'bb2f17ac-715d-e911-a968-000d3a4e32b5', name: 'Dynamics 365 Sales', roadmapProduct: 'Dynamics 365 Sales' },
  { id: 'bf2f17ac-715d-e911-a968-000d3a4e32b5', name: 'Dynamics 365 Customer Service', roadmapProduct: 'Dynamics 365 Customer Service' },
  { id: '656ef9c3-c601-ef11-a1fd-6045bdfe3ffa', name: 'Dynamics 365 Contact Center', roadmapProduct: 'Dynamics 365 Contact Center' },
  { id: 'c12f17ac-715d-e911-a968-000d3a4e32b5', name: 'Dynamics 365 Field Service', roadmapProduct: 'Dynamics 365 Field Service' },
  { id: '50a470c0-d3b7-e911-a992-000d3a4f3343', name: 'Dynamics 365 Finance', roadmapProduct: 'Dynamics 365 Finance' },
  { id: 'e1a941d5-d3b7-e911-a992-000d3a4f3343', name: 'Dynamics 365 Supply Chain Management', roadmapProduct: 'Dynamics 365 Supply Chain Management' },
  { id: '1304b79a-d3b7-e911-a992-000d3a4f3343', name: 'Dynamics 365 Project Operations', roadmapProduct: 'Dynamics 365 Project Operations' },
  { id: '92fdd980-d3b7-e911-a992-000d3a4f3343', name: 'Dynamics 365 Human Resources', roadmapProduct: 'Dynamics 365 Human Resources' },
  { id: '03283a34-cab7-e911-a963-000d3a4f3883', name: 'Dynamics 365 Commerce', roadmapProduct: 'Dynamics 365 Commerce' },
  { id: 'c92f17ac-715d-e911-a968-000d3a4e32b5', name: 'Dynamics 365 Business Central', roadmapProduct: 'Dynamics 365 Business Central' },
  { id: '1480bbd4-7256-ee11-be6f-000d3a574715', name: 'Dynamics 365 Customer Insights - Data', roadmapProduct: 'Dynamics 365 Customer Insights - Data' },
  { id: '940fa520-7756-ee11-be6f-000d3a574715', name: 'Dynamics 365 Customer Insights - Journeys', roadmapProduct: 'Dynamics 365 Customer Insights - Journeys' },
  { id: 'e30c6971-52c8-e911-a968-000d3a4f3883', name: 'Finance and Operations cross-app capabilities', roadmapProduct: 'Dynamics 365 Finance and Operations cross-app' },
];
const PRODUCT_BY_ID = new Map(RELEASE_PLAN_PRODUCTS.map(p => [p.id, p]));

function releasePlanProduct(productId) {
  return PRODUCT_BY_ID.get(String(productId || '').toLowerCase()) || null;
}

// Server-side OData query for one allow-listed roadmap product. `$top=500`
// covers the largest tracked product (Dynamics 365 Business Central, ~135).
function releasePlanQueryPath(product) {
  const filter = `products/any(p:p eq '${product.roadmapProduct}')`;
  return `${ROADMAP_API_PATH}?$top=500&$filter=${encodeURIComponent(filter)}`;
}

// "2026-11-01" -> "11/01/2026" (the layout the pages parse) and "November 2026".
function legacyDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return { date: '', label: '' };
  return { date: `${m[2]}/${m[3]}/${m[1]}`, label: `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` };
}

// Reshape one roadmap item into the record layout the pages read. Returns null
// for cancelled items and records without a numeric id or a title.
function toReleasePlan(raw, product) {
  if (!raw || !/^\d+$/.test(String(raw.id)) || !raw.title) return null;
  if (/^cancel/i.test(String(raw.status || ''))) return null;
  const ga = legacyDate(parseRoadmapDate(raw.generalAvailabilityDate));
  const preview = legacyDate(parseRoadmapDate(raw.previewAvailabilityDate));
  return {
    ReleasePlanID: `roadmap-${raw.id}`,
    FeatureName: String(raw.title).trim(),
    Product: product.name,
    ProductId: product.id,
    ProductArea: '',
    FeatureType: '',
    EnabledFor: '',
    BusinessValue: String(raw.description || ''),
    FeatureDetails: '',
    GAStatus: String(raw.status || ''),
    GADate: ga.date,
    GADateValue: ga.label,
    PublicPreviewDate: preview.date,
    PPDateValue: preview.label,
    DocsUrl: docsUrl(raw),
    RoadmapUrl: `${ROADMAP_ITEM_URL}${raw.id}`,
  };
}

function toReleasePlans(items, product) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(items) ? items : []) {
    const plan = toReleasePlan(raw, product);
    if (!plan || seen.has(plan.ReleasePlanID)) continue;
    seen.add(plan.ReleasePlanID);
    out.push(plan);
  }
  return out;
}

module.exports = {
  RELEASE_PLAN_PRODUCTS,
  releasePlanProduct,
  releasePlanQueryPath,
  toReleasePlan,
  toReleasePlans,
};
