#!/usr/bin/env node
'use strict';
/**
 * Smoke test the admin panel's reads on a REAL server: sign in as the admin and call every GET /api/admin/* route.
 * Run it after a deploy, and in CI against the real database.
 *
 *   ADMIN_USERNAME=... ADMIN_PASSWORD=... node tools/smoke_admin.js https://api.example.com
 *
 * The route list comes from backend/test/fixtures/routes.accounts.json (kept current by test/routes.test.js), so a new
 * admin route is covered without editing this file. The server needs ACCOUNTS_ENABLED=on and DATABASE_URL. Reads only.
 * A route with a :id or :ref takes one from its list; with nothing to read, a made-up one must be refused cleanly.
 */
const path = require('path');

const ID_SOURCES = {
  '/api/admin/reports/:ref': { list: '/api/admin/reports', pick: j => j.reports && j.reports[0] && j.reports[0].ref, none: 'SK-AAAAAAAAAAAA' },
  '/api/admin/users/:id': { list: '/api/admin/users', pick: j => j.users && j.users[0] && j.users[0].id, none: '00000000-0000-4000-8000-000000000000' },
  '/api/admin/errors/:id': { list: '/api/admin/errors', pick: j => j.errors && j.errors[0] && j.errors[0].id, none: '999999999' },
};
/* Investigations started from the admin panel live in memory, so a fresh server has none. */
const NONE = '00000000-0000-4000-8000-000000000000';

const adminRoutes = (fixture = require(path.join(__dirname, '..', 'backend', 'test', 'fixtures', 'routes.accounts.json'))) =>
  [...new Set(fixture.filter(r => String(r.method).toLowerCase() === 'get' && String(r.path).startsWith('/api/admin/')).map(r => r.path))];

async function run(base, { env = process.env, fetchImpl = globalThis.fetch, routes = adminRoutes() } = {}) {
  const checks = [];
  const ok = (label, pass, detail = '') => checks.push({ label, pass: Boolean(pass), detail });
  const user = env.ADMIN_USERNAME, pass = env.ADMIN_PASSWORD;
  if (!user || !pass) { ok('ADMIN_USERNAME and ADMIN_PASSWORD are set', false); return checks; }
  const url = new URL(base);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    ok('the admin password is only sent over https (or to this machine)', false, base); return checks;
  }
  const auth = 'Basic ' + Buffer.from(user + ':' + pass).toString('base64');
  const get = async (p, headers) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000);
    try {
      const r = await fetchImpl(base + p, { headers, redirect: 'manual', signal: stop.signal });
      const type = r.headers.get('content-type') || '';
      if (type.includes('text/event-stream')) { stop.abort(); return { status: r.status, type, json: null }; }
      const text = await r.text(); let json = null;
      if (type.includes('json')) { try { json = JSON.parse(text); } catch { json = null; } }
      return { status: r.status, type, json };
    } catch (e) { return { status: 0, type: '', json: null, error: String((e && e.message) || e) }; }
    finally { clearTimeout(timer); }
  };

  const anon = await get('/api/admin/users', {});
  ok('a visitor with no password is refused (401)', anon.status === 401, `status ${anon.status}`);
  const signedIn = await get('/api/admin/users', { authorization: auth });
  ok('the admin signs in', signedIn.status === 200, `status ${signedIn.status}${signedIn.error ? ' ' + signedIn.error : ''}`);
  // Stop here: every refused call counts against the admin sign-in limit.
  if (signedIn.status !== 200) return checks;

  for (const route of routes) {
    let target = route, real = true;
    if (route.includes(':')) {
      const src = ID_SOURCES[route];
      let id = null;
      if (src) { const list = await get(src.list, { authorization: auth }); id = list.json && src.pick(list.json); }
      real = id !== null && id !== undefined && id !== false;
      target = route.replace(/:[a-z]+/i, encodeURIComponent(String(real ? id : src ? src.none : NONE)));
    }
    const r = await get(target, { authorization: auth });
    if (real) {
      const good = r.status === 200 && (!r.type.includes('json') || (r.json !== null && r.json.ok !== false));
      ok(`GET ${route}`, good, `status ${r.status}${r.json && r.json.error ? ' ' + r.json.error : ''}${r.error ? ' ' + r.error : ''}`);
    } else {
      ok(`GET ${route} (nothing to read yet: a made-up one answers 404)`, r.status === 404, `status ${r.status}`);
    }
  }
  return checks;
}

if (require.main === module) {
  const base = (process.argv[2] || process.env.SMOKE_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  run(base).then(checks => {
    for (const c of checks) console.log((c.pass ? '  ok   ' : '  FAIL ') + c.label + (c.pass || !c.detail ? '' : `  [${c.detail}]`));
    const failed = checks.filter(c => !c.pass).length;
    console.log(failed ? `\n${failed} FAILED of ${checks.length}` : `\nall ${checks.length} passing against ${base}`);
    process.exit(failed ? 1 : 0);
  }).catch(e => { console.error(e); process.exit(1); });
}

module.exports = { run, adminRoutes };
