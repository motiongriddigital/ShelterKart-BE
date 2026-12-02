'use strict';
/** Signed-out visitors: the hidden token bucket, who a visitor is across visits, and the sign-up prompt when the tokens run out. Memory store, no network. */
const assert = require('assert');
const S = require('../accounts/secrets');
const B = require('../accounts/bucket');
const { networkOf } = require('../accounts/anon');
const { createAccounts } = require('../accounts');
const { makeAccountStore } = require('../accounts/store');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

const PEPPER = 'p'.repeat(40), HOUR = 3600e3;
function setup(envOver = {}) {
  const env = { ACCOUNTS_ENABLED: 'on', AUTH_PEPPER: PEPPER, ACCOUNTS_ALLOW_MEMORY: 'true', NODE_ENV: 'test', ACCOUNTS_ANON_ACCESS: 'on', ...envOver };
  const clock = { t: Date.parse('2026-12-02T10:00:00Z') }, tracked = [];
  const store = makeAccountStore(null);
  const A = createAccounts({ env, store, now: () => clock.t, mailConfigured: true, track: (e, req, body) => tracked.push({ e, body }) });
  /* a browser: keeps its cookies between requests, as one visitor on one address */
  const browser = (ip = '9.9.9.9') => {
    const jar = {};
    const send = async (mw, { params = {}, accept = '*/*', status = 200, answer = null } = {}) => {
      const cookie = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
      const req = { ip, params, headers: { cookie, accept }, originalUrl: '/x', get: k => (k === 'cookie' ? cookie : undefined) };
      const out = { code: 200, headers: {}, cookies: [], body: undefined, location: null, passed: false }, fin = [];
      const res = { statusCode: 200, status(c) { this.statusCode = c; out.code = c; return this; }, json(o) { out.body = o; fin.forEach(f => f()); return this; }, redirect(c, u) { out.code = c; out.location = u; return this; },
        append(k, v) { if (k === 'Set-Cookie') { out.cookies.push(v); const [kv] = v.split(';'), i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } return this; },
        getHeader() { return undefined; }, set() { return this; }, on(ev, f) { if (ev === 'finish') fin.push(f); } };
      await new Promise(resolve => { mw(req, res, err => { out.passed = !err; resolve(); }); setTimeout(resolve, 30); });
      if (out.passed && answer) { res.status(202).json(answer); await new Promise(r => setTimeout(r, 15)); }
      if (out.passed && status >= 400) { res.statusCode = status; fin.forEach(f => f()); await new Promise(r => setTimeout(r, 5)); }
      out.req = req; return out;
    };
    return { send, jar };
  };
  return { A, store, clock, tracked, browser, env };
}
const keys = o => Object.keys(o).sort().join(',');

