const crypto = require('crypto');
const env = { ANTHROPIC_API_KEY:'k', AI_PERSONAL_DATA_ENGINES:'anthropic', PAYMENT_WEBHOOK_SECRET:'whsec', ACCESS_TOKEN_SECRET:'tok-secret', GSTIN: '27ABCDE1234F1Z5', RAZORPAY_KEY_ID:'rzp_test_id', RAZORPAY_KEY_SECRET:'key_secret',
  ACCOUNTS_ENABLED:'on', ACCOUNTS_ANON_ACCESS:'on', SEARCH_SCOPE:'on', SCOPE_CLASSIFIER:'off', ANON_TOKENS_PER_HOUR:'3', ANON_NETWORK_TOKENS_PER_HOUR:'12', AUTH_PEPPER:'x'.repeat(40), ACCOUNTS_ALLOW_MEMORY:'true', ACCOUNTS_DEV_ECHO:'on', PAYMENTS_ENABLED:'true',
  RESEND_API_KEY:'re_test', DELIVERY_FROM:'ShelterKart <no-reply@shelterkart.test>', PUBLIC_BASE_URL:'https://shelterkart.test' };
Object.assign(process.env, env);
const RET=[['https://maharerait.maharashtra.gov.in/x','MahaRERA'],['https://a.com/1','A'],['https://b.com/2','B'],['https://c.com/3','C'],['https://d.com/4','D']];
const OUT={project:{name:'Hubtown Celeste',location:'Mumbai',developer:'Hubtown Limited',ids:['P51900008925']},sources:RET.map(r=>r[0]),
  findings:RET.map((r,i)=>({id:'f'+i,topic:'other',claim:'Claim number '+i+'.',kind:'fact',src:[i]})),
  conflicts:[{topic:'Possession date',versions:[{value:'Dec 2027',src:1},{value:'Jul 2029',src:2}]}],gaps:[]};
