'use strict';
/**
 * ShelterKart: the selected country, honoured strictly.
 *
 * The buyer picks a country first and then types a property. The country is a filter, not a hint: a result counts only if its location agrees
 * with BOTH what was typed (the name, and the location when one was typed) and the selected country. This module is the code that decides.
 * Everything the AI returns is untrusted: whether it says the project is in the selected country is checked here, against the country the
 * project itself names, the places it names (data/places.json), and the registration numbers it carries.
 *
 * Pure functions, no network, no AI. Switch: SEARCH_COUNTRY_STRICT=on (docs/search/COUNTRY-STRICT.md).
 */
const CARDS = require('./choiceCards');
const N = require('../search/normalize');
const PLACES = require('../data/places.json');
const COUNTRIES = require('../data/countries.json');

const ALIASES = { UK: 'GB', 'UNITED KINGDOM': 'GB', BRITAIN: 'GB', 'GREAT BRITAIN': 'GB', ENGLAND: 'GB', SCOTLAND: 'GB', WALES: 'GB', 'NORTHERN IRELAND': 'GB', UAE: 'AE', 'UNITED ARAB EMIRATES': 'AE', EMIRATES: 'AE',
  USA: 'US', AMERICA: 'US', 'UNITED STATES': 'US', 'UNITED STATES OF AMERICA': 'US', 'SOUTH AFRICA': 'ZA', 'NEW ZEALAND': 'NZ', 'HONG KONG': 'HK', 'SAUDI ARABIA': 'SA', 'SOUTH KOREA': 'KR', HOLLAND: 'NL', 'THE NETHERLANDS': 'NL', 'CZECH REPUBLIC': 'CZ' };
let displayNames = null;
try { displayNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { displayNames = null; }
const nameOf = iso => { try { const n = displayNames && displayNames.of(iso); return n && n !== iso && n !== 'Unknown Region' ? n : iso; } catch { return iso; } };
const BY_NAME = new Map(); for (const c of COUNTRIES) BY_NAME.set(String(c.name).toUpperCase(), c.iso);
for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) { const iso = String.fromCharCode(a) + String.fromCharCode(b), n = nameOf(iso); if (n !== iso) BY_NAME.set(n.toUpperCase(), iso); }
for (const [k, v] of Object.entries(ALIASES)) BY_NAME.set(k, v);

/** The country behind whatever the front end sent: an ISO code (also the market code uk), or a name. { iso, name } or null. */
function normalizeCountry(v) {
  const s = String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (/^[A-Z]{2}$/.test(s) && s !== 'XX' && s !== 'T1') { const iso = ALIASES[s] || s; return nameOf(iso) !== iso || COUNTRIES.some(c => c.iso === iso) ? { iso, name: nameOf(iso) } : null; }
  const iso = BY_NAME.get(s); return iso ? { iso, name: nameOf(iso) } : null;
}

/* place or country name -> the set of countries it can mean */
const PLACE = new Map();
for (const [iso, list] of Object.entries(PLACES)) { if (iso[0] === '_') continue; for (const p of list) { const k = N.fold(p); if (!PLACE.has(k)) PLACE.set(k, new Set()); PLACE.get(k).add(iso); } }
const words = s => N.fold(s).split(/\s+/).filter(Boolean);

/** The countries a piece of text points to, through country names and known places. { countries:Set, places:[], named:Set } (named: a country was written out). */
function placesIn(text) {
  const w = words(text), countries = new Set(), named = new Set(), places = [];
  for (let i = 0; i < w.length; i++) for (let n = 3; n >= 1; n--) {
    if (i + n > w.length) continue;
    const gram = w.slice(i, i + n).join(' ');
    const cn = BY_NAME.get(gram.toUpperCase()) ; if (cn && (n > 1 || gram.length > 2 || gram === 'uk')) { countries.add(cn); named.add(cn); }
    const pl = PLACE.get(gram); if (pl) { places.push(gram); for (const c of pl) countries.add(c); }
  }
  return { countries, places, named };
}

