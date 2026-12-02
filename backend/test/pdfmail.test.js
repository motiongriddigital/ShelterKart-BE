'use strict';
/** The PDF by e-mail: the switch, the fixed message, the daily limits, and the provider-agnostic mail interface with its development stub. No network. */
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const M = require('../engine/pdfMail');
const D = require('../engine/delivery');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const att = { filename: 'Dev_2026-12-02_ABC123.pdf', content: Buffer.from('%PDF-1.4 hello').toString('base64') };

(async () => {
  console.log('the switch and the message');
  await t('PDF_DELIVERY is download unless it says email', () => {
    assert.strictEqual(M.mode({}), 'download'); assert.strictEqual(M.mode({ PDF_DELIVERY: 'EMAIL' }), 'email'); assert.strictEqual(M.mode({ PDF_DELIVERY: 'yes' }), 'download');
  });
  await t('the message names the project and the report, attaches (never links) the PDF, and escapes the project in the html', () => {
    const m = M.messageOf({ project: '<b>Evil</b> & Co', kind: 'full', link: 'https://x.test/r/SK-AAAAAAAAAAAA' });
    assert(/attached/.test(m.text) && m.text.includes('https://x.test/r/SK-AAAAAAAAAAAA') && !/\.pdf/i.test(m.text) && /full report/.test(m.subject));
    assert(!m.html.includes('<b>Evil</b>') && m.html.includes('&lt;b&gt;Evil&lt;/b&gt; &amp; Co'));
    assert(/free preview/.test(M.messageOf({ project: 'P', kind: 'preview', link: 'l' }).subject));
  });
  await t('masking keeps one letter and the domain', () => assert.strictEqual(M.maskTo('reader@example.com'), 'r***@example.com'));

  console.log('the limits');
  await t('an address gets three a day, however many people ask', () => {
    const L = M.createLimiter({ env: {} }), who = id => ({ recipient: 'Target@Example.com', userId: id, own: true });
    assert(L.reserve(who('u1')).ok && L.reserve(who('u2')).ok && L.reserve(who('u3')).ok);
    const r = L.reserve(who('u4')); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, 'recipient');
  });
  await t('a person gets ten a day to their own address and three to anyone else', () => {
    const L = M.createLimiter({ env: {} });
    for (let i = 0; i < 3; i++) assert(L.reserve({ recipient: 'o' + i + '@x.test', userId: 'u', own: false }).ok);
    assert.strictEqual(L.reserve({ recipient: 'o9@x.test', userId: 'u', own: false }).reason, 'other');
    let own = 3; for (let i = 0; i < 7; i++) { assert(L.reserve({ recipient: 'me' + i + '@x.test', userId: 'u', own: true }).ok); own++; }
    assert.strictEqual(L.reserve({ recipient: 'me9@x.test', userId: 'u', own: true }).reason, 'user');
  });
  await t('a failed send gives its slot back, and the next day starts at zero', () => {
    const clock = { t: Date.parse('2026-12-02T10:00:00Z') }, L = M.createLimiter({ env: {}, now: () => clock.t });
    const a = L.reserve({ recipient: 'a@x.test' }); a.release(); a.release();
    for (let i = 0; i < 3; i++) assert(L.reserve({ recipient: 'a@x.test' }).ok);
    assert.strictEqual(L.reserve({ recipient: 'a@x.test' }).ok, false);
    clock.t += 86400000; assert(L.reserve({ recipient: 'a@x.test' }).ok);
  });
  await t('the limits are settings, with sane bounds', () => {
    assert.deepStrictEqual(M.limitsOf({ PDF_EMAIL_PER_RECIPIENT_DAY: '5', PDF_EMAIL_MAX_BYTES: '5' }), { perRecipient: 5, perUser: 10, otherPerUser: 3, maxBytes: 8000000 });
  });

  console.log('the mail interface and its development stub');
  await t('with no setting there is no provider; the console stub only when asked for, and never in production', () => {
    assert.strictEqual(D.emailProvider({}), null);
    assert.strictEqual(D.emailProvider({ DELIVERY_EMAIL_PROVIDER: 'console' }), 'console');
    assert.strictEqual(D.emailProvider({ DELIVERY_EMAIL_PROVIDER: 'console', NODE_ENV: 'production' }), null);
    assert.strictEqual(D.emailProvider({ RESEND_API_KEY: 'k', DELIVERY_FROM: 'a <a@b.test>' }), 'resend');
  });
  await t('the stub sends nothing: it records the message, keeps the attachment size, and prints one line with the address masked', async () => {
    const lines = [], log = console.log; console.log = (...a) => { lines.push(a.join(' ')); };
    try { const ok = await D.sendEmail({ DELIVERY_EMAIL_PROVIDER: 'console' }, { to: 'reader@example.com', subject: 'S', text: 'T', html: '<p>T</p>', attachment: att }, () => { throw new Error('the stub must not use the network'); }); assert.strictEqual(ok, true); }
    finally { console.log = log; }
    const last = D.OUTBOX[D.OUTBOX.length - 1];
    assert.strictEqual(last.to, 'reader@example.com'); assert.strictEqual(last.attachment.bytes, 14);
    assert(lines.some(l => /\[mail:console\].*to=r\*\*\*@example\.com.*attachment=Dev_2026-12-02_ABC123\.pdf \(14 bytes\)/.test(l)));
    assert(!lines.join('\n').includes('reader@example.com'), 'the full address is never printed');
  });
  await t('MAIL_OUTBOX_DIR keeps the message and the PDF as files', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skmail-')), log = console.log; console.log = () => {};
    try { await D.sendEmail({ DELIVERY_EMAIL_PROVIDER: 'console', MAIL_OUTBOX_DIR: dir }, { to: 'a@b.test', subject: 'S', text: 'T', attachment: att }); } finally { console.log = log; }
    const files = fs.readdirSync(dir); assert.strictEqual(files.length, 2);
    assert(Buffer.from(fs.readFileSync(path.join(dir, files.find(f => f.endsWith('.pdf'))))).slice(0, 4).toString() === '%PDF');
  });
  await t('every real provider carries the attachment in its own format', async () => {
    const seen = {}, fake = name => async (url, o) => { seen[name] = { url, body: JSON.parse(o.body) }; return { ok: true, status: 200, json: async () => ({}) }; };
    await D.sendEmail({ RESEND_API_KEY: 'k', DELIVERY_FROM: 'S <a@b.test>' }, { to: 'x@y.test', subject: 'S', text: 'T', attachment: att }, fake('resend'));
    await D.sendEmail({ POSTMARK_SERVER_TOKEN: 'k', DELIVERY_FROM: 'S <a@b.test>' }, { to: 'x@y.test', subject: 'S', text: 'T', attachment: att }, fake('postmark'));
    await D.sendEmail({ BREVO_API_KEY: 'k', DELIVERY_FROM: 'S <a@b.test>' }, { to: 'x@y.test', subject: 'S', text: 'T', attachment: att }, fake('brevo'));
    assert.strictEqual(seen.resend.body.attachments[0].filename, att.filename);
    assert.strictEqual(seen.postmark.body.Attachments[0].Name, att.filename);
    assert.strictEqual(seen.brevo.body.attachment[0].name, att.filename);
  });
  await t('a provider that fails makes sendEmail answer false, never throw', async () => {
    const ok = await D.sendEmail({ RESEND_API_KEY: 'k', DELIVERY_FROM: 'a@b.test' }, { to: 'x@y.test', subject: 'S', text: 'T' }, async () => ({ ok: false, status: 500, json: async () => ({}) }));
    assert.strictEqual(ok, false);
  });
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
