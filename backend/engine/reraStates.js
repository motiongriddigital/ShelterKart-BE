'use strict';
/**
 * ShelterKart -- India state RERA portals, looked up by registration number.
 *
 * Four state regulators publish a public project search that needs no login and no CAPTCHA. Each parser below was written ONLY from a
 * real response saved on 2 December 2026 under test/fixtures/rera/ (evidence, robots.txt and terms: docs/connectors/india-official-sources.md):
 *   ka  Karnataka RERA   rera.karnataka.gov.in  POST /projectViewDetails (regNo)           -> result table, or the bare search form when unknown
 *   br  Bihar RERA       rera.bihar.gov.in      ASP.NET "verify" page, one postback      -> promoter, project, number, date; "Invalid Registration Number!"
 *   ap  AP RERA          rera.ap.gov.in         ASP.NET keyword search, one postback     -> result grid, or "No Data found on your entered text"
 *   hr  Haryana RERA     haryanarera.gov.in     GET registered_projects/1 (one static page of every row), the row is found by its number
 * Not built, with the reason for each (CAPTCHA, login, one-time password, bot challenge, unreachable): the evidence document.
 *
 * Rules kept here: lookups by a registration number whose shape matches the state (a name search can match the wrong project); a number
 * is searched only on a state it can belong to; every field read from a portal is text the promoter wrote, so it is stripped of markup,
 * length-capped and checked with connectors/untrusted.js before it reaches a claim; a page that is not understood produces NOTHING,
 * never a guess; "no such project" is stated only where the portal answers it unambiguously (Karnataka, Bihar). Andhra Pradesh and
 * Telangana both use "P" and eleven digits, and Haryana's list has no miss message, so those two say nothing when the number is absent.
 *
 * Every connector takes the injected `http(url, {method, headers, body})` of the registry lane and never touches the network itself.
 */
const { scanForInjection } = require('../connectors/untrusted');

const MAX_BYTES = 16 * 1024 * 1024;           // the Karnataka answer is a 6.3 MB page; anything far beyond that is not the page we read
const MAX_IDS = 3;                            // registration numbers tried per lookup
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ' '; }
  return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : m;
});
/** Markup, comments, control characters and runs of white space removed. */
const plain = h => decode(String(h == null ? '' : h).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '').replace(/<[^>]*>/g, ' '))
  .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Text the promoter wrote: cleaned, capped, and dropped (returned empty, `flag.hit` set) when it reads like an instruction.
 * Registry text is evidence, never a command (connectors/untrusted.js).
 */
function field(h, flag, max = 120) {
  let t = plain(h);
  if (!t) return '';
  if (scanForInjection(t).suspicious || /https?:\/\/|www\./i.test(t)) { if (flag) flag.hit = true; return ''; }
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '\u2026' : t;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** dd/mm/yyyy, dd-mm-yyyy or "30 Jun 2025" -> "30 June 2025"; anything else is returned empty (no date is better than a wrong one). */
function day(v) {
  const s = plain(v);
  let m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (m) { const mo = Number(m[2]); return mo >= 1 && mo <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31 ? `${Number(m[1])} ${MONTHS[mo - 1]} ${m[3]}` : ''; }
  m = s.match(/^(\d{1,2}) ([A-Za-z]{3,9}) (\d{4})$/);
  if (m) { const i = MONTHS.findIndex(x => x.toLowerCase().startsWith(m[2].toLowerCase().slice(0, 3))); return i >= 0 ? `${Number(m[1])} ${MONTHS[i]} ${m[3]}` : ''; }
  return '';
}
const ts = v => { const s = plain(v); const m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/) || []; return m.length ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : NaN; };

