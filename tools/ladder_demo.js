#!/usr/bin/env node
'use strict';
/**
 * What the source ladder does with a Mumbai query, rung by rung, with MOCKED engine answers (no AI key, no network). The answers are written
 * to stand for what an engine could plausibly return in three situations; they are not recorded from live runs, and how often each situation
 * happens in real searches is NOT known (it needs live runs). Usage: node tools/ladder_demo.js [--brokers]   (--brokers lifts the legal hold)
 */
const INV = require('../backend/engine/investigator');
const brokers = process.argv.includes('--brokers');
const env = { SOURCE_LADDER: 'on', ...(brokers ? { SOURCE_LADDER_BROKERS: 'on' } : {}) };
const rungOf = p => ({ first: 'official', second: 'broker', third: 'open' })[((String(p).match(/SOURCE RULE for this pass \((first|second|third) rung/) || [])[1])] || 'none';
const reply = (name, ids, facts) => JSON.stringify({ project: { name, promoter_legal_name: 'Example Developers Private Limited', registration_ids: ids }, facts, questions: [{ question: 'Which company signs my agreement?', to: 'legal team', when: 'before booking' }] });
const F = (field, value, url) => ({ area: 'record', field, value, claim: `${field}: ${value}.`, sources: [url] });

const SCENARIOS = [
  { title: 'A. A project of a LISTED developer (Lodha Park, Worli): the group files with the stock exchange', query: 'Lodha Park Worli', script: {
    official: [F('promoter group', 'Listed on BSE and NSE', 'https://www.bseindia.com/corporates/ann.html?scrip=543287'), F('registration number', 'P51900001234', 'https://maharerait.maharashtra.gov.in/x')],
    broker: [F('price', 'Rs 5.9 crore for 3 BHK', 'https://www.magicbricks.com/lodha-park-worli')], open: [F('launch', 'Launched 2018', 'https://news.example.com/lodha-park')] } },
  { title: 'B. An UNLISTED developer whose RERA page the engine could read (a .gov.in page came back)', query: 'Hubtown Celeste Worli', script: {
    official: [F('registration date', '19 Aug 2017', 'https://maharera.maharashtra.gov.in/project/P51900008925')],
    broker: [F('price', 'Rs 4.1 crore for 2 BHK', 'https://www.magicbricks.com/hubtown-celeste')], open: [F('possession', 'Dec 2027', 'https://blog.example.com/celeste')] } },
  { title: 'C. A SMALL developer in Mumbai: the portal blocked the engine, no official page came back (the likely common case)', query: 'Sai Krupa Heights Kandivali', script: {
    official: [], broker: [F('price', 'Rs 1.2 crore for 2 BHK', 'https://www.magicbricks.com/sai-krupa-heights')],
    open: [F('possession', 'Marketed as Dec 2026', 'https://forum.example.com/sai-krupa-heights'), F('complaint', 'Delay complaint on a forum', 'https://youtube.example.com/watch?v=1')] } },
];

(async () => {
  console.log(`Broker rung: ${brokers ? 'ON (SOURCE_LADDER_BROKERS=on)' : 'ON HOLD (the default, pending a lawyer\'s read of the listing sites\' terms)'}. Engine answers are mocked.\n`);
  for (const sc of SCENARIOS) {
    const urls = {}; for (const [rung, facts] of Object.entries(sc.script)) urls[rung] = facts.flatMap(f => f.sources);
    const engines = { async runEach(role, op, args) {
      if (role !== 'research') return { results: [], failed: [] };
      const rung = rungOf(args.prompt), facts = sc.script[rung] || [];
      return { results: [{ engine: 'mock', text: facts.length ? reply(sc.query, ['P51900008925'], facts) : JSON.stringify({ facts: [] }), retrieved: (urls[rung] || []).map(url => ({ url })) }], failed: [] };
    } };
    const inv = INV.createInvestigation({ query: sc.query, location: 'Mumbai', country: 'IN' }, { engines, env });
    const d = await inv.sweep();
    console.log(sc.title); console.log('  query: ' + sc.query);
    for (const r of d.ladder.free.rungs) console.log('  ' + r.rung.padEnd(9) + r.status.padEnd(11) + (r.count != null ? `${r.count} finding(s)` : ''));
    const facts = d.sections.flatMap(s => s.facts);
    console.log('  data the report rests on: ' + (facts.length ? facts.map(f => `${f.claim.replace(/\.$/, '')} [${f.status}]`).join('; ') : 'none'));
    console.log('  analysis headline: ' + d.analysis.headline + '\n');
  }
})();
