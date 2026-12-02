'use strict';
/**
 * ShelterKart: is the searched term a real builder or developer, and which one?
 * An extension of the scope guard (engine/scope.js decides whether a query is a ShelterKart search at all; this decides, for a developer search,
 * whether the name belongs to a real developer, and when several different companies share the name, which one the buyer means).
 *
 * Evidence, each with a weight, combined as 1 - product(1 - weight) so that independent evidence adds up and none is enough to be certain:
 *   rera_exact .90   a state RERA register lists a promoter with this name        rera_close .70   a promoter with a close name
 *   registry   .45   a company register has a company of that name (it is a company, not necessarily a builder)     index      .60   ShelterKart's own project index names it as a developer
 *   ladder_official .60  the first look found it on an official page               ladder_web .30   it only appears on the open web
 *   lexical    .25   the typed words look like a company (builders, developers, realty, group...)
 * 0.5 and above counts as a real developer. Sources that could not be asked (a portal down, no data for this country) are listed as such: no data is not
 * the same as "not a developer", so a search nobody could check goes on to the first look, whose own findings are scored after it (scoreAfterFirstLook).
 * Outcomes of resolve(): confirmed (one entity), needs_confirmation (two or more different entities: cards, engine/choiceCards.js), none (nothing to go on yet).
 */
const N = require('../search/normalize');
const CARDS = require('./choiceCards');
const CS = require('./countryScope');
const D = require('./dossier');

/** SEARCH_DEVELOPER_CHECK=on switches the developer check on. Off (the default) nothing in this module is reached by a search. */
const enabled = env => String((env && env.SEARCH_DEVELOPER_CHECK) || 'off').toLowerCase() === 'on';
const WEIGHT = { rera_exact: 0.9, rera_close: 0.7, registry: 0.45, index: 0.6, ladder_official: 0.6, ladder_web: 0.3, lexical: 0.25 };
const THRESHOLD = 0.5;
const DEV_WORD = /\b(builders?|developers?|developments?|realty|realtors?|infra|infrastructure|constructions?|estates?|properties|housing|homes|group|enterprises|buildcon|township|lifespaces|projects?|holdings|ltd|limited|llp|pvt|plc|inc|corp(oration)?)\b/i;
const PROPERTY_WORD = /\b(heights|residency|residences?|towers?|enclave|villas?|apartments?|park|gardens?|greens|skyline|court|plaza|phase)\b/i;

const lexical = q => (DEV_WORD.test(String(q || '')) ? [{ kind: 'lexical' }] : []);
/** A search that names a trade word and no property word is a developer search when the buyer did not say which (searchFor: developer|project). */
const looksLikeDeveloper = q => DEV_WORD.test(String(q || '')) && !PROPERTY_WORD.test(String(q || ''));

function score(signals) { let miss = 1; for (const s of signals || []) miss *= 1 - (WEIGHT[s.kind] || 0); return Math.min(0.99, Math.round((1 - miss) * 100) / 100); }

const DROP = new Set(['ltd', 'limited', 'llp', 'pvt', 'private', 'plc', 'inc', 'corp', 'corporation', 'and', 'the', 'co', 'company']);
const keyTokens = s => N.tokens(s).filter(t => t.length > 1 && !DROP.has(t));
const nameSim = (a, b) => {
  const x = keyTokens(a), y = keyTokens(b); if (!x.length || !y.length) return 0;
  const hit = x.filter(t => y.some(u => t === u || (t.length >= 4 && u.length >= 4 && N.sim(t, u) >= 0.86))).length;
  return hit / Math.max(x.length, y.length);
};
/** The company's name as typed against the name it is registered under: 'exact' (same words), 'close' (most of them), or null. */
const matchType = (typed, legal) => { const s = nameSim(typed, legal), sub = keyTokens(typed).length && keyTokens(typed).every(t => keyTokens(legal).some(u => u === t || N.sim(t, u) >= 0.86)); return s >= 0.99 ? 'exact' : sub && s >= 0.5 ? 'close' : s >= 0.75 ? 'close' : null; };

/* every entity found by any source, merged: the same registration id, or the same name in the same city (or one city unknown), is one entity */
function mergeEntities(found) {
  const out = [];
  for (const c of found) {
    const same = out.find(e => (c.registrationId && e.registrationId && c.registrationId === e.registrationId) || (nameSim(c.legalName, e.legalName) >= 0.9 && (!c.city || !e.city || N.fold(c.city) === N.fold(e.city)) && (c.country || '') === (e.country || '')));
    if (!same) { out.push({ ...c, signals: [...(c.signals || [])], sources: c.source ? [c.source] : [] }); continue; }
    same.signals.push(...(c.signals || [])); if (c.source) same.sources.push(c.source);
    for (const k of ['city', 'state', 'registrationId']) if (!same[k] && c[k]) same[k] = c[k];
    same.projects = Math.max(same.projects || 0, c.projects || 0) || null;
  }
  return out;
}

const withTimeout = (p, ms) => { let timer; return Promise.race([Promise.resolve(p), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); })]).finally(() => clearTimeout(timer)); };

/**
 * @param {{query, selected:{iso,name}|null, location?}} ask
 * @param {{index?, rera?: (name, {state})=>Promise<Array>, registry?: (name, country)=>Promise<Array>, ms?:number}} deps  each source optional; a failing one is recorded, not fatal
 * @returns {Promise<{ status:'confirmed'|'needs_confirmation'|'none', confidence:number, entity?, candidates:Array, elsewhere:Array, coverage:{asked:string[], failed:string[]} }>}
 */
