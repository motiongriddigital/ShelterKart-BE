'use strict';
const { isAnswerable } = require('../engine/research');
const BOT = require('../engine/botguard');             // proof-of-work before NEW research (BOT_GUARD)         // licence credits for the official registers a report used          // adverse findings held for a person (ADVERSE_HOLD_MARKETS)
const { rateLimit } = require('./rateLimit');
const { stripPII } = require('../lib/pii');

module.exports = function setup(c) {
  const disputeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: { ok: false, error: 'Too many submissions. Please try again later.' } });

  /* Many Indian mobile networks put large numbers of users behind one
     shared IP address, so a tight per-IP limit would lock out a crowd of
     real people at once during a spike. The limit is looser, and searches
     that can be answered from memory are exempt -- they cost nothing. The
     real cost ceiling is RESEARCH_DAILY_CAP, enforced in the engine. */
  /* A signed-in request is counted for its account, everything else for the address it comes from. Behind the website's own server (and with
     TRUST_PROXY unset) every visitor arrives from one address, so a per-address count alone would lock everyone out together. */
  const keyOfUserOrIp = req => (req.accountUser && req.accountUser.id ? 'u:' + req.accountUser.id : String(req.ip));
  const researchLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.RESEARCH_HOURLY_PER_IP) || 10, keyGenerator: keyOfUserOrIp,
    standardHeaders: true, legacyHeaders: false,
    skip: req => { try { const b = req.body || {};
      if (BOT.enabled(process.env) && req.path === '/api/research' && !(b.pow && b.pow.token)) return true;   // refused before any cost; counting it would charge twice
      return isAnswerable({ query: stripPII(b.query), location: stripPII(b.location), market: b.market }); } catch { return false; } },
    message: { ok: false, error: 'Too many new searches from this connection. Please try again in an hour.' } });

  /* The scope guard's small classifier call (SEARCH_SCOPE=on), counted per account or address: junk typed over and over cannot be used to burn classifier tokens.
     Counted only when a classification is about to run (never for a rule's verdict or a cached one), and apart from researchLimiter. */
  const scopeClassifyLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.SCOPE_CLASSIFIER_HOURLY_PER_IP) || 30, keyGenerator: keyOfUserOrIp, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: 'Too many searches to check from this connection. Please try again in an hour.' } });

  /* Looking at a report, or polling it while it is made, costs nothing: it must not use up the budget for starting new searches. */
  const reportReadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.REPORT_READS_HOURLY) || 900, keyGenerator: keyOfUserOrIp, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: 'Too many requests for reports from this account or connection. Please try again later.' } });
  /* A price quote has its own count, apart from the start of a search. */
  const quoteLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.QUOTES_HOURLY) || 30, keyGenerator: keyOfUserOrIp, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: 'Too many price quotes from this account or connection. Please try again later.' } });

  /* Every /api/admin route sits behind this limiter, registered BEFORE any of
     them: Express applies middleware in registration order, and this used
     to be declared near the end of the file, so the purge route -- and the
     source-health routes -- were outside it. Admin password guessing on
     them was never rate-limited. */
  const adminLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    skipSuccessfulRequests: true,   // only refused sign-ins count: guessing the password is capped, while a signed-in console is not locked out
    requestWasSuccessful: (req, res) => res.statusCode !== 401 && res.statusCode !== 403,   // a panel that answers 404, 429 or 503 is the console's problem, not a guess
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Too many attempts. Try again later.' },
  });
  const checkoutResearchLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
  const documentLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: 'Too many document checks from this address. Please try again in an hour.' } });

  /* The browser's own events: page views, unlock clicks, PDF saves and
     WhatsApp shares. Only these four names are accepted, and only these
     fields: nothing a script sends here can move searches, purchases or
     revenue, which are recorded by the server itself. */
  const trackLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

  /* ---- Respond or correct. The RIGHT OF REPLY (the developer or anyone named in a report) and the RIGHT OF CORRECTION (anyone).
     Free. No account. The sender confirms by e-mail, a screen checks the message, a clean reply is published beside its finding at once,
     and a correction changes a finding only with evidence, publicly and dated. Nothing here can be bought, and nothing here changes a
     finding by itself. The older /api/dispute and /api/developer-response routes below still work for existing clients. ---- */
  const respondLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 8, message: { ok: false, error: 'Too many submissions. Please try again later.' } });
  const respondReadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 240, message: { ok: false, error: 'Too many requests. Please try again later.' } });

  // ============================================================
  // (The older reply route, kept for existing clients. New submissions use /api/responses, above: one panel, e-mail confirmation, screening.)
  // DEVELOPER RIGHT OF REPLY — Constitution rule 5. Free, unconditional,
  // admin-reviewed before publication (never auto-published — that's
  // what keeps this from becoming a channel for pressure or spam),
  // and always displayed alongside the original finding, never in
  // place of it. A developer cannot use this to alter a finding.
  // ============================================================
  const replyLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 3, message: { ok:false, error:'Too many submissions. Please try again later.' } });
  /* The legacy payment webhook refuses an unsigned request with a 401. Only refusals count against an address (skipSuccessfulRequests), so a flood of
     forged requests is cut off while the provider's own signed deliveries are never limited. */
  const webhookForgeryLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Too many invalid requests.' } });
  Object.assign(c, { reportReadLimiter, quoteLimiter, adminLimiter, checkoutResearchLimiter, disputeLimiter, documentLimiter, replyLimiter, webhookForgeryLimiter, researchLimiter, scopeClassifyLimiter, respondLimiter, respondReadLimiter, trackLimiter });
};
