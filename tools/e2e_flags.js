#!/usr/bin/env node
'use strict';
/**
 * End to end with every new feature switched on, against a REAL server process and a REAL Postgres (nothing mocked but the AI engine, by tools/e2e/ai-stub.js):
 *   DATABASE_URL=postgres://postgres:pw@localhost:5432/scratch node tools/e2e_flags.js
 * It WIPES the database it is given (so every run starts clean) and refuses anything that is not on this machine.
 * Flags: ACCOUNTS_ANON_ACCESS, SEARCH_SCOPE, SOURCE_LADDER, PDF_DELIVERY=email with the console mail stub. docs/STAGING-FLAGS.md lists them for a real staging.
 * Runs the migrations, starts the server, walks one signed-out visitor through search, results, the sign-up prompt for the PDF, the token wall, sign-in and the e-mailed PDF.
 */
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), PORT = process.env.E2E_PORT || '4555', BASE = 'http://127.0.0.1:' + PORT;
const DB = process.env.DATABASE_URL; if (!DB) { console.error('set DATABASE_URL to a scratch database'); process.exit(2); }
if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(DB).hostname)) { console.error('refusing: this script wipes the database it is given, and only a database on this machine is accepted'); process.exit(2); }
let failed = 0; const ok = (l, c, extra) => { if (!c) failed++; console.log((c ? '  ok   ' : '  FAIL ') + l + (!c && extra ? '  ' + extra : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function browser() {
  const jar = {};
  return { jar, async call(method, p, body, headers = {}) {
    const cookie = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Accept: headers.accept || 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie ? r.headers.getSetCookie() : []) { const [kv] = c.split(';'), i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    let json = null; const buf = Buffer.from(await r.arrayBuffer()); try { json = JSON.parse(buf.toString('utf8')); } catch { /* not json */ }
    return { status: r.status, json, location: r.headers.get('location'), cookies: r.headers.getSetCookie ? r.headers.getSetCookie() : [] };
  } };
}

(async () => {
  const outbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-e2e-mail-')), jobs = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-e2e-jobs-'));
  const env = { ...process.env, NODE_ENV: 'development', PORT, DATABASE_URL: DB, ACCOUNTS_ENABLED: 'on', ACCOUNTS_DEV_ECHO: 'on', AUTH_PEPPER: 'e2e-pepper-'.repeat(4), ACCOUNTS_CSRF: 'off',
    ACCOUNTS_ANON_ACCESS: 'on', ANON_TOKENS_PER_HOUR: '3', ANON_NETWORK_TOKENS_PER_HOUR: '12', ANON_PDF: 'signup',
    SEARCH_SCOPE: 'on', SCOPE_CLASSIFIER: 'off', SOURCE_LADDER: 'on', PDF_DELIVERY: 'email', DELIVERY_EMAIL_PROVIDER: 'console', MAIL_OUTBOX_DIR: outbox,
    ANTHROPIC_API_KEY: 'k', AI_PERSONAL_DATA_ENGINES: 'anthropic', PAYMENTS_ENABLED: 'true', ACCESS_TOKEN_SECRET: 'tok-secret', RAZORPAY_KEY_ID: 'rzp_test_id', RAZORPAY_KEY_SECRET: 'key_secret', PAYMENT_WEBHOOK_SECRET: 'whsec', GSTIN: '27ABCDE1234F1Z5',
    PDF_AUTO: 'on', INVESTIGATE_CONCURRENCY: '10', PDF_DIR: path.join(jobs, 'pdfs'), LIVE_JOBS_DIR: jobs, ADMIN_USERNAME: 'a', ADMIN_PASSWORD: 'b', BOT_GUARD: 'off', PUBLIC_BASE_URL: 'http://127.0.0.1:' + PORT };
  console.log('migrating the database');
  const { Client } = require(path.join(ROOT, 'backend/node_modules/pg')), { migrate } = require('./migrate');
  const db = new Client({ connectionString: DB }); await db.connect(); await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'); await migrate(db);
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'e2e/ai-stub.js'), path.join(ROOT, 'backend/server.js')], { env, cwd: path.join(ROOT, 'backend'), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  const stop = async () => { srv.kill('SIGTERM'); await sleep(300); };
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/markets')).status === 200) break; } catch { /* not up yet */ } await sleep(500); }
    const v = browser();
    console.log('a signed-out visitor, everything on');
    const junk = await v.call('POST', '/api/investigate', { query: 'potato chips manufacturer', country: 'IN', market: 'India' });
    ok('an off-topic search is refused (422 out_of_scope) before anything is spent', junk.status === 422 && junk.json.code === 'out_of_scope');
    const s1 = await v.call('POST', '/api/investigate', { query: 'Hubtown Celeste', country: 'IN', market: 'India' });
    ok('a real search starts without an account', s1.status === 202 && /^SK-[A-Z0-9]{12}$/.test(String(s1.json && s1.json.ref)), JSON.stringify(s1.json));
    ok('the visitor was given the signed visitor cookie', Boolean(v.jar.sk_visitor) && s1.cookies.some(c => /sk_visitor=.*HttpOnly/i.test(c)));
    const ref = s1.json.ref; let rep;
    for (let i = 0; i < 120; i++) { rep = await v.call('GET', '/api/report/' + ref); if (rep.json && rep.json.ready) break; await sleep(500); }
    ok('the results open for the searcher, no sign-in', rep.status === 200 && rep.json.ready === true, rep.status + ' ' + JSON.stringify(rep.json).slice(0, 120));
    ok('the report offers e-mail delivery and no download address', rep.json.pdf && rep.json.pdf.delivery === 'email' && !('url' in rep.json.pdf));
    const dl = await v.call('GET', '/r/' + ref + '/preview.pdf');
    ok('asking for the PDF is the sign-up moment (401 pdf_signup)', dl.status === 401 && dl.json.reason === 'pdf_signup');
    const em = await v.call('POST', '/api/report/' + ref + '/email-pdf', { email: 'reader@example.com' });
    ok('so is asking for it by e-mail', em.status === 401 && em.json.code === 'auth_required' && fs.readdirSync(outbox).length === 0);
    const s2 = await v.call('POST', '/api/investigate', { query: 'Godrej Emerald Thane', country: 'IN', market: 'India' }), s3 = await v.call('POST', '/api/investigate', { query: 'Rustomjee Urbania', country: 'IN', market: 'India' });
    const s4 = await v.call('POST', '/api/investigate', { query: 'Lodha Palava', country: 'IN', market: 'India' });
    ok('three real searches in an hour are let through; the junk one cost nothing', s2.status === 202 && s3.status === 202, JSON.stringify([s2.status, s2.json, s3.status, s3.json]));
    ok('the fourth gets the sign-up prompt, with no count in it', s4.status === 401 && s4.json.reason === 'free_limit' && !/\d/.test(JSON.stringify(s4.json)));
    ok('the first search stays open', (await v.call('GET', '/api/report/' + ref)).status === 200);
    ok('a report they did not search for needs a token they no longer have', (await v.call('GET', '/api/report/SK-ZZZZZZZZZZZZ')).json.reason === 'free_limit');
    const rows = (await db.query(`SELECT key FROM anon_buckets`)).rows.map(r => r.key);
    ok('the buckets are in Postgres under hashed keys (a device and a network), no cookie value and no address', rows.length === 2 && rows.every(k => /^[dn]:[0-9a-f]{32}$/.test(k)) && !rows.some(k => k.includes('127.0.0.1')));
    const clear = browser(); const s5 = await clear.call('POST', '/api/investigate', { query: 'Brigade Utopia', country: 'IN', market: 'India' });
    ok('clearing cookies gives a fresh device bucket, but the network bucket still counts (this one is let through: 4 of 12 used)', s5.status === 202);

    console.log('signing in and getting the PDF by e-mail');
    const email = 'e2e-' + Date.now() + '@example.com', rc = await v.call('POST', '/api/auth/request-code', { email, termsAccepted: true });
    const vc = await v.call('POST', '/api/auth/verify-code', { email, code: rc.json && rc.json.devCode });
    ok('the e-mailed code signs the visitor in', rc.status === 202 && vc.status === 200 && Boolean(v.jar.sk_session), JSON.stringify(vc.json).slice(0, 100));
    ok('a signed-in reader is not metered any more (another search is let through)', (await v.call('POST', '/api/investigate', { query: 'Sunteck Beach Residences', country: 'IN', market: 'India' })).status === 202);
    const dl2 = await v.call('GET', '/r/' + ref + '/preview.pdf');
    ok('the download is closed for everyone (410 pdf_by_email)', dl2.status === 410 && dl2.json.code === 'pdf_by_email');
    const sent = await v.call('POST', '/api/report/' + ref + '/email-pdf', {});
    ok('"e-mail me the PDF" with no address goes to the reader\'s own address, answered with the address masked', sent.status === 200 && sent.json.sent === true && /^e\*\*\*@example\.com$/.test(sent.json.to), JSON.stringify(sent.json));
    const files = fs.readdirSync(outbox), msgs = files.filter(f => f.endsWith('.json')).map(f => ({ f, j: JSON.parse(fs.readFileSync(path.join(outbox, f), 'utf8')) })), pm = msgs.find(m => /\(PDF\)/.test(m.j.subject)), pdf = files.find(f => f.endsWith('.pdf'));
    ok('the console mail stub kept the sign-in code mail and one PDF mail with its attachment', msgs.length === 2 && Boolean(pm) && Boolean(pdf));
    ok('the attachment is a real PDF', pdf && fs.readFileSync(path.join(outbox, pdf)).slice(0, 4).toString() === '%PDF' && fs.statSync(path.join(outbox, pdf)).size > 2000);
    ok('the PDF mail is addressed to the reader and carries no PDF link', pm && pm.j.to === email && !/\/pdf/.test(pm.j.text));
  } finally { await stop(); await db.end(); if (failed) console.log('\nserver log tail:\n' + log.split('\n').slice(-25).join('\n')); }
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall passing'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