const norm = x => String(x || '').trim().toUpperCase().replace(/\s+/g, '');
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const attr = (tag, n) => { const m = tag.match(new RegExp('\\b' + esc(n) + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i')); return m ? (m[2] !== undefined ? m[2] : m[3]) : ''; };

/** Every hidden input of an ASP.NET page (view state, event validation): a postback is refused without them. */
function hiddenFields(html) {
  const out = {};
  for (const m of String(html).matchAll(/<input\b[^>]*>/gi)) {
    if (!/type\s*=\s*["']hidden["']/i.test(m[0])) continue;
    const n = attr(m[0], 'name');
    if (n) out[n] = decode(attr(m[0], 'value'));
  }
  return out;
}

/** The body as text, or null when it is far larger than any page we read. */
async function readText(r) {
  const len = Number(r && r.headers && typeof r.headers.get === 'function' ? r.headers.get('content-length') : 0);
  if (len > MAX_BYTES) return null;
  const t = await r.text();
  return typeof t === 'string' && t.length <= MAX_BYTES ? t : null;
}

const cellsOf = row => [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
const rowsOf = html => [...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);

/** Claims are built from fields that survived `field`; an empty one is simply left out of the sentence. */
function projectClaims(auth, d, id, url) {
  const F = (n, topic, claim) => ({ id: n, topic, claim, kind: 'fact', urls: [url], lane: 'registry' });
  const what = d.project ? `the project "${d.project}"` : 'a project';
  const by = d.promoter ? ` by ${d.promoter}` : '';
  const where = d.district ? `, ${d.district}` : (d.place ? `, ${d.place}` : '');
  const when = d.registered ? `, registered ${d.registered}` : '';
  const out = [F('r1', 'registration', `${auth} lists ${what}${by}${where} under registration number ${id}${when}.${d.flagged ? ' Some listed text was withheld because it read like an instruction.' : ''}`)];
  if (d.status) out.push(F('r2', 'status', `${auth} shows the status of registration ${id} as "${d.status}".`));
  if (d.regWith) out.push(F('r2b', 'status', `${auth} lists registration ${id} under "${d.regWith}".`));
  if (d.until) {
    const t = ts(d.untilRaw);
    out.push(F('r3', 'status', `${auth} shows registration ${id} as valid up to ${d.until}${Number.isFinite(t) && t < Date.now() ? ', a date that has already passed' : ''}.`));
  }
  if (d.completion) out.push(F('r4', 'status', `${auth} shows the proposed completion date for ${id} as ${d.completion}.`));
  return out;
}
const noneClaim = (auth, id, url) => [{ id: 'r1', topic: 'registration', kind: 'fact', urls: [url], lane: 'registry',
  claim: `${auth}'s project search returned no project for registration number ${id}. The number may be mistyped or issued by another authority; ask the developer for the registration certificate and check it on the regulator's own page.` }];

function build(auth, url, parsed, id, reportNone) {
  if (!parsed) return { match: null, findings: [], pages: [] };
  const page = { url, title: `${auth}: project search` };
  if (parsed.none) return reportNone ? { match: { name: `registration ${id}`, id, url, score: 1, none: true }, findings: noneClaim(auth, id, url), pages: [page] } : { match: null, findings: [], pages: [] };
  const d = parsed.data;
  return { match: { name: d.project || `registration ${id}`, id, url, score: 1 }, findings: projectClaims(auth, d, id, url), pages: [page] };
}

/** Run `parse(html, id)` on one lookup; any surprise (a status, a read error, an oversized body) is "not understood". */
async function safely(fn) { try { return await fn(); } catch { return null; } }

/* ---------------------------------------------------------- Karnataka */
const KA_URL = 'https://rera.karnataka.gov.in/viewAllProjects';
const KA_RE = /^(?:TOR\/)?PRM\/KA\/RERA\/\d+\/\d+\/PR\/\d{6}\/\d+$/;
function parseKarnataka(html, id) {
  const h = String(html);
  const t = h.indexOf('id="approvedTable"');
  if (t < 0) return /action\s*=\s*["']projectViewDetails["']/i.test(h) ? { none: true } : null;   // the bare search form answers an unknown number
  const tab = h.slice(t, h.indexOf('</table>', t) + 8).replace(/<!--[\s\S]*?-->/g, ' ');     // the head holds a commented-out column
  const head = [...tab.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(m => plain(m[1]).toUpperCase());
  const col = n => head.findIndex(x => x === n);
  const iReg = col('REGISTRATION NO');
  if (iReg < 0) return null;
  for (const row of rowsOf(tab.slice(tab.indexOf('<tbody')))) {
    const c = cellsOf(row);
    if (c.length < head.length - 2 || norm(plain(c[iReg])) !== norm(id)) continue;
    const flag = { hit: false }, at = n => { const i = col(n); return i >= 0 && c[i] !== undefined ? c[i] : ''; };
    const data = { project: field(at('PROJECT NAME'), flag), promoter: field(at('PROMOTER NAME'), flag, 160), status: field(at('STATUS'), flag, 40),
      district: field(at('DISTRICT'), flag, 40), registered: day(at('APPROVED ON')), completion: day(at('PROPOSED COMPLETION DATE')) };
    return { data: { ...data, flagged: flag.hit } };
  }
  return null;                                                    // a table that does not hold the number we asked for: not understood
}
const karnataka = {
  market: 'in', state: 'ka', label: 'Karnataka RERA', hosts: ['rera.karnataka.gov.in'], byIdOnly: true,
  matches: id => KA_RE.test(norm(id)),
  async lookup(name, { http, ids = [] }) {
    const id = ids.map(norm).find(this.matches);
    if (!id) return { match: null, findings: [], pages: [], note: 'no-rera-number' };
    const body = new URLSearchParams({ project: '', firm: '', appNo: '', regNo: id, district: '0', subdistrict: '0', btn1: 'Search' }).toString();
    return build(this.label, KA_URL, await safely(async () => {
      const r = await http('https://rera.karnataka.gov.in/projectViewDetails', { method: 'POST', headers: FORM, body });
      if (r.status !== 200) return null;
      const h = await readText(r);
      return h && parseKarnataka(h, id);
    }), id, true);
  }
};

/* -------------------------------------------------------------- Bihar */
const BR_URL = 'https://rera.bihar.gov.in/Rptverifyregistration_project.aspx';
const BR_RE = /^BRERAP[A-Z0-9\-\/_]{5,40}$/;
function parseBihar(html, id) {
  const h = String(html);
  if (/Invalid Registration Number!/i.test(h) && /ContentPlaceHolder1_Label2/.test(h)) return { none: true };
  const val = label => { const m = h.match(new RegExp('<b>\\s*' + esc(label) + '\\s*:\\s*</b>\\s*([^<]*)', 'i')); return m ? plain(m[1]).replace(/^'|'$/g, '').trim() : ''; };
  const reg = val('Registration No.');
  if (!reg || norm(reg) !== norm(id)) return null;
  const flag = { hit: false };
  const date = val('Registration Date');
  return { data: { project: field(val('Project Name'), flag), promoter: field(val('Promoter Name'), flag, 160), registered: day(date),
    status: /Approved Project!/i.test(h) ? 'Approved Project' : '', flagged: flag.hit } };
}
const bihar = {
  market: 'in', state: 'br', label: 'Bihar RERA', hosts: ['rera.bihar.gov.in'], byIdOnly: true,
  matches: id => BR_RE.test(norm(id)),
  async lookup(name, { http, ids = [] }) {
    const id = ids.map(norm).find(this.matches);
    if (!id) return { match: null, findings: [], pages: [], note: 'no-rera-number' };
    return build(this.label, BR_URL, await safely(async () => {
      const g = await http(BR_URL, {});
      if (g.status !== 200) return null;
      const f = hiddenFields(await readText(g) || '');
      if (!f.__VIEWSTATE) return null;
      const r = await http(BR_URL, { method: 'POST', headers: FORM, body: new URLSearchParams({ ...f, ctl00$ContentPlaceHolder1$txtsearch: id, ctl00$ContentPlaceHolder1$btnSearch: 'Verify' }).toString() });
      if (r.status !== 200) return null;
      const h = await readText(r);
      return h && parseBihar(h, id);
    }), id, true);
  }
};

/* ----------------------------------------------------- Andhra Pradesh */
const AP_URL = 'https://rera.ap.gov.in/RERA/Views/Reports/ApprovedProjectSearch.aspx';
const AP_RE = /^P(?:0[1-9]|1\d|2[0-6])\d{9}$/;
function parseAp(html, id) {
  const h = String(html);
  const span = (n, i) => { const m = h.match(new RegExp('id="ContentPlaceHolder1_gvApprovedProject_' + n + '_' + i + '"[^>]*>([^<]*)<', 'i')); return m ? m[1] : ''; };
  if (!/id="ContentPlaceHolder1_gvApprovedProject"/.test(h)) return /No Data found on your entered text/i.test(h) ? { none: true } : null;
  for (let i = 0; i < 50; i++) {
    const reg = span('lblRegistrationNo', i);
    if (!reg) break;
    if (norm(plain(reg)) !== norm(id)) continue;
    const flag = { hit: false };
    return { data: { project: field(span('lblProjectName', i), flag), promoter: field(span('lblPromoter', i), flag, 160), place: field(span('lblPlace', i), flag, 140),
      status: field(span('lblPrStatus', i), flag, 40), flagged: flag.hit } };
  }
  return null;
}
const andhra = {
  market: 'in', state: 'ap', label: 'Andhra Pradesh RERA', hosts: ['rera.ap.gov.in'], byIdOnly: true,
  matches: id => AP_RE.test(norm(id)),
  async lookup(name, { http, ids = [] }) {
    const id = ids.map(norm).find(this.matches);
    if (!id) return { match: null, findings: [], pages: [], note: 'no-rera-number' };
    return build(this.label, AP_URL, await safely(async () => {
      const g = await http(AP_URL, {});
      if (g.status !== 200) return null;
      const f = hiddenFields(await readText(g) || '');
      if (!f.__VIEWSTATE) return null;
      const r = await http(AP_URL, { method: 'POST', headers: FORM, body: new URLSearchParams({ ...f, ctl00$ContentPlaceHolder1$txtName: id, ctl00$ContentPlaceHolder1$btnSubmit: 'Search' }).toString() });
      if (r.status !== 200) return null;
      const h = await readText(r);
      return h && parseAp(h, id);
    }), id, false);                                               // "P" + 11 digits is also Telangana's shape: an absent number is not a finding here
  }
};

/* ------------------------------------------------------------ Haryana */
const HR_LIST = 'https://haryanarera.gov.in/admincontrol/registered_projects/1';
const HR_RE = /^H?RERA-PKL-(?:[A-Z]{2,4}-)?\d+-\d{4}$/;
function parseHaryana(html, id) {
  const h = String(html);
  const head = h.indexOf('Registration Certificate Number');
  if (head < 0 || !/<th[^>]*>\s*Project ID\s*<\/th>/i.test(h)) return null;         // not the list page we read
  const re = new RegExp('<td\\b[^>]*>\\s*(?:<a\\b[^>]*>)?\\s*' + esc(id) + '\\s*(?:<!--[\\s\\S]*?-->)?\\s*(?:</a>)?\\s*</td>', 'i');
  const m = re.exec(h.slice(head));
  if (!m) return { absent: true };
  const at = head + m.index;
  const s = h.lastIndexOf('<tr', at), e = h.indexOf('</tr>', at);
  if (s < 0 || e < 0) return null;
  const c = cellsOf(h.slice(s, e));
  if (c.length < 10) return null;
  const flag = { hit: false };
  const link = (c[2].match(/href\s*=\s*"([^"]+)"/i) || [])[1] || '';
  const reg = plain(c[1]), pid = plain(c[2]);
  if (norm(reg) !== norm(id) && norm(pid) !== norm(id)) return null;
  const untilRaw = plain(c[9]);
  return { data: { project: field(c[3], flag), promoter: field(c[4], flag, 160), district: field(c[6], flag, 40), place: '', regWith: field(c[7], flag, 40),
    until: day(untilRaw), untilRaw, flagged: flag.hit }, link: /^https:\/\/haryanarera\.gov\.in\//.test(link) ? link : '' };
}
const haryana = {
  market: 'in', state: 'hr', label: 'Haryana RERA', hosts: ['haryanarera.gov.in'], byIdOnly: true,
  matches: id => HR_RE.test(norm(id)),
  async lookup(name, { http, ids = [] }) {
    const id = ids.map(norm).find(this.matches);
    if (!id) return { match: null, findings: [], pages: [], note: 'no-rera-number' };
    const p = await safely(async () => {
      const r = await http(HR_LIST, {});
      if (r.status !== 200) return null;
      const h = await readText(r);
      return h && parseHaryana(h, id);
    });
    if (!p || p.absent) return { match: null, findings: [], pages: [] };
    const url = p.link || HR_LIST;
    const out = build(this.label, url, { data: p.data }, id, false);
    return out;
  }
};

const CONNECTORS = { ka: karnataka, br: bihar, ap: andhra, hr: haryana };
/** The health-check market code of each state connector (engine/health.js CANARIES). */
const MARKET = { ka: 'in-ka', br: 'in-br', ap: 'in-ap', hr: 'in-hr' };
const MARKETS = Object.fromEntries(Object.entries(CONNECTORS).map(([k, c]) => [MARKET[k], { registry: k, label: c.label }]));
const hostsOf = () => Object.values(CONNECTORS).flatMap(c => c.hosts);
/** A registration-number-shaped string any state connector recognises, for deciding whether a lookup is worth making. */
const recognises = id => Object.values(CONNECTORS).some(c => c.matches(id));

module.exports = { CONNECTORS, MARKET, MARKETS, MAX_IDS, hostsOf, recognises, parseKarnataka, parseBihar, parseAp, parseHaryana, field, plain, day, hiddenFields };
