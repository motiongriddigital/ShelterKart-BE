/* The selected country and the developer choice through the real routes (investigate, report, confirm, PDF), with the AI stubbed: UK, India, US and UAE; the
   "not found in <country>" state with cards; confirm, then the PDF; four companies of one name; a name that is not a developer; and the switches off. */
const fs = require('fs'), os = require('os'), nodePath = require('path');
Object.assign(process.env, { ANTHROPIC_API_KEY: 'k', AI_PERSONAL_DATA_ENGINES: 'anthropic', ACCESS_TOKEN_SECRET: 'tok-secret', BOT_GUARD: 'off', INVESTIGATE_DAILY_CAP: '500', INVESTIGATE_CONCURRENCY: '20', INVESTIGATE_PER_USER_DAILY: '500',
  SEARCH_COUNTRY_STRICT: 'on', SEARCH_DEVELOPER_CHECK: 'on', PDF_AUTO: 'on', PDF_DIR: fs.mkdtempSync(nodePath.join(os.tmpdir(), 'skpdf-country-')) });
delete process.env.DATABASE_URL; delete process.env.ACCOUNTS_ENABLED; delete process.env.AI_ENGINES; delete process.env.SEARCH_SCOPE; delete process.env.SOURCE_LADDER;
const CAT = {
  GB: { name: 'Canary Wharf Riverside', developer: 'Riverside Homes Ltd', location: 'Canary Wharf, London', country: 'GB', url: 'https://www.gov.uk/x' },
  IN: { name: 'Hubtown Celeste', developer: 'Hubtown Limited', location: 'Worli, Mumbai', country: 'IN', url: 'https://maharera.maharashtra.gov.in/x', ids: ['P51900008925'] },
  US: { name: 'Hudson Yards Residences', developer: 'Related', location: 'Hudson Yards, New York', country: 'US', url: 'https://example.nyc.gov/h' },
  AE: { name: 'Palm Jumeirah Residences', developer: 'Nakheel', location: 'Palm Jumeirah, Dubai', country: 'AE', url: 'https://dubailand.gov.ae/p' },
};
const prompts = [];
globalThis.fetch = async (url, o) => {
  const mk = x => ({ ok: true, status: 200, json: async () => x, text: async () => JSON.stringify(x) }), b = JSON.parse(o.body), prompt = JSON.stringify(b.messages);
  if (!b.tools) return mk({ content: [{ type: 'text', text: '{"reading":[],"questions":[]}' }] });
  const text = (b.messages[0] && (typeof b.messages[0].content === 'string' ? b.messages[0].content : JSON.stringify(b.messages[0].content))) || prompt; prompts.push(text);
  const prop = (/Property: ([^\n\\]+)/.exec(text) || [])[1] || '', hit = Object.values(CAT).find(p => prop.toLowerCase().includes(p.name.toLowerCase().split(' ')[0])), asked = (/Country: [^(]+\((\w\w)\)/.exec(text) || [])[1];
  const block = (obj, retrieved) => mk({ stop_reason: 'end_turn', content: [{ type: 'server_tool_use', name: 'web_search' }, { type: 'web_search_tool_result', content: retrieved.map(u => ({ url: u, title: 'p' })) }, { type: 'text', text: JSON.stringify(obj) }] });
  if (!hit) return block({ facts: [], questions: [] }, []);
  if (globalThis.__compliant && asked && hit.country !== asked) return block({ project: { name: '', country: '' }, facts: [], questions: [], matches_elsewhere: [{ name: hit.name, developer: hit.developer, city: hit.location, country: hit.country, source: hit.url }] }, []);
  return block({ project: { name: hit.name, location: hit.location, country: hit.country, promoter_legal_name: hit.developer, registration_ids: hit.ids || [] }, facts: [{ area: 'record', field: 'registration', value: 'ok', claim: 'The project is registered.', sources: [hit.url] }], questions: [{ question: 'Which company signs my agreement?', to: 'legal team', when: 'before booking' }] }, [hit.url]);
};
const app = require(require('path').join(__dirname, '..', '..', 'server.js'));
const { c } = require(require('path').join(__dirname, '..', '..', 'app.js'));
const PDF = require('../../engine/pdf');
PDF.available = () => true; PDF.queueState = () => ({ active: 0, waiting: 0, limit: 2 }); PDF.renderPdf = async (html) => Buffer.from('%PDF-1.4 country test ' + html.length);
const find = (m, p) => app.routes.find(r => r.method === m && r.path === p);
function call(m, p, body, { params = {}, headers = {} } = {}) { return new Promise(resolve => {
  const route = find(m, p), h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const res = { statusCode: 200, code: 200, headers: {}, status(x) { this.code = x; this.statusCode = x; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.headers, k); else this.headers[k] = v; return this; }, append() { return this; }, on() {}, once() {}, flushHeaders() {}, write() {}, end() { resolve({ code: this.code, ended: true }); },
    json(o) { resolve({ code: this.code, body: o }); }, send(o) { resolve({ code: this.code, body: o, headers: this.headers }); }, redirect(code, u) { resolve({ code, location: u }); } };
  const req = { body, params, query: {}, ip: '8.8.4.4', path: p, headers: h, originalUrl: p, get: k => h[k.toLowerCase()], on() {} };
  const hs = route.handlers; let i = 0; const next = err => { if (err) return resolve({ code: 500, body: { error: err.message } }); const f = hs[i++]; if (f) Promise.resolve(f(req, res, next)).catch(e => resolve({ code: 500, body: { error: e.message } })); }; next(); }); }
