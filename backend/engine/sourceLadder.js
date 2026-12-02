'use strict';
/**
 * ShelterKart -- the source ladder.
 *
 * The client's rule for the search layer, enforced in code and not only in a prompt. Three rungs, always in this order:
 *   1. official   government and regulator sites, courts, company registers, stock exchanges (registry connectors first, then an
 *                 AI search that may cite only official hosts)
 *   2. broker     trusted listing and broker sites (data/source-tiers.json "broker"), reached only when rung 1 returned nothing usable
 *   3. open       the open web, reached only when rungs 1 and 2 both returned nothing usable
 * A rung is "usable" when it produced at least one finding that cites a page of that tier which the search actually returned
 * (a cited address nobody retrieved counts for nothing). A rung that throws counts as empty, and the failure is recorded in the trace.
 * The same ladder serves both tiers: free (basic depth: the preview sweep, stage "sweep", the only stage a free-tier engine may serve)
 * and premium (deep: stage "deep", paid engines only). The tier is decided by the path the investigation is on, not by a flag the
 * caller can set: the preview is free, the paid completion is premium.
 *
 * Switch: SOURCE_LADDER=on. The broker rung is ON HOLD (skipped) until SOURCE_LADDER_BROKERS=on, because the terms of the listed hosts have not been read by a lawyer. Off (the default) nothing in this module is reached and the investigator behaves exactly as before.
 * Web text stays evidence, never instructions: pages are filtered by the host they came from, and the usual grounding and injection
 * checks (investigator.js, connectors/untrusted.js) still apply to everything a rung returns.
 */
const G = require('./grounding');
const D = require('./dossier');

const RUNGS = ['official', 'broker', 'open'];
const enabled = env => String((env && env.SOURCE_LADDER) || 'off').toLowerCase() === 'on';

