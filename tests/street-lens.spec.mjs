/*
 * Drives apps/street-lens.html in a real browser against made-up sources whose every text holds
 * markup. School names come from Wikidata, business names from their owners, petitions from the
 * public: whatever they hold must be shown as written, and must never become part of the page.
 *
 *   npx playwright install chromium     # once
 *   node --test tests/street-lens.spec.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const appHtml = readFileSync(join(here, '..', 'apps', 'street-lens.html'), 'utf8');

/** Text that ends an attribute in either quote, opens an element that runs script, and holds an entity. */
const marked = (where) => `${where}'"\`>&lt;<img src=x onerror=window.__ran.push('${where}')>`;

/** Runs in the page: the gateway, with [marked] text wherever a source can put text. */
function sources({ t, calm }) {
  window.__ran = [];
  window.IRELAND_PATH = window.UK_PATH = 'M0 0';
  window.EventSource = class { addEventListener() {} close() {} };
  window.__queries = [];
  const place = { id: "it's a place", name: t.place, postcode: 'SE10 9JY', level: t.level, lat: 51.48, lon: 0,
    district: t.district, districtCode: 'E09000011', districtSlug: 'greenwich', lsoa: 'E01001652', lsoaName: t.lsoa, constituency: 'Greenwich' };
  const crimes = Array.from({ length: 3 }, () => ({ category: t.crime, month: calm ? '2026-10' : t.month }));
  const postcode = { postcode: 'SE10 9JY', latitude: 51.48, longitude: 0, outcode: 'SE10', admin_ward: t.ward, admin_district: t.district,
    lsoa: t.lsoa, parliamentary_constituency: 'Greenwich', codes: { admin_district: 'E09000011', lsoa: 'E01001652' } };
  const answer = { rows: [{ [t.column]: t.cell, list: [t.listed, 'b'], n: 3 }], cypher: t.cypher, warnings: [t.warning], cost: { apiCalls: 2, ms: t.ms } };
  window.gateway = {
    kg: {
      query: async ({ cypher, params }) => (window.__queries.push({ cypher, params }), { rows: cypher.includes('HAS_SCHOOL') ? [{ name: t.school }, { name: 'St Mary & St John' }] : [place] }),
      ask: async ({ question }) => {
        if (question.startsWith('fail')) throw new Error(t.failure);
        return question.startsWith('none') ? { ...answer, rows: [] } : answer;
      },
    },
    view: { run: async () => answer },
    parliament: {
      constituencySearch: async () => ({ items: [{ value: { id: 1, name: t.seat, currentRepresentation: { member: { value: { nameDisplayAs: t.member, latestParty: { name: t.party, backgroundColour: '112233' } } } } } }] }),
      electionResult: async () => ({ value: { result: t.result, majority: 1, turnout: 1, electorate: 2 } }),
    },
    nomis: {
      medianPay: async () => ({ obs: [{ obs_value: { value: 40000 } }] }),
      censusEthnicity: async () => ({ obs: [{ c2021_eth_20: { description: t.census }, obs_value: { value: 50 } }] }),
    },
    landRegistry: {
      ukhpiRegion: async () => ({ result: { items: [{ averagePrice: 2 }, { averagePrice: 1 }] } }),
      pricesPaid: async () => ({ result: { items: [{ pricePaid: 1, propertyAddress: { paon: t.house, street: t.street }, propertyType: { prefLabel: [{ _value: t.home }] }, transactionDate: t.sold }] } }),
    },
    policeUk: { streetCrimes: async () => crimes },
    fsa: { foodPlaces: async () => ({ establishments: [{ RatingValue: '1', BusinessName: t.business, BusinessType: t.trade }], meta: { totalCount: 1 } }) },
    eaFloods: { floodWarnings: async () => ({ items: [{ severity: t.severity, description: t.flood }] }) },
    postcodesIo: { reverseGeocode: async () => ({ result: [{ postcode: 'SE10 9JY' }] }), lookupPostcode: async () => ({ result: postcode }) },
    repository: { createEntry: async () => ({}), deleteEntry: async () => ({}) },
  };
}

const NAMES = ['place', 'level', 'district', 'lsoa', 'crime', 'month', 'ward', 'column', 'cell', 'listed', 'cypher', 'warning', 'ms', 'school',
  'seat', 'member', 'party', 'result', 'census', 'house', 'street', 'home', 'sold', 'business', 'trade', 'severity', 'flood', 'failure'];

async function open(browser, { calm = false } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => r.abort());
  await page.route('**/app-under-test.html', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: appHtml }));
  const t = Object.fromEntries(NAMES.map((n) => [n, calm ? n : marked(n)]));
  await page.addInitScript(sources, { t, calm });
  await page.goto('http://app.test/app-under-test.html');
  await page.waitForFunction(() => ['mp', 'cards', 'crime', 'eth', 'sales', 'schools', 'food', 'floods'].every((id) => document.getElementById(id)?.childElementCount));
  return { page, errors, t };
}

/** Nothing a source wrote became an element or ran. The wait lets a picture that will not load say so. */
async function nothingRan(page) {
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.__ran), [], 'no script from a source ran');
  assert.equal(await page.locator('img').count(), 0, 'no element came from a source');
}

