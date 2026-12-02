'use strict';
/**
 * ShelterKart: the one card a buyer is asked to choose from. A search that cannot go on without a choice answers with a list of these:
 *   - a search with nothing in the selected country, and what was found elsewhere (kind "project", engine/countryScope.js)
 *   - a developer name that fits several different companies, "which one are you looking for?" (kind "developer", engine/developerCheck.js)
 * The buyer picks one (POST /api/investigate/:ref/confirm) and only then is anything researched or a PDF made. Text that came from an engine or a
 * portal is cleaned here; nothing else builds a card.
 */
const crypto = require('crypto');

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const RANK = { high: 3, medium: 2, low: 1 };

/** @returns {{id,kind,name,developer,city,state,country,countryName,registrationId,projects,source:{label,url},confidence,reason}|null} */
function makeCard(c) {
  const name = clean(c.name, 120); if (!name || !c.country) return null;
  const kind = c.kind === 'developer' ? 'developer' : 'project', city = clean(c.city, 80), state = clean(c.state, 60), developer = clean(c.developer, 120), registrationId = clean(c.registrationId, 40);
  const url = /^https?:\/\//.test(String(c.url || '')) ? String(c.url).slice(0, 300) : '';
  const id = (kind === 'developer' ? 'dv_' : 'sg_') + crypto.createHash('sha256').update([name, kind === 'developer' ? registrationId : developer, city, state, c.country].join('|').toLowerCase()).digest('hex').slice(0, 12);
  const projects = Number.isFinite(Number(c.projects)) && Number(c.projects) >= 0 ? Math.floor(Number(c.projects)) : null;
  return { id, kind, name, developer, city, state, country: String(c.country).toUpperCase(), countryName: clean(c.countryName, 60), registrationId, projects,
    source: { label: clean(c.sourceLabel, 60) || hostOf(url) || 'research', url }, confidence: RANK[c.confidence] ? c.confidence : 'low', reason: clean(c.reason, 140) };
}
const better = (a, b) => (RANK[a.confidence] || 0) > (RANK[b.confidence] || 0);
module.exports = { makeCard, better, RANK, clean, hostOf };
