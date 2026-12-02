'use strict';
/**
 * ShelterKart: the report PDF by e-mail instead of a download.
 * PDF_DELIVERY=email: the two PDF download routes answer 410 pdf_by_email and the report offers "e-mail me the PDF" instead
 * (POST /api/report/:ref/email-pdf). Default `download`: nothing changes. The mail goes through engine/delivery.js, the one provider-agnostic
 * mail interface (Resend, Postmark, Brevo, or the console stub for development); no provider is chosen here.
 *
 * The route can be asked to mail a PDF to any address, so it is limited like a relay would be: per recipient per day, per signed-in person
 * per day, and fewer again when the address is not the person's own. The message text is fixed (nobody can put words of their own in it).
 * Counters are in memory, one process, and use a hash of the address; a restart forgets them (a database counter is the next step if mail volume warrants it).
 */
const crypto = require('crypto');

const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.floor(n) : d; };
const mode = (env = process.env) => (String(env.PDF_DELIVERY || 'download').toLowerCase() === 'email' ? 'email' : 'download');
const maskTo = to => String(to).replace(/^(.).*(@.*)$/, '$1***$2');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function limitsOf(env = process.env) {
  return {
    perRecipient: num(env.PDF_EMAIL_PER_RECIPIENT_DAY, 3, 1, 50),
    perUser: num(env.PDF_EMAIL_PER_USER_DAY, 10, 1, 200),
    otherPerUser: num(env.PDF_EMAIL_OTHER_PER_USER_DAY, 3, 1, 50),
    maxBytes: num(env.PDF_EMAIL_MAX_BYTES, 8000000, 100000, 40000000),
  };
}

/** The message: fixed words, the project name and the report address. The PDF travels as the attachment, never as a link. */
function messageOf({ project, kind, link }) {
  const what = kind === 'full' ? 'full report' : 'free preview';
  const subject = `Your ShelterKart ${what} (PDF): ${String(project).slice(0, 80)}`;
  const text = `The PDF of your ShelterKart ${what} on ${project} is attached to this e-mail.\n\nYou can also read it online: ${link}\n\nShelterKart gives research, not advice. If you did not ask for this e-mail, you can ignore it: nobody else can see your address from it.\n`;
  const html = `<p>The PDF of your ShelterKart ${what} on <b>${esc(project)}</b> is attached to this e-mail.</p><p>You can also <a href="${esc(link)}">read it online</a>.</p><p style="color:#52657F;font-size:13px">ShelterKart gives research, not advice. If you did not ask for this e-mail, you can ignore it: nobody else can see your address from it.</p>`;
  return { subject, text, html };
}

/** Daily counters. reserve() checks and takes in one step; release() gives back what a failed send took. */
function createLimiter({ env = process.env, now = () => Date.now() } = {}) {
  const L = limitsOf(env), counts = new Map();
  const day = () => new Date(now()).toISOString().slice(0, 10);
  const key = (kind, id) => `${kind}:${day()}:${crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 24)}`;
  const get = k => counts.get(k) || 0;
  function reserve({ recipient, userId = null, own = false }) {
    const ks = [[key('r', String(recipient).toLowerCase()), L.perRecipient, 'recipient']];
    if (userId) { ks.push([key('u', userId), L.perUser, 'user']); if (!own) ks.push([key('o', userId), L.otherPerUser, 'other']); }
    for (const [k, max, why] of ks) if (get(k) >= max) return { ok: false, reason: why };
    for (const [k] of ks) counts.set(k, get(k) + 1);
    if (counts.size > 20000) { const d = day(); for (const k of counts.keys()) if (k.split(':')[1] !== d) counts.delete(k); }
    return { ok: true, release: () => { for (const [k] of ks) counts.set(k, Math.max(0, get(k) - 1)); } };
  }
  return { reserve, limits: L };
}

module.exports = { mode, messageOf, createLimiter, limitsOf, maskTo };