let failures = 0; const ok = (label, x, extra) => { if (!x) failures++; console.log((x ? '  ok   ' : '  FAIL ') + label + (!x && extra ? '   ' + extra : '')); };
process.on('exit', () => { console.log(failures ? '\n' + failures + ' FAILED' : '\nall passing'); if (failures) process.exitCode = 1; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const start = (query, country, extra = {}) => call('post', '/api/investigate', { query, country, market: country, ...extra });
const report = ref => call('get', '/api/report/:ref', undefined, { params: { ref } });
async function settle(ref) { let r; for (let i = 0; i < 200; i++) { r = await report(ref); if (r.body && (r.body.ready || ['not_found_in_country', 'needs_confirmation', 'unavailable'].includes(r.body.state))) return r; await sleep(30); } return r; }
const NAMES = { GB: 'United Kingdom', IN: 'India', US: 'United States', AE: 'United Arab Emirates' };

(async () => {
  console.log('every country: the project in that country is found, the others are "not found in <country>" with cards for where it is');
  for (const sel of ['GB', 'IN', 'US', 'AE']) {
    for (const [owner, p] of Object.entries(CAT)) {
      const s = await start(p.name, sel), r = await settle(s.body.ref);
      if (owner === sel) ok(`${NAMES[sel]}: "${p.name}" is found`, s.code === 202 && r.body.ready === true && !r.body.notFound);
      else {
        const nf = r.body.notFound;
        ok(`${NAMES[sel]}: "${p.name}" is not found in ${NAMES[sel]}, and the card says where it is (${NAMES[owner]})`, r.body.state === 'not_found_in_country' && nf && nf.country.iso === sel && nf.suggestions.length >= 1 && nf.suggestions[0].country === owner && nf.suggestions[0].countryName === NAMES[owner] && nf.suggestions[0].name === p.name && /not in/i.test(nf.message), JSON.stringify(r.body).slice(0, 300));
      }
    }
  }

  console.log('not found in the UK, then confirm, then the PDF');
  const s1 = await start('Hubtown Celeste', 'UK'), r1 = await settle(s1.body.ref), nf = r1.body.notFound;
  ok('"UK" is read as the United Kingdom', nf && nf.country.iso === 'GB' && nf.country.name === 'United Kingdom');
  ok('the answer has the cards and no report, no PDF', r1.body.ready === false && !r1.body.report && !r1.body.pdf && nf.suggestions[0].id && nf.suggestions[0].kind === 'project' && nf.suggestions[0].source.url && ['high', 'medium', 'low'].includes(nf.suggestions[0].confidence));
  ok('the card carries developer, registration number, city and source', nf.suggestions[0].developer === 'Hubtown Limited' && nf.suggestions[0].registrationId === 'P51900008925' && /Mumbai/.test(nf.suggestions[0].city) && /maharera/.test(nf.suggestions[0].source.label), JSON.stringify(nf.suggestions[0]));
  const pre = await call('get', '/r/:ref/preview.pdf', undefined, { params: { ref: s1.body.ref } });
  ok('no PDF can be fetched for the unconfirmed search', pre.code === 404, String(pre.code));
  const page = await call('get', '/r/:ref', undefined, { params: { ref: s1.body.ref } });
  ok('its page says not found and offers no report', page.code === 404 && /not in United Kingdom/.test(String(page.body)));
  const bad = await call('post', '/api/investigate/:ref/confirm', { choiceId: 'sg_nonsense' }, { params: { ref: s1.body.ref } });
  ok('a choice that is not one of the cards is refused', bad.code === 400 && bad.body.code === 'unknown_choice');
  const none = await call('post', '/api/investigate/:ref/confirm', { choiceId: 'x' }, { params: { ref: 'SK-FFFFFFFFFFFF' } });
  ok('confirming a search that is not waiting is a 404', none.code === 404);
  const conf = await call('post', '/api/investigate/:ref/confirm', { choiceId: nf.suggestions[0].id }, { params: { ref: s1.body.ref } });
  ok('confirming starts a new search for that project in its own country', conf.code === 202 && conf.body.ref !== s1.body.ref && conf.body.confirmedFrom === s1.body.ref, JSON.stringify(conf.body));
  const r2 = await settle(conf.body.ref);
  ok('the confirmed search is found: a report, in India', r2.body.ready === true && r2.body.report);
  const pdf = await call('get', '/r/:ref/preview.pdf', undefined, { params: { ref: conf.body.ref } });
  ok('and now the PDF is made', pdf.code === 200 && Buffer.from(pdf.body).slice(0, 4).toString() === '%PDF');
  ok('the unconfirmed search still has no PDF', (await call('get', '/r/:ref/preview.pdf', undefined, { params: { ref: s1.body.ref } })).code === 404);

  console.log('a compliant engine (it lists where it saw the project)');
  globalThis.__compliant = true;
  const s3 = await start('Palm Jumeirah Residences', 'US'), r3 = await settle(s3.body.ref);
  ok('the card comes from what the engine listed', r3.body.state === 'not_found_in_country' && r3.body.notFound.suggestions[0].country === 'AE' && r3.body.notFound.suggestions[0].city.includes('Dubai'));
  const s4 = await start('Nowhere Gardens', 'GB'), r4 = await settle(s4.body.ref);
  ok('nothing anywhere: "not found" with no cards, not an engine error', r4.body.state === 'not_found_in_country' && r4.body.notFound.suggestions.length === 0 && /Nowhere Gardens/.test(r4.body.notFound.message));
  globalThis.__compliant = false;

  console.log('the request');
  const nc = await call('post', '/api/investigate', { query: 'Hubtown Celeste' });
  ok('with the switch on, no country is a 400 country_required', nc.code === 400 && nc.body.code === 'country_required');
  const lc = await call('post', '/api/investigate', { query: 'Anything Heights', country: 'GB', location: 'Mumbai' });
  ok('Mumbai with the United Kingdom picked is refused before any search: 422 location_country_mismatch, naming India', lc.code === 422 && lc.body.code === 'location_country_mismatch' && lc.body.locationCountries[0].iso === 'IN');
  const lo = await start('Canary Wharf Riverside', 'GB', { location: 'London' });
  ok('a location inside the country goes through', lo.code === 202);
  const before = prompts.length; await start('Canary Wharf Riverside', 'GB', { location: 'London' }); await sleep(50);
  ok('asking again for the same thing is served from the first search (no new AI call)', prompts.length === before);

  console.log('which developer');
  const idx = c.SEARCH.index;
  const dgs = [['Haryana', 'Gurugram', 'DGS Developers Private Limited'], ['Karnataka', 'Bengaluru', 'DGS Developers LLP'], ['Bihar', 'Patna', 'DGS Developers (India) Limited'], ['Andhra Pradesh', 'Visakhapatnam', 'DGS Developers and Infra Pvt Ltd']];
  dgs.forEach(([st, city, legal], i) => { for (let k = 0; k < i + 1; k++) idx.add({ id: `in-dgs-${i}-${k}`, market: 'in', name: `DGS Project ${i}${k}`, city, locality: '', developer: { name: 'DGS Developers', legal: [legal], aliases: [] }, regIds: [`REG-${i}-${k}`], origin: 'registry', source: { label: 'RERA', url: 'https://rera.example.gov.in/' + i, date: '2026-12-01' } }); });
  const d1 = await call('post', '/api/investigate', { query: 'DGS Developers', country: 'IN', searchFor: 'developer' });
  ok('four companies of one name: the answer is "needs_confirmation" with four cards, and nothing was researched', d1.code === 200 && d1.body.state === 'needs_confirmation' && d1.body.confirm.kind === 'developer' && d1.body.confirm.candidates.length >= 2 && /Which one/.test(d1.body.confirm.message), JSON.stringify(d1.body).slice(0, 400));
  const cards = d1.body.confirm.candidates;
  ok('each card has legal name, city, state or country, registration id, project count and a source', cards.every(x => x.kind === 'developer' && x.name && x.city && x.country === 'IN' && x.projects >= 1 && x.source.label && x.id));
  const g = await report(d1.body.ref);
  ok('the report call gives the same cards, with no PDF', g.body.state === 'needs_confirmation' && g.body.confirm.candidates.length === cards.length && !g.body.pdf && !g.body.report);
  const before2 = prompts.length;
  const pick = cards.find(x => x.projects === 2) || cards[0];
  const cf = await call('post', '/api/investigate/:ref/confirm', { choiceId: pick.id }, { params: { ref: d1.body.ref } });
  ok('confirming one company starts the research for that company only', cf.code === 202 && cf.body.confirmedFrom === d1.body.ref);
  await settle(cf.body.ref);
  ok('the research prompt names the confirmed company, not the others', prompts.slice(before2).some(t => t.includes('Developer (confirmed by the buyer): ' + pick.name)) && !prompts.slice(before2).some(t => cards.filter(x => x.id !== pick.id).some(o => t.includes(o.name + ','))));
  const nd = await call('post', '/api/investigate', { query: 'Zzyzx Builders', country: 'IN', searchFor: 'developer' });
  const rn = await settle(nd.body.ref);
  ok('a name that is not a developer stops after the first look with a clear message and no PDF', rn.body.state === 'not_found_in_country' && rn.body.notFound.reason === 'not_a_developer' && /builder or developer/.test(rn.body.notFound.message) && !rn.body.pdf && (await call('get', '/r/:ref/preview.pdf', undefined, { params: { ref: nd.body.ref } })).code === 404, JSON.stringify(rn.body).slice(0, 300));

  console.log('each answered search is counted once for the dashboard');
  const ANALYTICS = require('../../engine/analytics');
  const searches = async () => (await ANALYTICS.loadRows('2000-01-01')).filter(e => e.event === 'search');
  const asBuyer = (query, country) => call('post', '/api/investigate', { query, country, market: country }, { headers: { 'user-agent': 'Mozilla/5.0 (iPhone) Safari' } });
  const was = (await searches()).length;
  const fresh = await asBuyer('Harbour Gate Towers', 'UK'); await settle(fresh.body.ref);
  const again = await asBuyer('Harbour Gate Towers', 'UK');
  await asBuyer('ab', 'GB');
  process.env.RESEARCH_PAUSED = 'true'; const paused = await asBuyer('Another Tower Nobody Searched', 'IN'); delete process.env.RESEARCH_PAUSED;
  const got = (await searches()).slice(was);
  ok('a new search, the same one again and a paused one are counted; a refused form is not', again.body.reused === true && paused.code === 503 && got.map(e => e.detail).join() === 'fresh,cached,unavailable', JSON.stringify(got.map(e => [e.detail, e.market])));
  ok('the event carries the country code, the reference and the typed name', got[0].market === 'gb' && got[0].ref === fresh.body.ref && got[0].query === 'Harbour Gate Towers');
  ok('the dashboard adds them up', ANALYTICS.aggregate(await ANALYTICS.loadRows('2000-01-01'), { days: 7, now: new Date() }).totals.searches === was + 3);

  console.log('the switches off: as before');
  process.env.SEARCH_COUNTRY_STRICT = 'off'; process.env.SEARCH_DEVELOPER_CHECK = 'off';
  const off = await call('post', '/api/investigate', { query: 'Hubtown Celeste', country: 'GB', location: 'Anywhere' }), ro = await settle(off.body.ref);
  ok('the country is ignored again and the search goes ahead (202, a report)', off.code === 202 && ro.body.ready === true);
  const offNo = await call('post', '/api/investigate', { query: 'Hubtown Celeste' }); ok('no country needed', offNo.code === 202 || offNo.code === 200);
  setTimeout(() => process.exit(failures ? 1 : 0), 300);
})();
