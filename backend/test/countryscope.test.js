'use strict';
/** The selected country as a rule: reading what the front end sent, placing a project, and the suggestion cards. Pure functions, no network. */
const assert = require('assert');
const C = require('../engine/countryScope');
const COUNTRIES = require('../data/countries.json');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

/* one real-looking project per country, for the matrix */
const P = {
  GB: { name: 'Canary Wharf Riverside', developer: 'Riverside Homes Ltd', location: 'Canary Wharf, London', country: 'United Kingdom' },
  IN: { name: 'Hubtown Celeste', developer: 'Hubtown Limited', location: 'Worli, Mumbai', country: 'India', registration_ids: ['P51900008925'] },
  US: { name: 'Hudson Yards Residences', developer: 'Related Companies', location: 'Hudson Yards, New York', country: 'United States' },
  AE: { name: 'Palm Jumeirah Residences', developer: 'Nakheel', location: 'Palm Jumeirah, Dubai', country: 'UAE' },
  SG: { name: 'Marina One Residences', developer: 'M+S Pte Ltd', location: 'Singapore', country: 'SG' },
  CA: { name: 'Maple Court Towers', developer: 'Northgate', location: 'Toronto', country: 'Canada' },
  AU: { name: 'Harbour Point Apartments', developer: 'Meridian', location: 'Sydney', country: 'Australia' },
  DE: { name: 'Spree Lofts', developer: 'Berlin Bau', location: 'Berlin', country: 'Germany' },
};
const sel = iso => C.normalizeCountry(iso);

