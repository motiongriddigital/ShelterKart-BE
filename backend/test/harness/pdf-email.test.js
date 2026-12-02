const crypto = require('crypto');
const env = { ANTHROPIC_API_KEY:'k', AI_PERSONAL_DATA_ENGINES:'anthropic', PAYMENT_WEBHOOK_SECRET:'whsec', ACCESS_TOKEN_SECRET:'tok-secret', GSTIN: '27ABCDE1234F1Z5', RAZORPAY_KEY_ID:'rzp_test_id', RAZORPAY_KEY_SECRET:'key_secret',
  ACCOUNTS_ENABLED:'on', AUTH_PEPPER:'x'.repeat(40), ACCOUNTS_ALLOW_MEMORY:'true', ACCOUNTS_DEV_ECHO:'on', PAYMENTS_ENABLED:'true', PDF_DELIVERY:'email', PDF_EMAIL_PER_RECIPIENT_DAY:'3', PDF_EMAIL_OTHER_PER_USER_DAY:'3',
  RESEND_API_KEY:'re_test', DELIVERY_FROM:'ShelterKart <no-reply@shelterkart.test>', PUBLIC_BASE_URL:'https://shelterkart.test' };
Object.assign(process.env, env, { ADMIN_USERNAME: 'a', ADMIN_PASSWORD: 'b' });
const fs = require('fs'), os = require('os'), nodePath = require('path');
process.env.PDF_AUTO = 'on';
process.env.PDF_DIR = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'skpdf-harness-'));
const RET=[['https://maharerait.maharashtra.gov.in/x','MahaRERA'],['https://a.com/1','A'],['https://b.com/2','B'],['https://c.com/3','C'],['https://d.com/4','D']];
const OUT={project:{name:'Hubtown Celeste',location:'Mumbai',developer:'Hubtown Limited',ids:['P51900008925']},sources:RET.map(r=>r[0]),
  findings:RET.map((r,i)=>({id:'f'+i,topic:'other',claim:'Claim number '+i+'.',kind:'fact',src:[i]})),
  conflicts:[{topic:'Possession date',versions:[{value:'Dec 2027',src:1},{value:'Jul 2029',src:2}]}],gaps:[]};
