'use strict';
/**
 * Signed-out visitors: who they are across visits, and the hidden token bucket that decides when the sign-up prompt appears.
 * Design and the alternatives that were weighed: docs/accounts/ANON-ACCESS.md. Nothing here shows a visitor how many tokens are left.
 *
 * A visitor is known two ways, and a request must pass BOTH buckets:
 *   device   a signed cookie (sk_visitor), minted on the first request. Spending is per device, so a household or an office behind one
 *            address does not share a budget.
 *   network  the client address (IPv4 as is, IPv6 cut to its /64), peppered and hashed. It holds more tokens than a device, so a shared
 *            address has room for a few visitors, but a person who clears cookies cannot get a fresh device budget past it.
 * Both keys are hashes: no cookie value and no address is stored.
 */
const crypto = require('crypto');
const S = require('./secrets');

const COOKIE = secure => (secure ? '__Host-sk_visitor' : 'sk_visitor');
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const sign = (pepper, id) => crypto.createHmac('sha256', pepper).update('visitor:' + id).digest('hex').slice(0, 32);

/** The network a client address belongs to: an IPv4 address whole, an IPv6 address as its first four groups (the /64 a home line is given). '' if unknown. */
function networkOf(ip) {
  let s = String(ip == null ? '' : ip).trim().toLowerCase().replace(/%.*$/, '').replace(/^::ffff:/, '');
  if (!s) return '';
  if (!s.includes(':')) return /^\d{1,3}(\.\d{1,3}){3}$/.test(s) ? s : '';
  const [head, tail] = s.split('::');
  const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const groups = s.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  if (groups.length !== 8 || groups.some(g => !/^[0-9a-f]{1,4}$/.test(g))) return '';
  return groups.slice(0, 4).map(g => g.padStart(4, '0')).join(':') + '::/64';
}

function createAnon({ store, cfg, now = () => Date.now() }) {
  const enabled = Boolean(cfg.anonAccess && cfg.enabled);
  const keysFor = (id, req) => {
    const net = networkOf(req && req.ip);
    return {
      device: 'd:' + S.hashIp(cfg.pepper, 'device:' + id),
      network: net ? 'n:' + S.hashIp(cfg.pepper, 'net:' + net) : null,
    };
  };
  const bucketsOf = k => [{ key: k.device, capacity: cfg.anonPerHour }, k.network && { key: k.network, capacity: cfg.anonNetworkPerHour }];

  /** The visitor behind this request: the device in a valid cookie, or a new one (the cookie is set on `res`). Cached on the request. */
  function identify(req, res) {
    if (req.anonVisitor) return req.anonVisitor;
    const raw = S.parseCookies((req.headers && req.headers.cookie) || (req.get && req.get('cookie')) || '')[COOKIE(cfg.secure)] || '';
    const [id, sig] = raw.split('.');
    let visitorId = id, minted = false;
    if (!(ID_RE.test(id || '') && sig && S.sameHash(sig, sign(cfg.pepper, id)))) {
      visitorId = S.b64u(crypto.randomBytes(16)); minted = true;
      if (res && res.append) res.append('Set-Cookie', `${COOKIE(cfg.secure)}=${visitorId}.${sign(cfg.pepper, visitorId)}; Max-Age=${365 * 24 * 3600}; Path=/; HttpOnly; SameSite=Lax${cfg.secure ? '; Secure' : ''}`);
    }
    return (req.anonVisitor = { id: visitorId, minted, ...keysFor(visitorId, req), charged: null });
  }

  /** Spend one token from the device and the network, or find out there is none. A report this device was already let into costs nothing. */
  async function take(req, res, { kind, ref }) {
    const v = identify(req, res);
    if (ref && await store.anonHasGrant(v.device, ref, kind === 'search' ? 'view' : kind)) return { ok: true, free: true };
    const r = await store.anonSpend({ keys: bucketsOf(v), delta: -1, now: new Date(now()) });
    if (!r.ok) return { ok: false };
    v.charged = { kind: kind === 'search' ? 'view' : kind };
    return { ok: true, free: false };
  }

  /** Give the token back (the request failed for a reason that is not the visitor's use of the service). */
  async function refund(req) {
    const v = req.anonVisitor;
    if (!v || !v.charged || v.refunded) return;
    v.refunded = true;
    await store.anonSpend({ keys: bucketsOf(v), delta: 1, now: new Date(now()) });
  }

  /** The visitor has been let into this report: later opens of it cost nothing. Called when a handler has accepted the report as real. */
  async function grant(req, ref) {
    const v = req.anonVisitor;
    if (!v || !v.charged || !ref) return;
    await store.anonGrant(v.device, ref, v.charged.kind, new Date(now()));
  }

  return { enabled, identify, take, refund, grant, networkOf, COOKIE };
}

module.exports = { createAnon, networkOf, COOKIE };