/** A registration number that belongs to one country by its shape (Indian RERA numbers: P and eleven digits). */
function countryOfId(id) { const s = String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^P\d{11}$/.test(s) ? 'IN' : ''; }

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'at', 'by', 'and', 'for', 'phase', 'tower', 'towers', 'project', 'projects', 'flat', 'flats', 'apartment', 'apartments', 'residences', 'residence', 'residency', 'homes', 'home', 'ltd', 'limited', 'pvt', 'private', 'llp', 'plc']);
const distinctive = text => N.tokens(text).filter(t => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t));
const fuzzy = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && N.sim(a, b) >= 0.86);

/** How well the typed words are found in the project's name, brand and developer: 0 to 1. A typed registration number that the project carries is 1. */
function nameScore(query, project = {}) {
  const ids = (project.registration_ids || project.ids || []).map(x => String(x).toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const typed = String(query || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (ids.some(i => i.length >= 8 && typed.includes(i))) return 1;
  const want = distinctive(query).filter(t => !PLACE.has(t));
  if (!want.length) return 1;
  const have = distinctive([project.name, project.brand, project.developer, project.promoter_legal_name].filter(Boolean).join(' '));
  return want.filter(t => have.some(h => fuzzy(t, h))).length / want.length;
}

/**
 * Does this project belong to the selected country, and to what was typed?
 * @param {{selected:{iso,name}, query:string, location?:string}} ask
 * @param {{name,brand,developer,location,country,registration_ids|ids}} project   what the research returned
 * @returns {{ status: 'match'|'other_country'|'unverified'|'wrong_name'|'wrong_location', accept: boolean, found: string[], evidence: object[], nameScore: number, why: string }}
 * Evidence, strongest first: the country the project names (decides alone), a registration number's shape, the places in its location.
 * Nothing placing it anywhere is "unverified": strict means it does not count.
 */
function verify({ selected, query, location = '' }, project = {}) {
  const sel = selected && selected.iso, ev = [], score = nameScore(query, project);
  const own = project.country ? normalizeCountry(project.country) || (() => { const p = placesIn(project.country); return p.countries.size === 1 ? { iso: [...p.countries][0] } : null; })() : null;
  if (own) ev.push({ kind: 'country_field', countries: [own.iso] });
  for (const id of (project.registration_ids || project.ids || [])) { const c = countryOfId(id); if (c) ev.push({ kind: 'registration', countries: [c], id: String(id) }); }
  const loc = placesIn(project.location || ''); if (loc.countries.size) ev.push({ kind: 'location', countries: [...loc.countries], places: loc.places });
  const found = [...new Set(ev.flatMap(e => e.countries))];
  const pick = ev.find(e => e.kind === 'country_field') || ev.find(e => e.kind === 'registration') || ev.find(e => e.kind === 'location');
  const out = (status, why) => ({ status, accept: status === 'match', found: pick ? pick.countries : [], evidence: ev, nameScore: score, why });
  if (!pick) return out('unverified', 'The research did not say where this project is.');
  if (!pick.countries.includes(sel)) return out('other_country', `It is in ${pick.countries.map(c => nameOf(c)).join(' or ')}, not in ${selected.name}.`);
  if (found.length && ev.some(e => e.kind === 'country_field') && ev.some(e => e.kind === 'registration' && !e.countries.includes(sel))) return out('other_country', 'Its registration number belongs to another country.');
  if (score < 0.6) return out('wrong_name', 'It does not match the name that was typed.');
  const typed = placesIn(location), there = loc;
  if (typed.places.length && there.places.length && !typed.places.some(t => there.places.includes(t))) return out('wrong_location', `It is in ${there.places[0]}, not in ${typed.places[0]}.`);
  return out('match', 'It matches the name and the country.');
}

/** A typed location that is a known place of another country than the selected one ("Mumbai" with the United Kingdom picked). null when it fits or is unknown. */
function locationConflict({ selected, location }) {
  const p = placesIn(location);
  if (!p.countries.size || p.countries.has(selected.iso)) return null;
  return { places: p.places, countries: [...p.countries] };
}

/**
 * Suggestion cards for a query that has nothing in the selected country: where the property was found or named instead (engine/choiceCards.js, kind "project").
 * Never the selected country. `found` is the project the research itself turned up (when it was elsewhere), `elsewhere` the matches the engine listed, `indexHits`
 * projects in the project index, each { name, developer, city, country (ISO or market code), url, registration_ids, projects }.
 */
function suggestions({ selected, query, found = null, elsewhere = [], indexHits = [] }) {
  const cards = new Map(), byKey = new Map();
  const add = (raw, via) => {
    if (!raw) return;
    const lp = placesIn(raw.city || raw.location || '');
    const c = normalizeCountry(raw.country) || (lp.countries.size === 1 ? { iso: [...lp.countries][0], name: '' } : null);
    if (!c || c.iso === selected.iso) return;
    const name = CARDS.clean(raw.name, 120), developer = raw.developer || raw.promoter_legal_name || '';
    const score = nameScore(query, { name, developer, brand: raw.brand }), url = raw.url || raw.source || '';
    const confidence = score >= 0.85 && (/^https?:\/\//.test(String(url)) || via === 'index') ? 'high' : score >= 0.6 ? 'medium' : 'low';
    const card = CARDS.makeCard({ kind: 'project', name, developer, city: raw.city || raw.location, country: c.iso, countryName: nameOf(c.iso), registrationId: (raw.registration_ids || raw.ids || [])[0] || raw.registrationId, projects: raw.projects, url, sourceLabel: via === 'index' ? 'ShelterKart records' : '', confidence,
      reason: score >= 0.85 ? 'Matches the name you typed' : score >= 0.6 ? 'Similar to the name you typed' : 'Same search, different place' });
    if (!card) return;
    /* the same project seen by two sources (the research and ShelterKart's own records) is one card: fill what one lacks from the other */
    const key = N.fold(card.name) + '|' + card.country, prev = byKey.get(key);
    if (!prev) { byKey.set(key, { ...card, _score: score }); cards.set(card.id, byKey.get(key)); return; }
    for (const k of ['developer', 'state', 'registrationId']) if (!prev[k] && card[k]) prev[k] = card[k];
    if (prev.projects == null && card.projects != null) prev.projects = card.projects;
    if (card.city.length > prev.city.length) prev.city = card.city;
    if (!prev.source.url && card.source.url) prev.source = card.source;
    if (CARDS.better(card, prev)) { prev.confidence = card.confidence; prev.reason = card.reason; }
    prev._score = Math.max(prev._score, score);
  };
  if (found) add({ name: found.name, developer: found.developer || found.promoter_legal_name, city: found.location, country: found.country || (placesIn(found.location || '').countries.size === 1 ? [...placesIn(found.location).countries][0] : ''), url: found.url, brand: found.brand, registration_ids: found.registration_ids || found.ids }, 'research');
  for (const e of elsewhere || []) add(e, 'research');
  for (const h of indexHits || []) add(h, 'index');
  return [...cards.values()].sort((a, b) => (CARDS.RANK[b.confidence] - CARDS.RANK[a.confidence]) || b._score - a._score || a.name.localeCompare(b.name)).slice(0, 5).map(({ _score, ...c }) => c);
}

/** SEARCH_COUNTRY_STRICT=on switches the strict country rules on. Off (the default) nothing in this module is reached by a search. */
const enabled = env => String((env && env.SEARCH_COUNTRY_STRICT) || 'off').toLowerCase() === 'on';

module.exports = { enabled, normalizeCountry, placesIn, countryOfId, nameScore, verify, locationConflict, suggestions, nameOf };
