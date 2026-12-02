'use strict';
/**
 * The source ladder inside the investigator (SOURCE_LADDER=on), with the panel simulated. Proves: the order of rungs reaches the
 * engine calls; free-tier calls are only stage "sweep" and premium calls never are; the analysis runs before the PDF (basic for free,
 * deep for premium); a cited address nobody retrieved is worth nothing; and with the switch off nothing changes. No network.
 */
const assert = require('assert');
const INV = require('../engine/investigator');
const H = require('../engine/dossierHtml');
const { freeView } = require('../engine/pdfDocs');
const ENG = require('../engines');

let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); } }

const OFF = 'https://maharera.maharashtra.gov.in/project/P51900008925';
const BRK = 'https://www.magicbricks.com/hubtown-celeste-worli-mumbai-pdpid-4d4235';
const WEB = 'https://example-blog.com/celeste';
const rungOf = p => ((p.match(/SOURCE RULE for this pass \((first|second|third) rung/) || [])[1]) || 'none';
const NAMES = { first: 'official', second: 'broker', third: 'open', none: 'none' };

const reply = (url, claim = 'Registered on 19 Aug 2017.') => JSON.stringify({ project: { name: 'Hubtown Celeste', promoter_legal_name: 'Nayan Real Estate Private Limited', registration_ids: ['P51900008925'] },
  facts: [{ area: 'record', field: 'registration date', value: '19 Aug 2017', claim, sources: [url] }], questions: [{ question: 'Which company signs my agreement?', to: 'legal team', when: 'before booking' }] });

/** script: rung name -> { url, retrieve (default true), throws } */
function engines(script, { analysis = true } = {}) {
  const calls = [];
  return {
    calls,
    async runEach(role, op, args) {
      calls.push({ role, op, stage: args.stage, rung: NAMES[rungOf(args.prompt || '')], prompt: args.prompt });
      if (role === 'research') {
        const rung = NAMES[rungOf(args.prompt)], s = script[rung];
        if (!s) return { results: [], failed: [{ engine: 'x', error: 'nothing scripted' }] };
        if (s.throws) throw new Error(s.throws);
        return { results: [{ engine: 'claude', text: s.url ? reply(s.url) : JSON.stringify({ facts: [] }), retrieved: s.retrieve === false ? [] : (s.url ? [{ url: s.url }] : []) }], failed: [] };
      }
      if (args.stage === 'analysis') return analysis ? { results: [{ engine: 'openai', text: JSON.stringify({ notes: [{ point: 'The registration date rests on the regulator record.', why: 'Official.', sources: [OFF, 'https://made-up.example/z'] }, { point: 'Uncited claim.', sources: [] }], missing_official: ['The occupancy certificate'] }), retrieved: [] }], failed: [] } : (() => { throw new Error('every engine on the panel failed'); })();
      return { results: [], failed: [] };
    }
  };
}
const make = (script, env = { SOURCE_LADDER: 'on', SOURCE_LADDER_BROKERS: 'on' }, extra = {}) => { const e = engines(script, extra); return { e, inv: INV.createInvestigation({ query: 'Hubtown Celeste', location: 'Worli, Mumbai', country: extra.country === undefined ? 'IN' : extra.country, budget: { searches: 6, fetches: 2 } }, { engines: e, env, ...(extra.registry ? { registry: extra.registry } : {}) }) }; };
const researchRungs = e => e.calls.filter(c => c.role === 'research').map(c => c.rung);

(async () => {
  console.log('the free tier (the preview sweep)');
  await t('official found: only the official rung is searched, on stage "sweep", and the dossier carries a basic analysis', async () => {
    const { e, inv } = make({ official: { url: OFF }, broker: { url: BRK }, open: { url: WEB } });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official']); assert.ok(e.calls.every(c => c.stage === 'sweep'));
    assert.strictEqual(d.ladder.free.found, 'official'); assert.deepStrictEqual(d.ladder.free.rungs.map(r => r.status), ['found', 'not_needed', 'not_needed']);
    assert.strictEqual(d.analysis.depth, 'basic'); assert.strictEqual(d.analysis.tier, 'free'); assert.ok(!('conflicts' in d.analysis));
    assert.strictEqual(d.sections.flatMap(s => s.facts)[0].status, 'verified');
  });
  await t('official empty: the broker rung is searched next, with only the vetted hosts of the country in its prompt, and the open web is not', async () => {
    const { e, inv } = make({ official: { url: null }, broker: { url: BRK }, open: { url: WEB } });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official', 'broker']); assert.strictEqual(d.ladder.free.found, 'broker');
    const bp = e.calls.find(c => c.rung === 'broker').prompt; assert.match(bp, /magicbricks\.com, housing\.com/); assert.ok(!/propertyfinder/.test(bp));
    assert.match(d.analysis.headline, /trusted listing sites were searched; the open web was not/);
  });
  await t('both empty: the open web is searched, and the finding is marked reported, not verified', async () => {
    const { e, inv } = make({ official: { url: null }, broker: { url: null }, open: { url: WEB } });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official', 'broker', 'open']); assert.strictEqual(d.ladder.free.found, 'open');
    assert.strictEqual(d.sections.flatMap(s => s.facts)[0].status, 'reported'); assert.strictEqual(d.analysis.findingsByTier.web, 1);
  });
  await t('with the broker hold (the default) an empty official rung goes straight to the open web, and the trace says the broker rung was skipped', async () => {
    const { e, inv } = make({ official: { url: null }, broker: { url: BRK }, open: { url: WEB } }, { SOURCE_LADDER: 'on' });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official', 'open']); assert.strictEqual(d.ladder.free.found, 'open');
    assert.deepStrictEqual(d.ladder.free.rungs.map(r => r.status), ['empty', 'skipped', 'found']);
    assert.match(d.analysis.headline, /trusted listing step was not used for this search/); assert.ok(!/listing sites returned nothing usable/.test(d.analysis.headline));
    const withFound = make({ official: { url: OFF }, broker: { url: BRK }, open: { url: WEB } }, { SOURCE_LADDER: 'on' }); await withFound.inv.sweep();
    assert.deepStrictEqual(researchRungs(withFound.e), ['official']);
  });
  await t('an official page the engine cites but never retrieved is worth nothing: the ladder goes down a rung', async () => {
    const { e, inv } = make({ official: { url: OFF, retrieve: false }, broker: { url: BRK }, open: { url: WEB } });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official', 'broker']); assert.strictEqual(d.ladder.free.found, 'broker');
    assert.ok(!d.sections.flatMap(s => s.facts).some(f => f.sources.some(s => s.url === OFF)), 'the unretrieved official citation was dropped');
  });
  await t('an official rung that fails counts as empty and is recorded; the broker rung still runs', async () => {
    const { e, inv } = make({ official: { throws: 'engine timeout' }, broker: { url: BRK } });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official', 'broker']); assert.strictEqual(d.ladder.free.rungs[0].status, 'failed');
    assert.ok(inv.state.ladder.free.trace[0].error.includes('engine timeout'));
  });
  await t('a country with no vetted broker skips that rung: official, then the open web', async () => {
    const { e, inv } = make({ official: { url: null }, broker: { url: BRK }, open: { url: WEB } }, undefined, { country: 'GB' });
    const d = await inv.sweep();
    assert.deepStrictEqual(researchRungs(e), ['official', 'open']); assert.strictEqual(d.ladder.free.rungs[1].status, 'skipped');
  });
  await t('every rung failing fails the sweep like an outage, so the existing "engines unavailable" path still applies', async () => {
    const { inv } = make({ official: { throws: 'a' }, broker: { throws: 'b' }, open: { throws: 'c' } });
    await assert.rejects(() => inv.sweep(), /c/);
  });
  await t('the registry connectors count as the official rung when the promoter is known', async () => {
    const reg = async ({ name }) => ({ facts: [{ area: 'identity', claim: `${name} is registered`, kind: 'fact', sources: ['https://find-and-update.company-information.service.gov.uk/company/1'], foundBy: ['registry:gb'], round: 0 }], pages: [] });
    const { e, inv } = make({ official: { url: null }, broker: { url: BRK } }, undefined, { registry: reg });
    inv.state.project.promoter_legal_name = 'Nayan Real Estate Private Limited';
    const d = await inv.sweep();
    assert.strictEqual(d.ladder.free.found, 'official'); assert.deepStrictEqual(researchRungs(e), ['official']);
  });

  await t('a registry lead (a court-case name match) is kept as a finding but does not make the official rung count as found', async () => {
    const reg = async ({ name }) => ({ facts: [{ area: 'legal', claim: `A judgment names ${name} as a party`, kind: 'fact', sources: ['https://registry.opendata.aws/indian-high-court-judgments/'], foundBy: ['registry:in'], round: 0, lead: true }], pages: [] });
    const { e, inv } = make({ official: { url: null }, broker: { url: BRK } }, undefined, { registry: reg });
    inv.state.project.promoter_legal_name = 'Nayan Real Estate Private Limited';
    const d = await inv.sweep();
    assert.notStrictEqual(d.ladder.free.found, 'official'); assert(researchRungs(e).length > 1);
    assert(inv.state.raw.some(f => f.lead && /names Nayan/.test(f.claim)));
  });

  console.log('the premium tier (the paid completion)');
  await t('the paid completion runs the ladder deep on stage "deep", then the analysis stage, and never uses stage "sweep"', async () => {
    const { e, inv } = make({ official: { url: OFF } });
    await inv.sweep(); const before = e.calls.length;
    const d = await inv.complete();
    const paid = e.calls.slice(before);
    assert.ok(paid.length && paid.every(c => c.stage !== 'sweep'), JSON.stringify(paid.map(c => c.stage)));
    assert.deepStrictEqual(paid.filter(c => c.role === 'research' && c.rung !== 'none').map(c => [c.rung, c.stage]), [['official', 'deep']]);
    assert.ok(paid.some(c => c.stage === 'analysis' && c.role === 'verify'));
    assert.strictEqual(d.ladder.premium.found, 'official'); assert.strictEqual(d.analysis.depth, 'deep'); assert.strictEqual(d.analysis.tier, 'premium');
  });
  await t('the deep analysis keeps only research notes that cite a page in the report; the others are dropped', async () => {
    const { inv } = make({ official: { url: OFF } });
    await inv.sweep(); const d = await inv.complete();
    assert.strictEqual(d.analysis.research.notes.length, 1); assert.deepStrictEqual(d.analysis.research.notes[0].sources, [OFF]); assert.deepStrictEqual(d.analysis.research.missing_official, ['The occupancy certificate']);
  });
  await t('if the analysis engines are down the report is still complete, with the deterministic deep analysis and the failure recorded', async () => {
    const { inv } = make({ official: { url: OFF } }, undefined, { analysis: false });
    await inv.sweep(); const d = await inv.complete();
    assert.strictEqual(d.phase, 'complete'); assert.strictEqual(d.analysis.depth, 'deep'); assert.strictEqual(d.analysis.research, null);
    assert.ok(inv.state.failed.some(f => f.engine === 'analysis'));
  });
  await t('a spending stop skips the deep ladder and the analysis pass', async () => {
    const e = engines({ official: { url: OFF } });
    const inv = INV.createInvestigation({ query: 'Hubtown Celeste', country: 'IN' }, { engines: e, env: { SOURCE_LADDER: 'on', SOURCE_LADDER_BROKERS: 'on' }, shouldStop: () => true });
    await inv.complete();
    assert.ok(!e.calls.some(c => c.stage === 'analysis' || c.stage === 'deep'));
  });
  await t('a saved investigation resumes without paying for the deep ladder twice', async () => {
    const a = make({ official: { url: OFF } }); await a.inv.sweep(); await a.inv.complete();
    const saved = JSON.parse(JSON.stringify(a.inv.exportState()));
    const e2 = engines({ official: { url: OFF } });
    const inv2 = INV.createInvestigation({ query: 'Hubtown Celeste', country: 'IN' }, { engines: e2, env: { SOURCE_LADDER: 'on', SOURCE_LADDER_BROKERS: 'on' }, resume: { state: saved.state, dossier: saved.dossier, swept: true } });
    await inv2.complete();
    assert.ok(!e2.calls.some(c => c.stage === 'deep'), 'the premium ladder was not run again');
  });
  await t('the router: a free-tier engine may serve the sweep stage but never the deep or analysis stages', () => {
    const env = { AI_ENGINES: 'gemini', GEMINI_API_KEY: 'k', AI_FREE_ENGINES: 'gemini', AI_REQUIRE_BENCHMARK: 'false' };
    assert.strictEqual(ENG.plan('research', env, 'search', { stage: 'sweep' }).candidates.length, 1);
    for (const stage of ['deep', 'analysis']) assert.strictEqual(ENG.plan(stage === 'analysis' ? 'verify' : 'research', env, stage === 'analysis' ? 'complete' : 'search', { stage }).candidates.length, 0, stage);
  });

  console.log('the PDF');
  await t('the full report carries the final analysis section and the contents list names it; the free PDF carries only the basic headline', async () => {
    const { inv } = make({ official: { url: OFF } });
    const free = await inv.sweep(); const full = await inv.complete();
    const html = H.renderDossier(full);
    assert.match(html, /id="sec-analysis"/); assert.match(html, /Final analysis/); assert.match(html, /Deep research notes/); assert.match(html, /The occupancy certificate/);
    const fv = freeView(full); assert.deepStrictEqual(Object.keys(fv.analysis), ['headline']);
    const prev = H.renderPreviewPdf(freeView(free)); assert.match(prev, /How the sources stack up/); assert.ok(!/Deep research notes/.test(prev));
  });

  console.log('the switch off');
  await t('off (unset, "off" or anything else): no ladder text in any prompt, no ladder or analysis in the dossier, identical dossiers and identical calls', async () => {
    const scripted = () => { const calls = []; return { calls, async runEach(role, op, args) { calls.push({ role, stage: args.stage, prompt: args.prompt }); if (role === 'research' && !/Lead:/.test(args.prompt)) return { results: [{ engine: 'claude', text: reply(OFF), retrieved: [{ url: OFF }] }], failed: [] }; return { results: [], failed: [] }; } }; };
    const run = async env => { const e = scripted(), inv = INV.createInvestigation({ query: 'Hubtown Celeste', location: 'Worli', country: 'IN' }, { engines: e, env, now: () => 1e12 }); await inv.sweep(); const d = await inv.complete(); return { e, d }; };
    const unset = await run({}), off = await run({ SOURCE_LADDER: 'off' }), junk = await run({ SOURCE_LADDER: 'maybe' });
    assert.strictEqual(JSON.stringify(unset.d), JSON.stringify(off.d)); assert.strictEqual(JSON.stringify(unset.d), JSON.stringify(junk.d));
    assert.deepStrictEqual(unset.e.calls, off.e.calls);
    assert.ok(!('ladder' in unset.d) && !('analysis' in unset.d)); assert.ok(unset.e.calls.every(c => !/SOURCE RULE/.test(c.prompt || '') && c.stage !== 'analysis'));
    const html = H.renderDossier(unset.d); assert.ok(!/sec-analysis|How the sources stack up/.test(html));
    assert.ok(!('analysis' in freeView(unset.d)));
  });
  await t('off: the prompts are the ones the investigator always sent (the full sweep, then the deep prompt only through the old path)', async () => {
    const e = engines({}), inv = INV.createInvestigation({ query: 'Hubtown Celeste', country: 'IN' }, { engines: e, env: {} });
    await inv.sweep();
    assert.strictEqual(e.calls[0].prompt, INV.sweepPrompt({ query: 'Hubtown Celeste', location: '', market: '', languages: [], country: 'IN' }));
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