const MAILS = []; let _o=0; globalThis.fetch = async (url, o) => { const mk = c => ({ ok:true, status:200, json: async()=>c });
  if (url === 'https://api.resend.com/emails') { MAILS.push(JSON.parse(o.body)); return mk({ id:'em_' + MAILS.length }); } if (url === 'https://api.razorpay.com/v1/orders') { const q = JSON.parse(o.body); return mk({ id:'order_A'+(++_o), amount:q.amount, currency:q.currency, status:'created' }); } const b = JSON.parse(o.body);
  if (b.tools) return mk({stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_search'},{type:'web_search_tool_result',content:RET.map(([u,t])=>({url:u,title:t}))},{type:'text',text:JSON.stringify(/due-diligence investigator/.test(JSON.stringify(b.messages)) ? { ...OUT, questions:[{question:'Please share the registered agreement for sale.',why:'It matters.',to:'legal team',when:'before signing',good:'The document.',not_accepted:'A verbal answer.'}] } : OUT)}]});
  return mk({content:[{type:'text',text:'{"reading":[{"observation":"Dates differ.","based_on":["f1"],"question":"Which?"}],"questions":[]}'}]}); };
const app = require(require('path').join(__dirname, '..', '..', 'server.js'));
const { _db } = require('pg');
const ANALYTICS = require('../../engine/analytics');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const eventsOf = name => ANALYTICS._memory.filter(e => e.event === name);
const find = (m, p) => app.routes.find(r => r.method === m && r.path === p);
function call(route, body, { headers = {}, params = {}, query = {}, path = '', ip = '' } = {}) { return new Promise(resolve => {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const res = { statusCode: 200, code: 200, headers: {}, cookies: [], on() {}, status(c) { this.code = c; this.statusCode = c; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.headers, k); else this.headers[k] = v; return this; },
    append(k, v) { if (k === 'Set-Cookie') this.cookies.push(v); return this; }, json(o) { resolve({ code: this.code, body: o, cookies: this.cookies }); },
    send(o) { resolve({ code: this.code, body: o, cookies: this.cookies }); }, redirect(c, u) { resolve({ code: c, location: u }); }, write() {}, end() { resolve({ code: this.code, ended: true }); }, flushHeaders() {} };
  const req = { body, params, query, ip: ip || '3.3.3.3', path, headers: h, originalUrl: path, get: k => h[k.toLowerCase()], on() {} };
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
const REFRE = /^SK-[A-Z0-9]{12}$/;
(async () => {
  const jar = {}, visitor = ip => ({ get headers() { return { cookie: Object.entries(jar[ip] = jar[ip] || {}).map(([k, v]) => k + '=' + v).join('; ') }; }, ip,
    async go(m, p, o = {}) { const r = await call(find(m, p), o.body, { headers: this.headers, params: o.params || {}, path: p, ip: this.ip, query: o.query || {} }); for (const c of r.cookies || []) { const [kv] = c.split(';'), i = kv.indexOf('='); jar[ip][kv.slice(0, i)] = kv.slice(i + 1); } return r; } });
  console.log('a signed-out visitor, tokens on');
  const v = visitor('5.5.5.5'); let last;
  for (let i = 0; i < 4; i++) { const junk = await v.go('post', '/api/investigate', { body: { query: 'potato chips manufacturer', country: 'IN', market: 'India' } }); ok('an out-of-scope search ' + (i + 1) + ' is refused with 422 out_of_scope', junk.code === 422 && junk.body.code === 'out_of_scope'); }
  for (let i = 0; i < 3; i++) { last = await v.go('post', '/api/investigate', { body: { query: 'Hubtown Celeste ' + i, country: 'IN', market: 'India' } }); ok('search ' + (i + 1) + ' is let through without an account', last.code !== 401 && last.code !== 410); }
  const refOf = last.body && last.body.ref; ok('the search answers with a report reference', REFRE.test(String(refOf)));
  const blocked = await v.go('post', '/api/investigate', { body: { query: 'Hubtown Celeste 9', country: 'IN', market: 'India' } });
  ok('the fourth search gets the sign-up prompt', blocked.code === 401 && blocked.body.code === 'auth_required' && blocked.body.reason === 'free_limit');
  ok('and the prompt says nothing about tokens', !/token|remaining|left/i.test(JSON.stringify(blocked.body)));
  const view = await v.go('get', '/api/report/:ref', { params: { ref: refOf } });
  ok('the visitor can still open the report they searched for, with the tokens gone', view.code !== 401);
  const page = await v.go('get', '/r/:ref', { params: { ref: refOf } });
  ok('and its page', page.code !== 302 || !/signin/.test(page.location || ''));
  const other = await v.go('get', '/api/report/:ref', { params: { ref: 'SK-ZZZZZZZZZZZZ' } });
  ok('a report they did not search for needs a token they no longer have', other.code === 401 && other.body.reason === 'free_limit');
  const pdf = await v.go('get', '/r/:ref/preview.pdf', { params: { ref: refOf } });
  ok('the free PDF asks for sign-up', pdf.code === 401 && pdf.body.reason === 'pdf_signup');
  const fresh = visitor('6.6.6.6');
  const again = await fresh.go('post', '/api/investigate', { body: { query: 'Hubtown Celeste 1', country: 'IN', market: 'India' } });
  ok('another visitor on another address starts with a full budget', again.code !== 401);

  console.log('a signed-in buyer');
  const A = await signIn('anon-flow@example.com');
  const s = await call(find('post', '/api/investigate'), { query: 'Hubtown Celeste 7', country: 'IN', market: 'India' }, { headers: { cookie: A.cookie }, ip: '5.5.5.5' });
  ok('a signed-in user on the same address is not metered', s.code !== 401);
  const pdfA = await call(find('get', '/r/:ref/preview.pdf'), undefined, { headers: { cookie: A.cookie }, params: { ref: refOf }, ip: '5.5.5.5' });
  ok('and gets past the PDF prompt', pdfA.code !== 401);
  setTimeout(() => process.exit(failures ? 1 : 0), 300);
})();