async function resolve({ query, selected = null, location = '' }, { index = null, rera = null, registry = null, ms = 8000 } = {}) {
  const found = [], coverage = { asked: [], failed: [] };
  const iso = selected && selected.iso;
  const ask = async (name, fn) => { coverage.asked.push(name); try { return (await withTimeout(fn(), ms)) || []; } catch { coverage.failed.push(name); return []; } };
  if (index) {
    const rows = await ask('index', async () => {
      const groups = new Map();
      for (const e of index.byId.values()) {
        const names = [e.developer && e.developer.name, ...((e.developer && e.developer.legal) || []), ...((e.developer && e.developer.aliases) || [])].filter(Boolean);
        const best = names.map(n => ({ n, t: matchType(query, n) })).find(x => x.t); if (!best) continue;
        const country = (CS.normalizeCountry(e.market) || {}).iso || '', key = [best.n, e.city || '', country].join('|').toLowerCase();
        const g = groups.get(key) || { legalName: names.find(n => /\b(ltd|limited|llp|pvt|plc|inc)\b/i.test(n)) || best.n, city: e.city || '', state: '', country, projects: 0, source: { label: 'ShelterKart records', url: (e.source && e.source.url) || '' }, signals: [{ kind: 'index' }] };
        g.projects++; groups.set(key, g);
      }
      return [...groups.values()];
    });
    found.push(...rows);
  }
  if (rera && (!iso || iso === 'IN')) {
    const rows = await ask('rera', () => rera(query, {}));
    for (const r of rows) { const t = r.matchType || matchType(query, r.legalName); if (t) found.push({ legalName: r.legalName, city: r.city || '', state: r.state || '', country: 'IN', registrationId: (r.registrationNumbers || [])[0] || '', projects: r.projects || (r.projectNames || []).length || null, source: { label: r.sourceLabel || 'State RERA register', url: r.url || '' }, signals: [{ kind: t === 'exact' ? 'rera_exact' : 'rera_close' }] }); }
  }
  if (registry && iso) {
    const rows = await ask('registry', () => registry(query, iso));
    for (const r of rows) if (matchType(query, r.legalName)) found.push({ legalName: r.legalName, city: r.city || '', state: r.state || '', country: iso, registrationId: r.id || '', projects: null, source: { label: r.sourceLabel || 'Company register', url: r.url || '' }, signals: [{ kind: 'registry' }] });
  }
  const lex = lexical(query), merged = mergeEntities(found).map(e => ({ ...e, confidence: score([...e.signals, ...lex]) })).sort((a, b) => b.confidence - a.confidence || (b.projects || 0) - (a.projects || 0));
  const inCountry = merged.filter(e => !iso || !e.country || e.country === iso), elsewhere = merged.filter(e => iso && e.country && e.country !== iso);
  const real = inCountry.filter(e => e.confidence >= THRESHOLD);
  const card = e => CARDS.makeCard({ kind: 'developer', name: e.legalName, city: e.city, state: e.state, country: e.country || iso || '', countryName: CS.nameOf(e.country || iso || ''), registrationId: e.registrationId, projects: e.projects, url: e.source && e.source.url, sourceLabel: e.source && e.source.label,
    confidence: e.confidence >= 0.85 ? 'high' : e.confidence >= 0.6 ? 'medium' : 'low', reason: e.signals.some(s => s.kind.startsWith('rera')) ? 'Registered with a state RERA' : e.signals.some(s => s.kind === 'registry') ? 'In the company register' : 'In ShelterKart records' });
  const out = { coverage, elsewhere: elsewhere.map(card).filter(Boolean).slice(0, 5), candidates: inCountry.map(card).filter(Boolean).slice(0, 8) };
  if (real.length >= 2) return { ...out, status: 'needs_confirmation', confidence: real[0].confidence };
  if (real.length === 1) return { ...out, status: 'confirmed', confidence: real[0].confidence, entity: { legalName: real[0].legalName, city: real[0].city, state: real[0].state, country: real[0].country || iso || '', registrationId: real[0].registrationId, projects: real[0].projects } };
  return { ...out, status: 'none', confidence: merged.length ? merged[0].confidence : score(lex) };
}

/**
 * After the first look: does what the research found say this is a developer? `entities` are the promoters and parents it named
 * ({ name, role, ids, sources }), `project` its project block. Official evidence counts for more than the open web.
 */
function scoreAfterFirstLook({ query, entities = [], project = {}, sources = [] }) {
  const signals = [...lexical(query)];
  const named = entities.filter(e => e && e.name && matchType(query, e.name) && /promoter|parent|developer/i.test(String(e.role || 'promoter')));
  if (project.promoter_legal_name && matchType(query, project.promoter_legal_name)) named.push({ name: project.promoter_legal_name, sources: [] });
  if (named.length) { const official = named.some(e => (e.sources || []).some(u => D.isOfficial(typeof u === 'string' ? u : u && u.url))) || (project.ids || []).length > 0 && sources.some(u => D.isOfficial(typeof u === 'string' ? u : u && u.url)); signals.push({ kind: official ? 'ladder_official' : 'ladder_web' }); }
  const c = score(signals);
  return { confidence: c, isDeveloper: c >= THRESHOLD, signals: signals.map(s => s.kind), entity: named[0] ? { legalName: named[0].name } : null };
}

module.exports = { enabled, resolve, scoreAfterFirstLook, score, looksLikeDeveloper, matchType, nameSim, WEIGHT, THRESHOLD };
