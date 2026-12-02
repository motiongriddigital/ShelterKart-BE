'use strict';

module.exports = function setup(c) {

  // The new search (backend/search): candidates before research, matched however the buyer typed. SEARCH_V2=shadow (default) runs it
  // silently beside every research request and keeps the comparison for the admin; =on lets the page show candidates; =off stops it.
  const SEARCH = require('../search/service').createSearch({ env: process.env });
  // The scope guard (SEARCH_SCOPE=on): blocks a query that is not a property search before any research cost. Off by default. See docs/search/SCOPE-GUARD.md.
  const SCOPE = require('../engine/scope'), PRICING = require('../pricing'), DOSSIER_BRIEF = require('../engine/dossierBrief'), { isAnswerable } = require('../engine/research'), { stripPII } = require('../lib/pii');
  let marketList = { size: -1, list: [] };
  const markets = () => { if (marketList.size !== SEARCH.index.size) marketList = { size: SEARCH.index.size, list: [...new Set([...SEARCH.index.byId.values()].map(e => e.market))] }; return marketList.list; };
  const scopeGuard = require('../middleware/scopeGuard').create({ limiter: c.scopeClassifyLimiter, state: SCOPE.shared, index: SEARCH.index, markets });
  const scopeGuardInvestigate = scopeGuard({ minLen: 3, countryOf: b => PRICING.cleanCode(b.country) || '',
    known: (req, b) => { const q = String(b.query || '').trim(), l = String(b.location || '').trim().slice(0, 120), k = DOSSIER_BRIEF.keyOf(q, l, PRICING.cleanCode(b.country) || ''); return Boolean(c.liveIndex.get(k) || c.previewTwin(q, l)); } });
  const scopeGuardResearch = scopeGuard({ minLen: 2, countryOf: b => String(b.market || '').toLowerCase(),
    known: (req, b) => isAnswerable({ query: stripPII(b.query), location: stripPII(b.location), market: b.market }) });
  Object.assign(c, { SEARCH, SCOPE, scopeGuardInvestigate, scopeGuardResearch });
};