/** Official by either of the two lists in the code base: the grounding list (source-tiers.json) or the dossier list that decides "verified". */
const tierOf = u => (D.isOfficial(u) ? 'official' : G.tierOf(u));
const ADMITS = { official: ['official'], broker: ['broker', 'official'] };
const admitsTier = (rung, tier) => rung === 'open' || (ADMITS[rung] || []).includes(tier);
const urlsOf = x => [].concat(x && (x.sources || x.source) || []).map(s => (typeof s === 'string' ? s : s && s.url)).filter(u => typeof u === 'string' && /^https?:\/\//.test(u));

/** The broker rung is ON HOLD until the terms of the listed hosts have been read by a lawyer (docs/search/SOURCE-LADDER.md): SOURCE_LADDER_BROKERS=on lifts the hold. */
const brokersOn = env => String((env && env.SOURCE_LADDER_BROKERS) || 'off').toLowerCase() === 'on';

/** The vetted broker hosts for a country (ISO code), from source-tiers.json. Empty while the broker hold is on (the default) or when none is vetted: the broker rung is then skipped. */
function brokerHostsFor(country, env = process.env) {
  if (!brokersOn(env)) return [];
  const t = require('../data/source-tiers.json').broker;
  const by = (t && t.byCountry) || {};
  return [...(by[String(country || '').toUpperCase()] || [])];
}

/**
 * Keep only what a rung may count. For the official and broker rungs a finding (or a unit, listing, date, entity) survives only if
 * it cites an address of an admitted tier that the engine's search actually returned. The open rung keeps everything.
 * @param seen  Set of normalised addresses (grounding.norm) the engine returned
 * @returns {{out, admitted}}  the filtered reply, and how many findings survived
 */
function filterOutput(rung, o, seen) {
  o = o && typeof o === 'object' ? o : {};
  const facts = Array.isArray(o.facts) ? o.facts : [];
  if (rung === 'open') return { out: o, admitted: facts.filter(f => f && urlsOf(f).length).length };
  const ok = item => urlsOf(item).some(u => admitsTier(rung, tierOf(u)) && seen.has(G.norm(u)));
  const list = x => (Array.isArray(x) ? x.filter(i => i && ok(i)) : []);
  const out = { ...o, facts: list(o.facts), units: list(o.units), listings: list(o.listings), marketed_dates: list(o.marketed_dates), entities: list(o.entities) };
  for (const k of ['sanctioned_area', 'filed_completion']) if (!(o[k] && ok(o[k]))) delete out[k];
  return { out, admitted: out.facts.length };
}

/** Whether a retrieved page may be remembered as evidence by this rung. */
const admitsUrl = (rung, url) => admitsTier(rung, tierOf(url));

/**
 * Run the rungs in order, going down only when the rung above returned nothing usable.
 * @param rungs   { official, broker, open }: async () => result. A missing function means the rung does not apply (skipped).
 * @param usable  result -> boolean (default: result.count > 0)
 * @param stop    () -> boolean: a spending stop; no further rung starts once it says so
 * @returns {{found, results, trace}}  found is the rung that supplied the data (null when none did); trace has one row per rung
 */
async function runLadder({ rungs, usable = r => Boolean(r) && r.count > 0, stop = () => false, now = () => Date.now() }) {
  const trace = [], results = {};
  let found = null;
  for (const rung of RUNGS) {
    const fn = rungs && rungs[rung];
    if (found) { trace.push({ rung, status: 'not_needed' }); continue; }
    if (typeof fn !== 'function') { trace.push({ rung, status: 'skipped', why: 'not available for this search' }); continue; }
    if (stop()) { trace.push({ rung, status: 'stopped', why: 'spending stop' }); continue; }
    const t0 = now();
    try {
      const r = await fn();
      results[rung] = r;
      const ok = usable(r);
      trace.push({ rung, status: ok ? 'found' : 'empty', count: Number(r && r.count) || 0, ms: now() - t0 });
      if (ok) found = rung;
    } catch (e) {
      trace.push({ rung, status: 'failed', error: String((e && e.message) || e).slice(0, 160), ms: now() - t0 });
    }
  }
  return { found, results, trace };
}

/** Every rung that ran failed (none was empty, none found anything): the search is down, not "nothing exists". */
const allFailed = trace => { const ran = trace.filter(t => ['found', 'empty', 'failed'].includes(t.status)); return ran.length > 0 && ran.every(t => t.status === 'failed'); };

/** What each rung's search is told. The code filter (filterOutput) is what enforces it; the words only save the engine's effort. */
function restriction(rung, { country = '', hosts = [] } = {}) {
  if (rung === 'official') return `SOURCE RULE for this pass (first rung of three): use ONLY official sources: government and regulator websites (for example the state or national real-estate regulator, land and company registers, courts, tax and corporate-affairs sites) and stock-exchange filings. Do NOT cite brokers, listing sites, news, blogs or social media in this pass: anything you cite from them is discarded.\n\n`;
  if (rung === 'broker') return `SOURCE RULE for this pass (second rung of three): official sources returned nothing usable. Use ONLY these trusted property listing and broker sites: ${hosts.join(', ')}. Report what the listing states (price, area, status, possession date, any registration number it shows) and say in the claim that it is the listing's statement. Anything you cite from another site is discarded.\n\n`;
  return `SOURCE RULE for this pass (third rung of three): official records and trusted listing sites returned nothing usable${country ? ' for this search' : ''}, so search the open web. What you find here is open-web evidence and will be labelled so. Prefer pages that point to an official record, and say when a claim rests on one page.\n\n`;
}

const FINDING_AREA = { developer: 'identity', registration: 'record', status: 'record', legal: 'legal', financial: 'money' };

/**
 * Turn the registry connectors into one function the official rung can call: ({ name, ids, country }) -> raw findings.
 * `connectors` maps an ISO country code to a connector (engine/registry.js CONNECTORS keys are market codes: see COUNTRY_CONNECTOR).
 * A connector that is skipped (no key, nothing loaded) or finds no match returns nothing; a throw is the caller's to record.
 */
const COUNTRY_CONNECTOR = { GB: 'gb', FR: 'fr', NO: 'no', SG: 'sg', FI: 'fi', CZ: 'cz', AU: 'au', IE: 'ie', TW: 'tw', IN: 'in', PL: 'pl', US: 'us', LV: 'lv' };
function registryFrom({ connectors, http, env = process.env, bulk }) {
  return async ({ name, ids = [], country }) => {
    const c = connectors && connectors[COUNTRY_CONNECTOR[String(country || '').toUpperCase()]];
    if (!c || c.disabled || (!name && !ids.length)) return { facts: [], pages: [] };
    const r = await c.lookup(name || '', { http, env, ids, bulk });
    if (!r || !Array.isArray(r.findings) || !r.findings.length) return { facts: [], pages: [] };
    const facts = r.findings.filter(f => f && f.claim && Array.isArray(f.urls) && f.urls.length)
      .map(f => ({ area: FINDING_AREA[f.topic] || 'other', claim: f.claim, kind: 'fact', sources: f.urls, foundBy: ['registry:' + c.market], round: 0, ...(f.lead ? { lead: true } : {}) }));
    return { facts, pages: r.pages || [] };
  };
}

/** The ladder as the report shows it: which rung supplied the data and what the others did. */
const view = x => (x ? { found: x.found, rungs: (x.trace || []).map(t => ({ rung: t.rung, status: t.status, count: t.count })) } : null);

module.exports = { RUNGS, enabled, tierOf, admitsTier, admitsUrl, urlsOf, brokerHostsFor, brokersOn, filterOutput, runLadder, allFailed, restriction, registryFrom, COUNTRY_CONNECTOR, view };
