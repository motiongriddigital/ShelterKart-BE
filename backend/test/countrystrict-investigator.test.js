'use strict';
/** The selected country inside the investigator (SEARCH_COUNTRY_STRICT=on), with the panel simulated: what the prompt says, how the answer is checked, and that the switch off changes nothing. No network. */
const assert = require('assert');
const crypto = require('crypto');
const INV = require('../engine/investigator');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); } }

const CAT = {
  GB: { name: 'Canary Wharf Riverside', developer: 'Riverside Homes Ltd', location: 'Canary Wharf, London', country: 'GB', url: 'https://www.gov.uk/x' },
  IN: { name: 'Hubtown Celeste', developer: 'Hubtown Limited', location: 'Worli, Mumbai', country: 'IN', url: 'https://maharera.maharashtra.gov.in/x', ids: ['P51900008925'] },
  US: { name: 'Hudson Yards Residences', developer: 'Related', location: 'Hudson Yards, New York', country: 'US', url: 'https://example.nyc.gov/h' },
  AE: { name: 'Palm Jumeirah Residences', developer: 'Nakheel', location: 'Palm Jumeirah, Dubai', country: 'AE', url: 'https://dubailand.gov.ae/p' },
};
const reply = (p, extra = {}) => JSON.stringify({ project: { name: p.name, location: p.location, country: p.country, promoter_legal_name: p.developer, registration_ids: p.ids || [] },
  facts: [{ area: 'record', field: 'registration', value: 'registered', claim: 'The project is registered.', sources: [p.url] }], ...extra });
/** an engine that answers with the project named in the "Property:" line, wherever the catalogue has it, whatever country was asked for (a non-compliant engine) */
function engines(mode = 'noncompliant') {
  const calls = [];
  return { calls, async runEach(role, op, args) {
    calls.push(args.prompt || ''); if (role !== 'research') return { results: [], failed: [] };
    const prop = (/Property: ([^\n]+)/.exec(args.prompt) || [])[1] || '', asked = (/Country: [^(]+\((\w\w)\)/.exec(args.prompt) || [])[1];
    const hit = Object.values(CAT).find(p => prop.toLowerCase().includes(p.name.toLowerCase().split(' ')[0]));
    if (!hit) return { results: [{ engine: 'x', text: JSON.stringify({ facts: [] }), retrieved: [] }], failed: [] };
    if (mode === 'compliant' && asked && hit.country !== asked) return { results: [{ engine: 'x', text: JSON.stringify({ project: { name: '', country: '' }, facts: [], matches_elsewhere: [{ name: hit.name, developer: hit.developer, city: hit.location, country: hit.country, source: hit.url }] }), retrieved: [] }], failed: [] };
    return { results: [{ engine: 'x', text: reply(hit), retrieved: [{ url: hit.url }] }], failed: [] };
  } };
}
const make = (query, country, env = {}, mode, extra = {}) => { const e = engines(mode); return { e, inv: INV.createInvestigation({ query, location: extra.location || '', country, ...extra }, { engines: e, env }) }; };
const ON = { SEARCH_COUNTRY_STRICT: 'on' };

(async () => {
  console.log('the prompt');
  await t('with the switch on the prompt names the country, forbids researching another, and asks for matches elsewhere', async () => {
    const { e, inv } = make('Hubtown Celeste', 'GB', ON); await inv.sweep();
    const p = e.calls[0]; assert(/Country: United Kingdom \(GB\)\. Research ONLY a project located in United Kingdom/.test(p)); assert(/"matches_elsewhere"/.test(p));
  });
  await t('"UK" is read as GB, and the prompt says so', async () => { const { e, inv } = make('Canary Wharf Riverside', 'UK', ON); await inv.sweep(); assert(/Country: United Kingdom \(GB\)/.test(e.calls[0])); });
  await t('with the switch off the prompt is exactly the old one: no country line, no matches_elsewhere, no check on the dossier', async () => {
    const off = make('Hubtown Celeste', 'GB', {}); const d = await off.inv.sweep();
    assert(!/Country: /.test(off.e.calls[0]) && !/matches_elsewhere/.test(off.e.calls[0])); assert(!('countryCheck' in d));
    const hash = s => crypto.createHash('sha256').update(s).digest('hex'), again = make('Hubtown Celeste', 'GB', { SEARCH_COUNTRY_STRICT: 'off' }); await again.inv.sweep(); assert.strictEqual(hash(off.e.calls[0]), hash(again.e.calls[0]));
  });
  console.log('the answer is checked in code, for every country');
  await t('a UK search that gets the Indian project back from a non-compliant engine is "other_country", with the Indian project as the suggestion source', async () => {
    const { inv } = make('Hubtown Celeste', 'GB', ON); const d = await inv.sweep();
    assert.strictEqual(d.countryCheck.status, 'other_country'); assert.strictEqual(d.countryCheck.accept, false); assert.deepStrictEqual(d.countryCheck.found, ['IN']); assert.strictEqual(d.selectedCountry, 'GB');
  });
  await t('each of UK, India, US, UAE: the project in that country is accepted; the projects of the other three countries are not', async () => {
    const q = { GB: 'Canary Wharf Riverside', IN: 'Hubtown Celeste', US: 'Hudson Yards Residences', AE: 'Palm Jumeirah Residences' };
    for (const sel of Object.keys(q)) for (const [owner, query] of Object.entries(q)) {
      const { inv } = make(query, sel, ON); const d = await inv.sweep();
      assert.strictEqual(d.countryCheck.accept, owner === sel, `${query} searched in ${sel}: ${d.countryCheck.status}`);
    }
  });
  await t('a compliant engine that finds the project only elsewhere lists it under matches_elsewhere; the dossier carries it for the cards', async () => {
    const { inv } = make('Palm Jumeirah Residences', 'US', ON, 'compliant'); const d = await inv.sweep();
    assert.strictEqual(d.countryCheck.accept, false); assert.strictEqual(d.elsewhere.length, 1); assert.strictEqual(d.elsewhere[0].country, 'AE'); assert.strictEqual(d.elsewhere[0].name, 'Palm Jumeirah Residences');
  });
  await t('an Indian search for an Indian project still works exactly as before: accepted, with its facts', async () => {
    const { inv } = make('Hubtown Celeste', 'IN', ON); const d = await inv.sweep(); assert(d.countryCheck.accept); assert(d.counts.facts >= 1);
  });
  await t('a typed city that is not the found city: wrong_location; a typed registration number is a name match', async () => {
    const wrong = make('Canary Wharf Riverside', 'GB', ON, 'noncompliant', { location: 'Leeds' }); assert.strictEqual((await wrong.inv.sweep()).countryCheck.status, 'wrong_location');
    const reg = make('P51900008925 Hubtown', 'IN', ON); assert((await reg.inv.sweep()).countryCheck.accept);
  });
  await t('a confirmed developer is named in the prompt', async () => {
    const e = engines(); const inv = INV.createInvestigation({ query: 'DGS Developers', country: 'IN', entity: { legalName: 'DGS Developers LLP', city: 'Bengaluru', state: 'Karnataka', registrationId: 'PRM/KA/1' } }, { engines: e, env: {} }); await inv.sweep();
    assert(/Developer \(confirmed by the buyer\): DGS Developers LLP, Bengaluru, Karnataka \(registration PRM\/KA\/1\)/.test(e.calls[0]));
  });
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
