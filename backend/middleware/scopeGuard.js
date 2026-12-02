'use strict';
/**
 * The search scope guard as route middleware (engine/scope.js holds the rules). It sits AFTER the sign-in guard and BEFORE every limiter, quota
 * and token bucket on the routes that start research, so a query it blocks spends nothing: not the research limiter, not a daily allowance.
 * With SEARCH_SCOPE off (default) it only calls next(). A query already researched is in scope by definition (`known`). Anything unexpected
 * inside the guard lets the request through. A blocked query answers 422 { ok:false, code:'out_of_scope', error, examples }.
 */
const SCOPE = require('../engine/scope');

/** One limiter pass as a promise: true when the request may go on, false when the limiter already answered it (429). */
const passLimiter = (limiter, req, res) => new Promise(resolve => {
  if (!limiter) return resolve(true);
  let done = false; const fin = ok => { if (!done) { done = true; resolve(ok); } };
  if (res.once) { res.once('finish', () => fin(false)); res.once('close', () => fin(false)); }
  try { limiter(req, res, err => fin(!err)); } catch { fin(true); }
});

/** create({ limiter, state, index, markets, engines }) -> guard({ minLen, known, countryOf }) -> express middleware */
function create({ limiter = null, state = SCOPE.shared, index = null, markets, engines, check = SCOPE.checkScope, env = () => process.env } = {}) {
  return ({ minLen = 2, maxLen = 120, known = null, countryOf = b => b.country || b.market || '' } = {}) => async (req, res, next) => {
    try {
      if (!SCOPE.enabled(env())) return next();
      const b = req.body || {}, query = String(b.query || '').trim();
      if (query.length < minLen || query.length > maxLen) return next();
      if (known && await known(req, b)) { state.count(true, 'known', ''); return next(); }
      const v = await check({ query, location: String(b.location || '').trim().slice(0, 120), country: String(countryOf(b) || '') },
        { env: env(), state, index, markets, engines, beforeClassify: () => passLimiter(limiter, req, res) });
      req.scopeVerdict = v;   // the kind of search it is (project, developer, registration...) is read by the developer check
      if (v.via === 'limited') return;
      if (v.ok) return next();
      const data = SCOPE.loadData();
      return res.status(422).json({ ok: false, code: 'out_of_scope', error: data.message, examples: data.examples });
    } catch { return next(); }
  };
}

module.exports = { create, passLimiter };