const shows = async (page, id, names) => {
  const text = await page.locator(id).evaluate((el) => el.textContent);
  for (const name of names) assert.ok(text.includes(marked(name)), `${id} shows the ${name} as written, in: ${text.replace(/\s+/g, ' ').slice(0, 300)}`);
};

async function withPage(options, drive) {
  const browser = await chromium.launch();
  try { await drive(await open(browser, options)); } finally { await browser.close(); }
}

test('a place, its map and every section of its dossier show what a source wrote as text', () => withPage({}, async ({ page, errors }) => {
  await nothingRan(page);
  await shows(page, '#map', ['place']);
  await shows(page, '#chips', ['place', 'level']);
  await shows(page, '#dossier', ['place', 'level', 'district', 'lsoa']);
  await shows(page, '#mp', ['member', 'party', 'seat', 'result']);
  await shows(page, '#cards', ['district']);
  await shows(page, '#crime', ['month', 'crime']);
  await shows(page, '#eth', ['census']);
  await shows(page, '#sales', ['house', 'street', 'home', 'sold']);
  await shows(page, '#schools', ['school']);
  await shows(page, '#food', ['business', 'trade']);
  await shows(page, '#floods', ['severity', 'flood']);
  assert.equal(await page.locator('#crime .bar .t').first().getAttribute('title'), marked('crime'));
  assert.equal(await page.locator('#eth .eth span').first().getAttribute('title'), `${marked('census')} 50%`);
  await page.waitForFunction(() => !document.getElementById('trend'), null, { timeout: 15000 });
  await shows(page, '#crime', ['month']);
  assert.equal(await page.locator('#crime [title*="month"]').count() > 0, true, 'the trend is drawn');
  await nothingRan(page);
  assert.deepEqual(errors, []);
}));

test('a place found by a click on the map is shown as text', () => withPage({}, async ({ page }) => {
  await page.locator('#map').click({ position: { x: 5, y: 5 } });
  await page.waitForFunction(() => document.querySelector('#map .ghost'));
  await shows(page, '#map', ['ward']);
  await shows(page, '#dossier', ['ward']);
  await nothingRan(page);
}));

test('a question, its answer, an empty answer and a failure are shown as text', () => withPage({}, async ({ page }) => {
  await page.locator('#tab-ask').click();
  const ask = async (question) => { await page.locator('#freeq').fill(question); await page.locator('#freego').click(); };
  await ask(marked('question'));
  await page.waitForSelector('#askback');
  await shows(page, '#ask', ['question', 'column', 'cell', 'listed', 'cypher', 'ms']);
  assert.ok((await page.locator('#ask').textContent()).includes(marked('warning').slice(0, 90)), 'the warning is shown as written');
  await nothingRan(page);
  await page.locator('#askback').click();
  await ask(`none ${marked('question')}`);
  await page.waitForSelector('#askback');
  await shows(page, '#ask', ['question', 'cypher']);
  await nothingRan(page);
  await page.locator('#askback').click();
  await page.locator('.qparam').first().fill(marked('typed'));
  await page.locator('.qbtn', { has: page.locator('.qparam') }).first().locator('span').first().click();
  await page.waitForSelector('#askback');
  await shows(page, '#ask', ['typed', 'cell']);
  await nothingRan(page);
  await page.locator('#askback').click();
  await ask(`fail ${marked('question')}`);
  await page.waitForFunction(() => document.getElementById('ask').textContent.includes('Error:'));
  await shows(page, '#ask', ['question', 'failure']);
  await nothingRan(page);
}));

test("a place's schools are asked for with its id as a parameter", () => withPage({}, async ({ page }) => {
  await page.waitForFunction(() => window.__queries.some((q) => q.cypher.includes('HAS_SCHOOL')));
  const { cypher, params } = await page.evaluate(() => window.__queries.find((q) => q.cypher.includes('HAS_SCHOOL')));
  assert.ok(!cypher.includes("it's a place"), cypher);
  assert.deepEqual(JSON.parse(params), { id: "it's a place" });
}));

test('ordinary names look as they did', () => withPage({ calm: true }, async ({ page, errors }) => {
  assert.match(await page.locator('#schools').textContent(), /schools within 1\.5 km · 2\s*school · St Mary & St John/);
  assert.equal(await page.locator('#chips .placechip').count(), 1);
  assert.equal(await page.locator('#map .dot').count(), 1);
  assert.equal(await page.locator('#dossier section').count(), 6, 'crime, census, sales, schools, food and floods');
  assert.equal(await page.locator('#cards .stat').count(), 2);
  await page.waitForFunction(() => !document.getElementById('trend'), null, { timeout: 15000 });
  assert.match(await page.locator('#crime').textContent(), /six-month trend · ▲ 0% vs 2026-05/);
  await page.locator('#tab-ask').click();
  assert.equal(await page.locator('#ask .qgroup').count(), 6);
  await page.locator('.qbtn').first().click();
  await page.waitForSelector('#askback');
  assert.equal(await page.locator('#ask table tr').count(), 2);
  assert.match(await page.locator('#ask').textContent(), /1 row · 2 live fetches/);
  assert.deepEqual(errors, []);
}));