(async () => {
  console.log('reading the selected country');
  await t('every selectable country code reads as itself, with its name', () => {
    for (const c of COUNTRIES.filter(x => x.selectable)) { const r = C.normalizeCountry(c.iso); assert(r && r.iso === c.iso && r.name, c.iso); }
  });
  await t('the market code uk, the name United Kingdom, Britain and the UAE spellings all read right', () => {
    for (const v of ['UK', 'uk', 'GB', 'gb', 'United Kingdom', 'Britain', 'great britain']) assert.strictEqual(C.normalizeCountry(v).iso, 'GB', v);
    for (const v of ['AE', 'UAE', 'United Arab Emirates']) assert.strictEqual(C.normalizeCountry(v).iso, 'AE', v);
    assert.strictEqual(C.normalizeCountry('USA').iso, 'US'); assert.strictEqual(C.normalizeCountry('India').iso, 'IN'); assert.strictEqual(C.normalizeCountry('south africa').iso, 'ZA');
  });
  await t('junk is not a country', () => { for (const v of ['', null, undefined, 'XX', 'T1', 'Narnia', '12', 'U K']) assert.strictEqual(C.normalizeCountry(v), null, String(v)); });

  console.log('placing a project');
  await t('a project in the selected country is a match, for every country in the matrix', () => {
    for (const [iso, p] of Object.entries(P)) { const v = C.verify({ selected: sel(iso), query: p.name }, p); assert.strictEqual(v.status, 'match', iso + ': ' + v.why); assert(v.accept); }
  });
  await t('the same project is "other_country" for every other country picked, and says where it is', () => {
    for (const [iso, p] of Object.entries(P)) for (const other of Object.keys(P)) { if (other === iso) continue; const v = C.verify({ selected: sel(other), query: p.name }, p); assert.strictEqual(v.status, 'other_country', `${iso} project, ${other} picked`); assert.deepStrictEqual(v.found, [iso]); assert(!v.accept); }
  });
  await t('the country the project names decides alone: an Indian registration number with country GB is still wrong for GB', () => {
    const v = C.verify({ selected: sel('GB'), query: 'Hubtown Celeste' }, { ...P.IN, country: 'IN' }); assert.strictEqual(v.status, 'other_country');
    const v2 = C.verify({ selected: sel('GB'), query: 'Hubtown Celeste' }, { name: 'Hubtown Celeste', country: 'United Kingdom', location: 'London', registration_ids: ['P51900008925'] });
    assert.strictEqual(v2.status, 'other_country', 'an Indian RERA number on a project said to be in the UK');
  });
  await t('with no country named, the registration number and then the places decide', () => {
    assert.strictEqual(C.verify({ selected: sel('GB'), query: 'Celeste' }, { name: 'Celeste', registration_ids: ['P51900008925'] }).status, 'other_country');
    assert.strictEqual(C.verify({ selected: sel('GB'), query: 'Celeste' }, { name: 'Celeste', location: 'Mumbai' }).status, 'other_country');
    assert.strictEqual(C.verify({ selected: sel('IN'), query: 'Celeste' }, { name: 'Celeste', location: 'Worli' }).status, 'match');
  });
  await t('nothing placing the project anywhere is "unverified", which does not count', () => {
    const v = C.verify({ selected: sel('GB'), query: 'Riverside' }, { name: 'Riverside Tower' }); assert.strictEqual(v.status, 'unverified'); assert(!v.accept);
  });
  await t('an ambiguous place supports either country: Birmingham is in the UK and in the US', () => {
    assert.strictEqual(C.verify({ selected: sel('GB'), query: 'Bullring Heights' }, { name: 'Bullring Heights', location: 'Birmingham' }).status, 'match');
    assert.strictEqual(C.verify({ selected: sel('US'), query: 'Bullring Heights' }, { name: 'Bullring Heights', location: 'Birmingham' }).status, 'match');
    assert.strictEqual(C.verify({ selected: sel('IN'), query: 'Bullring Heights' }, { name: 'Bullring Heights', location: 'Birmingham' }).status, 'other_country');
  });
  await t('the name must match what was typed: the right country with another project is "wrong_name"', () => {
    const v = C.verify({ selected: sel('GB'), query: 'Hubtown Celeste' }, P.GB); assert.strictEqual(v.status, 'wrong_name'); assert(!v.accept);
  });
  await t('a typed city must match the found city: Leeds asked, London found is "wrong_location"; a typed locality inside the found city is fine', () => {
    assert.strictEqual(C.verify({ selected: sel('GB'), query: 'Canary Wharf Riverside', location: 'Leeds' }, P.GB).status, 'wrong_location');
    assert.strictEqual(C.verify({ selected: sel('GB'), query: 'Canary Wharf Riverside', location: 'London' }, P.GB).status, 'match');
    assert.strictEqual(C.verify({ selected: sel('IN'), query: 'Hubtown Celeste', location: 'Worli' }, P.IN).status, 'match');
    assert.strictEqual(C.verify({ selected: sel('IN'), query: 'Hubtown Celeste', location: 'Mumbai' }, P.IN).status, 'match');
  });
  await t('a typed registration number that the project carries is a name match', () => {
    assert.strictEqual(C.nameScore('RERA P51900008925', P.IN), 1); assert.strictEqual(C.verify({ selected: sel('IN'), query: 'P51900008925' }, P.IN).status, 'match');
  });
  await t('the location typed with the country: Mumbai with the United Kingdom picked is a conflict, for every country pair', () => {
    assert.deepStrictEqual(C.locationConflict({ selected: sel('GB'), location: 'Mumbai' }).countries, ['IN']);
    assert.strictEqual(C.locationConflict({ selected: sel('IN'), location: 'Mumbai' }), null);
    assert.strictEqual(C.locationConflict({ selected: sel('GB'), location: 'Birmingham' }), null);
    assert.strictEqual(C.locationConflict({ selected: sel('GB'), location: 'Somewhereville' }), null, 'an unknown place is not a conflict');
    assert.strictEqual(C.locationConflict({ selected: sel('AE'), location: 'London, UK' }).countries.includes('GB'), true);
    for (const [iso, p] of Object.entries(P)) for (const other of Object.keys(P)) if (other !== iso) { const ambiguous = C.placesIn(p.location).countries.has(other); assert.strictEqual(Boolean(C.locationConflict({ selected: sel(other), location: p.location })), !ambiguous, `${p.location} with ${other}`); }
    assert.strictEqual(C.locationConflict({ selected: sel('CA'), location: 'London' }), null, 'London is also in Ontario');
  });

  console.log('the suggestion cards');
  await t('the project found in another country becomes a high-confidence card with its source; never the selected country', () => {
    const r = C.suggestions({ selected: sel('GB'), query: 'Hubtown Celeste', found: { ...P.IN, url: 'https://maharera.maharashtra.gov.in/x' }, elsewhere: [{ name: 'Celeste Court', developer: 'Other', city: 'Dublin', country: 'IE' }, { name: 'Celeste Tower', city: 'London', country: 'GB' }] });
    assert.strictEqual(r[0].name, 'Hubtown Celeste'); assert.strictEqual(r[0].country, 'IN'); assert.strictEqual(r[0].countryName, 'India'); assert.strictEqual(r[0].confidence, 'high'); assert.strictEqual(r[0].source.label, 'maharera.maharashtra.gov.in');
    assert(!r.some(c => c.country === 'GB'), 'a card in the selected country is not a suggestion'); assert(r.every(c => ['id', 'kind', 'name', 'developer', 'city', 'state', 'country', 'countryName', 'registrationId', 'projects', 'source', 'confidence', 'reason'].every(k => k in c)));
  });
  await t('cards are de-duplicated, capped at five, ordered by confidence, and have stable ids', () => {
    const el = Array.from({ length: 9 }, (_, i) => ({ name: 'Celeste ' + i, city: 'Dubai', country: 'AE' })).concat([{ name: 'Hubtown Celeste', developer: 'Hubtown', city: 'Mumbai', country: 'IN', source: 'https://a.example/1' }, { name: 'Hubtown Celeste', developer: 'Hubtown', city: 'Mumbai', country: 'IN', source: 'https://a.example/1' }]);
    const a = C.suggestions({ selected: sel('GB'), query: 'Hubtown Celeste', elsewhere: el }), b = C.suggestions({ selected: sel('GB'), query: 'Hubtown Celeste', elsewhere: el });
    assert.strictEqual(a.length, 5); assert.strictEqual(a.filter(c => c.name === 'Hubtown Celeste').length, 1); assert.strictEqual(a[0].name, 'Hubtown Celeste'); assert.deepStrictEqual(a.map(c => c.id), b.map(c => c.id));
  });
  await t('the same project seen by the research and by ShelterKart\'s records is one card, with the details of both', () => {
    const r = C.suggestions({ selected: sel('GB'), query: 'Hubtown Celeste', found: { ...P.IN, url: 'https://maharera.maharashtra.gov.in/x' }, indexHits: [{ name: 'Hubtown Celeste', developer: 'Hubtown Limited', city: 'Mumbai', country: 'in', url: '' }] });
    assert.strictEqual(r.length, 1); assert.strictEqual(r[0].registrationId, 'P51900008925'); assert.strictEqual(r[0].city, 'Worli, Mumbai'); assert.strictEqual(r[0].source.label, 'maharera.maharashtra.gov.in'); assert.strictEqual(r[0].confidence, 'high');
  });
  await t('card text from the engine is cleaned: no markup, bounded, and an unusable source is dropped', () => {
    const r = C.suggestions({ selected: sel('GB'), query: 'x project', elsewhere: [{ name: '<script>alert(1)</script>Evil ' + 'A'.repeat(300), city: 'Dubai', country: 'AE', source: 'javascript:alert(1)' }] });
    assert(!/[<>]/.test(JSON.stringify(r)) && r[0].name.length <= 120 && r[0].source.url === '');
  });
  await t('cards from the project index (market code uk for GB) are included and labelled as ShelterKart records', () => {
    const r = C.suggestions({ selected: sel('IN'), query: 'Canary Wharf Riverside', indexHits: [{ name: 'Canary Wharf Riverside', developer: 'Riverside Homes', city: 'London', country: 'uk', url: '' }] });
    assert.strictEqual(r[0].country, 'GB'); assert.strictEqual(r[0].source.label, 'ShelterKart records'); assert.strictEqual(r[0].confidence, 'high');
  });
  await t('nothing found anywhere gives no cards', () => assert.deepStrictEqual(C.suggestions({ selected: sel('GB'), query: 'Nothing Here' }), []));
  await t('SEARCH_COUNTRY_STRICT is off unless it says on', () => { assert.strictEqual(C.enabled({}), false); assert.strictEqual(C.enabled({ SEARCH_COUNTRY_STRICT: 'on' }), true); assert.strictEqual(C.enabled({ SEARCH_COUNTRY_STRICT: 'yes' }), false); });
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
