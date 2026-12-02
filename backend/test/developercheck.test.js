'use strict';
/** Is the searched term a real developer, and which one? Evidence, the score, the stop, and the "which one are you looking for?" cards. Stubs for every source; no network. */
const assert = require('assert');
const DC = require('../engine/developerCheck');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const IN = { iso: 'IN', name: 'India' }, GB = { iso: 'GB', name: 'United Kingdom' };
const fakeIndex = entries => ({ byId: new Map(entries.map((e, i) => ['i' + i, e])) });
const proj = (dev, city, market = 'in', legal) => ({ market, city, developer: { name: dev, legal: legal ? [legal] : [], aliases: [] }, source: { url: 'https://r.example/' + dev } });

(async () => {
  console.log('the evidence and the score');
  await t('independent evidence adds up and none of it alone is certain; open-web-only evidence stays under the bar', () => {
    assert.strictEqual(DC.score([{ kind: 'rera_exact' }]), 0.9); assert.strictEqual(DC.score([{ kind: 'rera_exact' }, { kind: 'lexical' }]), 0.93);
    assert(DC.score([{ kind: 'ladder_web' }, { kind: 'lexical' }]) < DC.THRESHOLD); assert(DC.score([{ kind: 'ladder_official' }]) >= DC.THRESHOLD);
    assert(DC.score([{ kind: 'registry' }]) < DC.THRESHOLD, 'a company register alone only says it is a company'); assert(DC.score([{ kind: 'registry' }, { kind: 'lexical' }]) >= DC.THRESHOLD);
    assert(DC.score(Array(20).fill({ kind: 'rera_exact' })) <= 0.99); assert.strictEqual(DC.score([]), 0);
  });
  await t('company-like words make a developer search when no property word is there', () => {
    assert(DC.looksLikeDeveloper('DGS Developers')); assert(DC.looksLikeDeveloper('Sai Krupa Builders Pvt Ltd')); assert(!DC.looksLikeDeveloper('Hubtown Celeste Heights')); assert(!DC.looksLikeDeveloper('DGS'));
  });
  await t('a typed name against a registered name: exact, close, or not at all', () => {
    assert.strictEqual(DC.matchType('DGS Developers', 'DGS Developers Private Limited'), 'exact'); assert.strictEqual(DC.matchType('DGS', 'DGS Infra LLP'), 'close');
    assert.strictEqual(DC.matchType('DGS', 'Sai Krupa Builders'), null); assert.strictEqual(DC.matchType('Lodha', 'Lodha Developers Ltd'), 'close');
  });

  console.log('which one are you looking for');
  const dgs = [
    { legalName: 'DGS Developers Private Limited', state: 'Haryana', city: 'Gurugram', registrationNumbers: ['HRERA-PKL-1'], projectNames: ['A', 'B', 'C'], url: 'https://haryanarera.gov.in/x', matchType: 'exact' },
    { legalName: 'DGS Developers LLP', state: 'Karnataka', city: 'Bengaluru', registrationNumbers: ['PRM/KA/RERA/1251/309/PR/1'], projects: 2, url: 'https://rera.karnataka.gov.in/y', matchType: 'exact' },
    { legalName: 'DGS Developers (India) Limited', state: 'Bihar', city: 'Patna', registrationNumbers: ['BRERAP00123'], projects: 1, url: 'https://rera.bihar.gov.in/z', matchType: 'exact' },
    { legalName: 'DGS Developers and Infra Pvt Ltd', state: 'Andhra Pradesh', city: 'Vizag', registrationNumbers: ['P01100001'], projects: 4, url: 'https://rera.ap.gov.in/w', matchType: 'exact' },
  ];
  await t('four different companies of one name come back as four cards, each with legal name, place, registration id, project count and source', async () => {
    const r = await DC.resolve({ query: 'DGS Developers', selected: IN }, { rera: async () => dgs });
    assert.strictEqual(r.status, 'needs_confirmation'); assert.strictEqual(r.candidates.length, 4);
    for (const c of r.candidates) { assert.strictEqual(c.kind, 'developer'); assert(c.name && c.state && c.city && c.country === 'IN' && c.countryName === 'India' && c.registrationId && c.projects >= 1 && c.source.url && c.source.label); }
    assert.deepStrictEqual(r.candidates.map(c => c.state).sort(), ['Andhra Pradesh', 'Bihar', 'Haryana', 'Karnataka']); assert.strictEqual(new Set(r.candidates.map(c => c.id)).size, 4);
    assert.strictEqual(r.candidates.find(c => c.state === 'Haryana').projects, 3, 'the project count is the number of projects listed');
  });
  await t('the same company found by two sources is one card, with both sources counted', async () => {
    const r = await DC.resolve({ query: 'DGS Developers', selected: IN }, { rera: async () => [dgs[0]], index: fakeIndex([proj('DGS Developers', 'Gurugram', 'in', 'DGS Developers Private Limited')]) });
    assert.strictEqual(r.status, 'confirmed'); assert(r.confidence > 0.9, String(r.confidence)); assert.strictEqual(r.entity.legalName, 'DGS Developers Private Limited'); assert.strictEqual(r.entity.registrationId, 'HRERA-PKL-1');
  });
  await t('one company in the project index with three projects is one confirmed entity with a project count of three', async () => {
    const r = await DC.resolve({ query: 'Hubtown', selected: IN }, { index: fakeIndex([proj('Hubtown', 'Mumbai'), proj('Hubtown', 'Mumbai'), proj('Hubtown', 'Mumbai'), proj('Lodha', 'Mumbai')]) });
    assert.strictEqual(r.status, 'confirmed'); assert.strictEqual(r.entity.projects, 3);
  });
  await t('two companies of one name in different cities of the index are two cards', async () => {
    const r = await DC.resolve({ query: 'Sunrise Builders', selected: IN }, { index: fakeIndex([proj('Sunrise Builders', 'Pune'), proj('Sunrise Builders', 'Nagpur')]) });
    assert.strictEqual(r.status, 'needs_confirmation'); assert.deepStrictEqual(r.candidates.map(c => c.city).sort(), ['Nagpur', 'Pune']);
  });
  await t('nothing found anywhere is "none": the search goes on to the first look, whose findings are scored after it', async () => {
    const r = await DC.resolve({ query: 'Zzyzx Realty', selected: IN }, { rera: async () => [], index: fakeIndex([proj('Lodha', 'Mumbai')]) });
    assert.strictEqual(r.status, 'none'); assert.deepStrictEqual(r.coverage.asked, ['index', 'rera']); assert.deepStrictEqual(r.coverage.failed, []);
  });
  await t('a source that fails or is too slow is recorded as not asked, never fatal', async () => {
    const r = await DC.resolve({ query: 'DGS Developers', selected: IN }, { rera: async () => { throw new Error('portal down'); }, registry: null, ms: 50 });
    assert.strictEqual(r.status, 'none'); assert.deepStrictEqual(r.coverage.failed, ['rera']);
    const slow = await DC.resolve({ query: 'DGS Developers', selected: IN }, { rera: () => new Promise(() => {}), ms: 30 }); assert.deepStrictEqual(slow.coverage.failed, ['rera']);
  });
  await t('only the selected country counts; a developer found only elsewhere is returned as "elsewhere" cards', async () => {
    const r = await DC.resolve({ query: 'Barratt', selected: IN }, { index: fakeIndex([proj('Barratt Developments', 'London', 'uk', 'Barratt Developments Plc')]) });
    assert.strictEqual(r.candidates.length, 0); assert.strictEqual(r.elsewhere.length, 1); assert.strictEqual(r.elsewhere[0].country, 'GB'); assert.strictEqual(r.elsewhere[0].kind, 'developer');
    const gb = await DC.resolve({ query: 'Barratt', selected: GB }, { index: fakeIndex([proj('Barratt Developments', 'London', 'uk', 'Barratt Developments Plc')]) });
    assert.strictEqual(gb.status, 'confirmed');
  });
  await t('a company register hit alone is not enough; with company words in the name it is', async () => {
    const reg = async () => [{ legalName: 'Acme Foods Limited', id: '01234567', url: 'https://find-and-update.company-information.service.gov.uk/company/01234567' }];
    assert.strictEqual((await DC.resolve({ query: 'Acme Foods', selected: GB }, { registry: reg })).status, 'none');
    const regB = async () => [{ legalName: 'Acme Builders Limited', id: '07654321' }];
    assert.strictEqual((await DC.resolve({ query: 'Acme Builders', selected: GB }, { registry: regB })).status, 'confirmed');
  });
  await t('the cards come back cleaned: no markup, bounded', async () => {
    const r = await DC.resolve({ query: 'Evil Builders', selected: IN }, { rera: async () => [{ legalName: '<b>Evil Builders</b> ' + 'X'.repeat(300), state: '<i>Goa</i>', registrationNumbers: ['<x>1'], projects: 2, matchType: 'exact' }, { legalName: 'Evil Builders Ltd', state: 'Kerala', registrationNumbers: ['2'], projects: 1, matchType: 'exact' }] });
    assert(!/[<>]/.test(JSON.stringify(r.candidates)) && r.candidates.every(c => c.name.length <= 120));
  });

  console.log('after the first look');
  await t('an official page naming the company passes; open-web mentions alone do not, and the stop says why', () => {
    const base = { query: 'DGS Developers', project: {}, sources: [] };
    assert(DC.scoreAfterFirstLook({ ...base, entities: [{ name: 'DGS Developers Pvt Ltd', role: 'promoter', sources: ['https://maharerait.maharashtra.gov.in/x'] }] }).isDeveloper);
    const web = DC.scoreAfterFirstLook({ ...base, entities: [{ name: 'DGS Developers Pvt Ltd', role: 'promoter', sources: ['https://blog.example.com/dgs'] }] }); assert(web.confidence >= 0.45 && web.confidence < DC.THRESHOLD, String(web.confidence)); assert(!web.isDeveloper === (web.confidence < DC.THRESHOLD));
    const none = DC.scoreAfterFirstLook({ query: 'Potato Chips', entities: [], project: {}, sources: [] }); assert(!none.isDeveloper && none.confidence === 0);
    assert(!DC.scoreAfterFirstLook({ query: 'Lodha Park', entities: [{ name: 'Macrotech Developers', role: 'parent' }], project: {} }).isDeveloper, 'an unrelated company name is not evidence');
  });
  await t('SEARCH_DEVELOPER_CHECK is off unless it says on', () => { assert.strictEqual(DC.enabled({}), false); assert.strictEqual(DC.enabled({ SEARCH_DEVELOPER_CHECK: 'on' }), true); });
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