(async () => {
  console.log('the bucket');
  await t('a bucket with no row is full, refills capacity per hour, never above capacity, and a clock that went back refills nothing', () => {
    assert.strictEqual(B.level(null, 4, 0), 4);
    assert.strictEqual(B.level({ tokens: 0, at: 0 }, 4, HOUR / 4), 1);
    assert.strictEqual(B.level({ tokens: 0, at: 0 }, 4, HOUR * 5), 4);
    assert.strictEqual(B.level({ tokens: 2, at: 1000 }, 4, 0), 2);
  });
  await t('spending is all or nothing across buckets: one empty bucket leaves the others untouched', () => {
    const rows = { a: { tokens: 3, at: 0 }, b: { tokens: 0, at: 0 } };
    const r = B.plan([{ key: 'a', capacity: 4 }, { key: 'b', capacity: 4 }], k => rows[k], -1, 0);
    assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.rows.map(x => x.tokens), [3, 0]);
    const g = B.plan([{ key: 'a', capacity: 4 }], k => rows[k], 1, 0);
    assert.strictEqual(g.ok, true); assert.strictEqual(g.rows[0].tokens, 4);
  });
  await t('networks: an IPv4 address whole, IPv6 cut to its /64, mapped IPv4 as IPv4, nonsense as unknown', () => {
    assert.strictEqual(networkOf('203.0.113.7'), '203.0.113.7');
    assert.strictEqual(networkOf('::ffff:203.0.113.7'), '203.0.113.7');
    assert.strictEqual(networkOf('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:0db8:0001:0002::/64');
    assert.strictEqual(networkOf('2001:db8::1'), '2001:0db8:0000:0000::/64');
    assert.strictEqual(networkOf('2001:db8:1:2:ffff::9'), networkOf('2001:db8:1:2:1::1'));
    assert.strictEqual(networkOf('not an address'), ''); assert.strictEqual(networkOf(''), '');
  });

  console.log('the visitor cookie');
  await t('the first request mints a signed, HttpOnly cookie; the next reuses it', async () => {
    const { A, browser } = setup(), b = browser();
    const one = await b.send(A.meterView, { params: { ref: 'SK-AAAAAAAAAAAA' } });
    assert(one.passed && one.cookies.length === 1 && /^sk_visitor=[A-Za-z0-9_-]{22}\.[0-9a-f]{32};/.test(one.cookies[0]) && /HttpOnly/.test(one.cookies[0]) && /SameSite=Lax/.test(one.cookies[0]));
    const two = await b.send(A.meterView, { params: { ref: 'SK-AAAAAAAAAAAA' } });
    assert(two.cookies.length === 0, 'a known visitor is not given a new cookie');
  });
  await t('in production the cookie is __Host- and Secure', async () => {
    const { A, browser } = setup({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://x.test', ACCOUNTS_CSRF: 'off' }), b = browser();
    const one = await b.send(A.meterView, { params: { ref: 'SK-AAAAAAAAAAAA' } });
    assert(/^__Host-sk_visitor=/.test(one.cookies[0]) && /; Secure/.test(one.cookies[0]));
  });
  await t('a tampered or foreign cookie is not believed: the visitor gets a new identity', async () => {
    const { A, browser } = setup(), b = browser();
    await b.send(A.meterView, { params: { ref: 'SK-AAAAAAAAAAAA' } });
    const good = b.jar.sk_visitor; b.jar.sk_visitor = good.slice(0, 22) + '.' + '0'.repeat(32);
    const r = await b.send(A.meterView, { params: { ref: 'SK-AAAAAAAAAAAA' } });
    assert(r.cookies.length === 1 && r.cookies[0].split(';')[0] !== 'sk_visitor=' + good);
  });

  console.log('the wall');
  await t('a signed-out visitor passes until the tokens run out, then gets the sign-up prompt, which shows no count', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '3' }), b = browser(), seen = [];
    for (let i = 0; i < 5; i++) seen.push(await b.send(A.meterView, { params: { ref: 'SK-BBBBBBBBBBB' + i } }));
    assert.deepStrictEqual(seen.map(x => x.passed), [true, true, true, false, false]);
    const blocked = seen[3];
    assert.strictEqual(blocked.code, 401); assert.deepStrictEqual(blocked.body, { ok: false, code: 'auth_required', error: 'Sign in to continue.', reason: 'free_limit' });
    for (const x of seen) assert(!Object.keys(x.body || {}).some(k => /token|left|remaining|retry|limit$/i.test(k)) && !/\d/.test(JSON.stringify(x.body || {})));
  });
  await t('a token comes back with time: after capacity/hour of waiting, one more request passes', async () => {
    const { A, browser, clock } = setup({ ANON_TOKENS_PER_HOUR: '3' }), b = browser();
    for (let i = 0; i < 3; i++) await b.send(A.meterView, { params: { ref: 'SK-CCCCCCCCCC0' + i } });
    assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-CCCCCCCCCC09' } })).passed, false);
    clock.t += HOUR / 3 - 1000; assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-CCCCCCCCCC09' } })).passed, false);
    clock.t += 2000; assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-CCCCCCCCCC09' } })).passed, true);
  });
  await t('clearing cookies does not reset the budget: fresh devices on one address share the network bucket', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '4', ANON_NETWORK_TOKENS_PER_HOUR: '12' });
    let passed = 0;
    for (let i = 0; i < 30; i++) { const fresh = browser('7.7.7.7'); if ((await fresh.send(A.meterView, { params: { ref: 'SK-DDDDDDDDDD' + String(i).padStart(2, '0') } })).passed) passed++; }
    assert.strictEqual(passed, 12);
  });
  await t('a different address and device is a different visitor', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '2' }), x = browser('1.2.3.4'), y = browser('5.6.7.8');
    for (let i = 0; i < 3; i++) await x.send(A.meterView, { params: { ref: 'SK-EEEEEEEEEE0' + i } });
    assert.strictEqual((await x.send(A.meterView, { params: { ref: 'SK-EEEEEEEEEE09' } })).passed, false);
    assert.strictEqual((await y.send(A.meterView, { params: { ref: 'SK-EEEEEEEEEE09' } })).passed, true);
  });
  await t('on a shared address one device cannot spend the whole network budget', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '2', ANON_NETWORK_TOKENS_PER_HOUR: '6' }), a = browser('4.4.4.4'), b = browser('4.4.4.4');
    for (let i = 0; i < 5; i++) await a.send(A.meterView, { params: { ref: 'SK-FFFFFFFFFF0' + i } });
    assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-FFFFFFFFFF09' } })).passed, true);
  });
  await t('a signed-in visitor is never metered, and a banned address is refused either way', async () => {
    const { A, browser, store, clock } = setup({ ANON_TOKENS_PER_HOUR: '1' }), b = browser();
    const u = await store.createUser({ email: 'a@example.com', language: 'en', country: 'IN', termsVersion: 'x', privacyVersion: 'x', now: new Date(clock.t) });
    const token = S.newToken(); await store.createSession({ tokenHash: S.hashToken(token), userId: u.id, expiresAt: new Date(clock.t + 86400000), ipHash: null, userAgent: 'x', now: new Date(clock.t) });
    b.jar.sk_session = token;
    for (let i = 0; i < 6; i++) assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-GGGGGGGGGG0' + i } })).passed, true);
    await store.addBan({ kind: 'ip', target: '8.8.8.8', reason: 'test', expiresAt: null, by: 't' });
    clock.t += 31000;
    const banned = browser('8.8.8.8'); const r = await banned.send(A.meterView, { params: { ref: 'SK-GGGGGGGGGG09' } });
    assert.strictEqual(r.code, 403); assert.strictEqual(r.body.code, 'ip_banned');
  });

  console.log('what a token buys');
  await t('a search costs one token and lets the visitor into that report for free; another report costs another', async () => {
    const { A, browser, store } = setup({ ANON_TOKENS_PER_HOUR: '3' }), b = browser();
    const start = await b.send(A.guardStart); assert(start.passed);
    A.touch(start.req, 'SK-HHHHHHHHHHH1'); await new Promise(r => setTimeout(r, 10));
    for (let i = 0; i < 6; i++) assert((await b.send(A.meterView, { params: { ref: 'SK-HHHHHHHHHHH1' } })).passed, 'own report stays open');
    assert([...store._buckets.values()].some(v => Math.round(v.tokens) === 2), 'only one token was spent');
    assert((await b.send(A.meterView, { params: { ref: 'SK-HHHHHHHHHHH2' } })).passed);
    assert((await b.send(A.meterView, { params: { ref: 'SK-HHHHHHHHHHH3' } })).passed);
    assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-HHHHHHHHHHH4' } })).passed, false);
  });
  await t('the report a search answers with is the visitor\'s before the answer leaves: the very next request for it is free, with no touch in between', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '2' }), b = browser();
    const start = await b.send(A.guardStart, { answer: { ok: true, ref: 'SK-NNNNNNNNNNN1' } }); assert(start.passed);
    for (let i = 0; i < 8; i++) assert((await b.send(A.meterView, { params: { ref: 'SK-NNNNNNNNNNN1' } })).passed, 'poll ' + i);
    assert((await b.send(A.guardStart, { answer: { ok: true, ref: 'SK-NNNNNNNNNNN2' } })).passed);
    assert.strictEqual((await b.send(A.guardStart)).passed, false, 'two searches used the two tokens, the polling used none');
  });
  await t('a first view is granted at once, so a second request for the same report does not spend again', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '2' }), b = browser();
    assert((await b.send(A.meterView, { params: { ref: 'SK-OOOOOOOOOOO1' } })).passed);
    for (let i = 0; i < 5; i++) assert((await b.send(A.meterView, { params: { ref: 'SK-OOOOOOOOOOO1' } })).passed);
    assert((await b.send(A.meterView, { params: { ref: 'SK-OOOOOOOOOOO2' } })).passed);
    assert.strictEqual((await b.send(A.meterView, { params: { ref: 'SK-OOOOOOOOOOO3' } })).passed, false);
  });
  await t('a request that fails gives its token back', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '2' }), b = browser();
    for (let i = 0; i < 6; i++) assert((await b.send(A.guardStart, { status: 400 })).passed, 'a failing search never uses up the visitor');
    assert((await b.send(A.guardStart)).passed && (await b.send(A.guardStart)).passed);
    assert.strictEqual((await b.send(A.guardStart)).passed, false);
  });
  await t('the report page sends an out-of-tokens visitor to sign in and remembers where they were going', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '1' }), b = browser();
    assert((await b.send(A.guardPage, { params: { ref: 'SK-IIIIIIIIIII1' } })).passed);
    const r = await b.send(A.guardPage, { params: { ref: 'SK-IIIIIIIIIII2' } });
    assert.strictEqual(r.code, 302); assert.strictEqual(r.location, '/signin?next=%2Fx');
  });
  await t('the free PDF is the sign-up moment by default (ANON_PDF=signup), whatever the tokens', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '50' }), b = browser();
    const r = await b.send(A.meterPdf, { params: { ref: 'SK-JJJJJJJJJJJ1' } });
    assert.strictEqual(r.code, 401); assert.strictEqual(r.body.reason, 'pdf_signup'); assert.strictEqual(r.body.code, 'auth_required');
    const nav = await b.send(A.meterPdf, { params: { ref: 'SK-JJJJJJJJJJJ1' }, accept: 'text/html,application/xhtml+xml' });
    assert.strictEqual(nav.code, 302); assert.strictEqual(nav.location, '/signin?next=%2Fr%2FSK-JJJJJJJJJJJ1');
  });
  await t('with ANON_PDF=metered a PDF costs a token, once per report', async () => {
    const { A, browser } = setup({ ANON_TOKENS_PER_HOUR: '2', ANON_PDF: 'metered' }), b = browser();
    const one = await b.send(A.meterPdf, { params: { ref: 'SK-KKKKKKKKKKK1' } }); assert(one.passed);
    A.touch(one.req, 'SK-KKKKKKKKKKK1'); await new Promise(r => setTimeout(r, 10));
    assert((await b.send(A.meterPdf, { params: { ref: 'SK-KKKKKKKKKKK1' } })).passed, 'the same report again is free');
    assert((await b.send(A.meterPdf, { params: { ref: 'SK-KKKKKKKKKKK2' } })).passed);
    assert.strictEqual((await b.send(A.meterPdf, { params: { ref: 'SK-KKKKKKKKKKK3' } })).passed, false);
  });
  await t('every refusal is recorded for the admin without the visitor, address or count', async () => {
    const { A, browser, tracked } = setup({ ANON_TOKENS_PER_HOUR: '1' }), b = browser();
    await b.send(A.meterView, { params: { ref: 'SK-LLLLLLLLLLL1' } }); await b.send(A.meterView, { params: { ref: 'SK-LLLLLLLLLLL2' } });
    assert.deepStrictEqual(tracked.map(x => x.e), ['anon_limit']); assert.deepStrictEqual(tracked[0].body, { kind: 'view', reason: 'free_limit' });
  });

  console.log('off means as before');
  await t('with ACCOUNTS_ANON_ACCESS off the guards are the old ones and nothing is spent', async () => {
    const { A, browser, store } = setup({ ACCOUNTS_ANON_ACCESS: 'off' }), b = browser();
    const v = await b.send(A.meterView, { params: { ref: 'SK-MMMMMMMMMMM1' } });
    assert.strictEqual(v.code, 401); assert.deepStrictEqual(v.body, { ok: false, code: 'auth_required', error: 'Sign in to continue.' });
    const p = await b.send(A.guardPage, { params: { ref: 'SK-MMMMMMMMMMM1' } }); assert.strictEqual(p.code, 302);
    assert((await b.send(A.meterPdf, { params: { ref: 'SK-MMMMMMMMMMM1' } })).passed, 'the free PDF stays open as before');
    assert((await b.send(A.guardStart)).passed, 'a search is open as before (ACCOUNTS_SEARCH_GATE=view)');
    assert.strictEqual(store._buckets.size, 0); assert.strictEqual(b.jar.sk_visitor, undefined);
  });
  await t('cleaning up drops buckets idle for two hours and grants older than thirty days, and keeps the rest', async () => {
    const { store, clock } = setup(); const now = new Date(clock.t);
    await store.anonSpend({ keys: [{ key: 'old', capacity: 4 }], delta: -1, now: new Date(clock.t - 3 * HOUR) });
    await store.anonSpend({ keys: [{ key: 'new', capacity: 4 }], delta: -1, now });
    await store.anonGrant('d', 'r-old', 'view', new Date(clock.t - 31 * 86400000)); await store.anonGrant('d', 'r-new', 'view', now);
    await store.purge(now);
    assert.deepStrictEqual([...store._buckets.keys()], ['new']); assert.strictEqual(await store.anonHasGrant('d', 'r-old', 'view'), false); assert.strictEqual(await store.anonHasGrant('d', 'r-new', 'view'), true);
  });

  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