const MAILS = []; let _o=0; globalThis.fetch = async (url, o) => { const mk = c => ({ ok:true, status:200, json: async()=>c });
  if (url === 'https://api.resend.com/emails') { if (globalThis.__mailDown) return { ok: false, status: 503, json: async () => ({}) }; MAILS.push(JSON.parse(o.body)); return mk({ id:'em_' + MAILS.length }); } if (url === 'https://api.razorpay.com/v1/orders') { const q = JSON.parse(o.body); return mk({ id:'order_A'+(++_o), amount:q.amount, currency:q.currency, status:'created' }); } const b = JSON.parse(o.body);
  if (b.tools) return mk({stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_search'},{type:'web_search_tool_result',content:RET.map(([u,t])=>({url:u,title:t}))},{type:'text',text:JSON.stringify(/due-diligence investigator/.test(JSON.stringify(b.messages)) ? { ...OUT, questions:[{question:'Please share the registered agreement for sale.',why:'It matters.',to:'legal team',when:'before signing',good:'The document.',not_accepted:'A verbal answer.'}] } : OUT)}]});
  return mk({content:[{type:'text',text:'{"reading":[{"observation":"Dates differ.","based_on":["f1"],"question":"Which?"}],"questions":[]}'}]}); };
const app = require(require('path').join(__dirname, '..', '..', 'server.js'));
const { _db } = require('pg');
const ANALYTICS = require('../../engine/analytics');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const eventsOf = name => ANALYTICS._memory.filter(e => e.event === name);
const find = (m, p) => app.routes.find(r => r.method === m && r.path === p);
function call(route, body, { headers = {}, params = {}, query = {}, path = '' } = {}) { return new Promise(resolve => {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const res = { statusCode: 200, code: 200, headers: {}, cookies: [], on() {}, status(c) { this.code = c; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.headers, k); else this.headers[k] = v; return this; },
    append(k, v) { if (k === 'Set-Cookie') this.cookies.push(v); return this; }, json(o) { resolve({ code: this.code, body: o, cookies: this.cookies, headers: this.headers }); },
    send(o) { resolve({ code: this.code, body: o, cookies: this.cookies, headers: this.headers }); }, redirect(c, u) { resolve({ code: c, location: u }); }, write() {}, end() { resolve({ code: this.code, ended: true }); }, flushHeaders() {} };
  const req = { body, params, query, ip: '3.3.3.3', path, headers: h, originalUrl: path, get: k => h[k.toLowerCase()], on() {} };
  const hs = route.handlers; let i = 0; const next = err => { if (err) return resolve({ code: 500, body: { error: err.message } }); const fn = hs[i++]; if (fn) fn(req, res, next); }; next(); }); }
let failures = 0;
const ok = (label, c) => { if (!c) failures++; console.log((c ? '  ok   ' : '  FAIL ') + label); };
process.on('exit', () => { console.log(failures ? '\n' + failures + ' FAILED' : '\nall passing'); if (failures) process.exitCode = 1; });

async function signIn(email, ip) {
  const ua = { 'user-agent': 'Mozilla/5.0 (Macintosh)' };
  const rc = await call(find('post', '/api/auth/request-code'), { email, password: 'harness test password 1', termsAccepted: true }, { headers: ua });
  const vc = await call(find('post', '/api/auth/verify-code'), { email, code: rc.body.devCode }, { headers: ua });
  return { cookie: (vc.cookies[0] || '').split(';')[0], user: vc.body.user };
}

const PDF = require('../../engine/pdf'), REVIEW = require('../../engine/review');
const printed = []; let canPrint = true;
PDF.available = () => canPrint;
PDF.queueState = () => ({ active: 0, waiting: 0, limit: 2 });
PDF.renderPdf = async (html, { footer } = {}) => { printed.push({ html, footer }); return Buffer.from('%PDF-1.4 test ' + printed.length + ' ' + html.length); };
const send = async (path, headers, params) => call(find('get', path), undefined, { headers, params, path });
const rawOf = r => (Buffer.isBuffer(r.body) ? r.body : Buffer.from(String(r.body || '')));
const post = (ref, body, headers, query = {}) => call(find('post', '/api/report/:ref/email-pdf'), body, { headers, params: { ref }, path: '/api/report/' + ref + '/email-pdf', query });
(async () => {
  const A = await signIn('mail-a@example.com'), hA = { cookie: A.cookie };
  const start = await call(find('post', '/api/investigate'), { query: 'Hubtown Celeste', country: 'IN', market: 'India' }, { headers: hA, path: '/api/investigate' });
  const ref = start.body.ref; let view;
  for (let i = 0; i < 150; i++) { view = await send('/api/report/:ref', hA, { ref }); if (view.body && view.body.ready) break; await sleep(40); }
  console.log('the PDF is not offered for download');
  ok('the report call offers e-mail delivery and carries no download address or file name', view.body.pdf && view.body.pdf.delivery === 'email' && view.body.pdf.emailUrl === `/api/report/${ref}/email-pdf` && !('url' in view.body.pdf) && !('filename' in view.body.pdf));
  const dl = await send('/r/:ref/preview.pdf', hA, { ref });
  ok('the free PDF route answers 410 pdf_by_email and says where to ask', dl.code === 410 && dl.body.code === 'pdf_by_email' && dl.body.emailUrl === `/api/report/${ref}/email-pdf`);
  const nav = await call(find('get', '/r/:ref/preview.pdf'), undefined, { headers: { ...hA, accept: 'text/html,application/xhtml+xml' }, params: { ref }, path: `/r/${ref}/preview.pdf` });
  ok('a browser that navigates to it is sent back to the report', nav.code === 302 && nav.location === '/r/' + ref);
  const full = await send('/r/:ref/pdf', hA, { ref });
  ok('the full PDF route is closed too', full.code === 410 && full.body.code === 'pdf_by_email');
  const page = await call(find('get', '/r/:ref'), undefined, { headers: hA, params: { ref }, path: '/r/' + ref });
  ok('the report page has an e-mail form and no download link', page.code === 200 && /id="sk-pdfmail"/.test(String(page.body)) && !/preview\.pdf/.test(String(page.body)));
  const mine = await call(find('get', '/api/me/reports'), undefined, { headers: hA, path: '/api/me/reports' });
  ok('the list of my reports offers no download address either', mine.code === 200 && (mine.body.reports || []).every(r => !r.previewPdf || (r.previewPdf.delivery === 'email' && !r.previewPdf.url)));

  console.log('the PDF is e-mailed');
  const before = MAILS.length;
  const sent = await post(ref, { email: 'Reader@Example.com' }, hA);
  ok('a signed-in reader gets "sent", with the address masked and no PDF in the reply', sent.code === 200 && sent.body.ok === true && sent.body.sent === true && sent.body.to === 'r***@example.com' && sent.body.kind === 'preview' && JSON.stringify(sent.body).length < 300);
  const mail = MAILS[before];
  ok('one e-mail went to that address with the PDF attached, named for the project', MAILS.length === before + 1 && mail.to[0] === 'reader@example.com' && mail.attachments && mail.attachments.length === 1 && /\.pdf$/.test(mail.attachments[0].filename));
  ok('the attachment is the printed PDF', Buffer.from(mail.attachments[0].content, 'base64').slice(0, 4).toString() === '%PDF');
  ok('the words are the fixed ones: the project, the report address, no link to a PDF', /Hubtown Celeste/.test(mail.subject) && /attached/.test(mail.text) && mail.text.includes('https://shelterkart.test/r/' + ref) && !/\/pdf|preview\.pdf/.test(mail.text));
  const own = await post(ref, {}, hA);
  ok('with no address given, a signed-in reader gets it at their own address', own.code === 200 && MAILS[MAILS.length - 1].to[0] === 'mail-a@example.com');
  ok('a bad address is refused before anything is printed or sent', (await post(ref, { email: 'nope' }, hA)).code === 400 && (await post(ref, { email: 'a@b' }, hA)).code === 400);
  ok('an unknown report is a 404', (await post('SK-FFFFFFFFFFFF', { email: 'x@example.com' }, hA)).code === 404);

  console.log('the limits');
  const n = MAILS.length;
  ok('the first two PDFs to another address are sent', (await post(ref, { email: 'target@example.com' }, hA)).code === 200 && (await post(ref, { email: 'target@example.com' }, hA)).code === 200);
  const third = await post(ref, { email: 'target@example.com' }, hA);
  ok('the fourth in a day to addresses that are not their own is refused (three a day)', third.code === 429 && third.body.code === 'rate_limited' && MAILS.length === n + 2);
  const more = await post(ref, { email: 'someone-else@example.com' }, hA);
  ok('another outside address is refused as well', more.code === 429);
  ok('their own address still works', (await post(ref, { email: 'mail-a@example.com' }, hA)).code === 200);

  console.log('when mail fails');
  globalThis.__mailDown = true;
  const down = await post(ref, { email: 'mail-a@example.com' }, hA);
  ok('a provider that is down answers 502 mail_failed', down.code === 502 && down.body.code === 'mail_failed');
  globalThis.__mailDown = false;
  ok('and the failed try did not use up the allowance', (await post(ref, { email: 'mail-a@example.com' }, hA)).code === 200);
  delete process.env.RESEND_API_KEY;
  ok('no provider set up: 503 mail_unavailable', (await post(ref, { email: 'mail-a@example.com' }, hA)).code === 503);
  process.env.RESEND_API_KEY = 're_test';

  console.log('download mode is unchanged');
  process.env.PDF_DELIVERY = 'download';
  ok('the e-mail route is off', (await post(ref, { email: 'x@example.com' }, hA)).code === 404);
  const back = await send('/r/:ref/preview.pdf', hA, { ref });
  ok('and the PDF downloads as before', back.code === 200 && rawOf(back).slice(0, 4).toString() === '%PDF');
  const view2 = await send('/api/report/:ref', hA, { ref });
  ok('with a download address in the report call', view2.body.pdf && view2.body.pdf.url === `/r/${ref}/preview.pdf`);
  setTimeout(() => process.exit(failures ? 1 : 0), 300);
})();
