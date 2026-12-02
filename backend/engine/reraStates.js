'use strict';
/**
 * ShelterKart -- India state RERA portals: looked up by registration number, and searched for a promoter's registered projects.
 *
 * Eight state regulators publish a public project search or list that needs no login and no CAPTCHA. Each parser below was written ONLY
 * from a real response saved under test/fixtures/rera/ (2 December 2026; evidence, robots.txt and terms: docs/connectors/india-official-sources.md):
 *   ka  Karnataka RERA   rera.karnataka.gov.in  POST /projectViewDetails (regNo)           -> result table, or the bare search form when unknown
 *   br  Bihar RERA       rera.bihar.gov.in      ASP.NET "verify" page, one postback      -> promoter, project, number, date; "Invalid Registration Number!"
 *   ap  AP RERA          rera.ap.gov.in         ASP.NET keyword search, one postback     -> result grid, or "No Data found on your entered text"
 *   hr  Haryana RERA     haryanarera.gov.in     GET registered_projects/1 (one static page of every row), the row is found by its number
 *   as  Assam RERA       rera.assam.gov.in      the same NIC list page as Haryana (registered_projects/1): one page of every project
 *   jk  J&K RERA         rera.jk.gov.in         the same list page, a few dozen rows
 *   cg  Chhattisgarh     rera.cgstate.gov.in    GET Approved_project_List.aspx: one 11 MB page of every approved project (14 to 22 s)
 *   tr  Tripura RERA     reraonline.tripura.gov.in  GET viewApprovedProjects: one page of every approved project
 * A promoter search (findPromoters) reads whole lists locally: Karnataka's own search page embeds a list of every project with its
 * promoter (autocomplete data), Andhra Pradesh's keyword search also matches promoter names, and the five list pages above hold the promoter.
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


/* ============================================================ list pages: the NIC list (Haryana, Assam, J&K), Chhattisgarh, Tripura */
const stripComments = h => String(h).replace(/<!--[\s\S]*?-->/g, ' ');
const BIG = { timeoutMs: 30000 };                                 // the list pages are 2 to 11 MB; the registry client allows 12 s by default

/** The table that holds `anchor` (a regular expression), read by its header names: { head: [UPPER-CASE text], rows: [[raw cell html]] } or null. */
function listTable(html, anchor) {
  const h = stripComments(html), m = anchor.exec(h);
  if (!m) return null;
  const s = h.lastIndexOf('<table', m.index), e = h.indexOf('</table>', m.index);
  if (s < 0 || e < 0) return null;
  const tab = h.slice(s, e), hdEnd = tab.search(/<\/tr>/i);
  if (hdEnd < 0) return null;
  const head = [...tab.slice(0, hdEnd).matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(x => plain(x[1]).toUpperCase());
  return head.length ? { head, rows: rowsOf(tab.slice(hdEnd)).map(cellsOf).filter(c => c.length >= 4) } : null;
}
const colOf = (head, names) => head.findIndex(x => names.includes(x));

/** What each list page calls its columns (the first name that is present is used), and how to read the registration number. */
const LIST_SPECS = {
  hr: { url: HR_LIST, anchor: /<th[^>]*>\s*Registration Certificate Number/i, reg: ['REGISTRATION CERTIFICATE NUMBER'], pid: ['PROJECT ID'], project: ['PROJECT NAME'], promoter: ['BUILDER', 'PROMOTER'],
    district: ['PROJECT DISTRICT'], until: ['REGISTRATION UP-TO'], regWith: ['REGISTERED WITH'] },
  as: { url: 'https://rera.assam.gov.in/admincontrol/registered_projects/1', anchor: /<th[^>]*>\s*Registration Certificate Number/i, reg: ['REGISTRATION CERTIFICATE NUMBER'], project: ['PROJECT NAME'],
    promoter: ['PROMOTER'], district: ['PROJECT DISTRICT'], registered: ['APPROVED DATE'], until: ['EXPIRY DATE'] },
  jk: { url: 'https://rera.jk.gov.in/admincontrol/registered_projects/1', anchor: /<th[^>]*>\s*Registration Certificate Number/i, reg: ['REGISTRATION CERTIFICATE NUMBER'], pid: ['PROJECT ID'], project: ['PROJECT NAME'],
    promoter: ['BUILDER', 'PROMOTER'], district: ['PROJECT DISTRICT'], regWith: ['REGISTERED WITH'] },
  cg: { url: 'https://rera.cgstate.gov.in/Approved_project_List.aspx', anchor: /id="ContentPlaceHolder1_gv_ProjectList"/, project: ['PROJECTNAME', 'PROJECT NAME'], reg: ['REGISTRATION NUMBER'], promoter: ['PROMOTER NAME'],
    district: ['DISTRICT'], registered: ['APPROVED DATE'], completion: ['PROPOSED END DATE'], regOf: c => (String(c).match(/id="[^"]*Label_Project_Name_\d+"[^>]*>([^<]*)</) || [])[1] || plain(c) }
};
/** Every row of a list page as { reg, pid, project, promoter, district, registered, untilRaw, regWith, completion, flagged }, or null when the page is not that list. */
function parseList(html, key) {
  const sp = LIST_SPECS[key], t = listTable(html, sp.anchor);
  if (!t) return null;
  const ix = n => (sp[n] ? colOf(t.head, sp[n]) : -1);
  const I = { reg: ix('reg'), pid: ix('pid'), project: ix('project'), promoter: ix('promoter'), district: ix('district'), registered: ix('registered'), until: ix('until'), regWith: ix('regWith'), completion: ix('completion') };
  if (I.reg < 0 || I.promoter < 0) return null;
  const rows = [];
  for (const c of t.rows) {
    const at = i => (i >= 0 && c[i] !== undefined ? c[i] : ''), flag = { hit: false };
    const reg = (sp.regOf || plain)(at(I.reg)).replace(/\s+/g, ' ').trim().replace(/^\*+\s*/, '');
    if (!reg || !/^[A-Za-z0-9]/.test(reg)) continue;
    const untilRaw = plain(at(I.until));
    rows.push({ reg, pid: plain(at(I.pid)), project: field(at(I.project), flag), promoter: field(at(I.promoter), flag, 160), district: field(at(I.district), flag, 40), registered: day(at(I.registered)),
      untilRaw, until: day(untilRaw), regWith: field(at(I.regWith), flag, 40), completion: day(at(I.completion)), flagged: flag.hit });
  }
  return rows;
}
const listRowData = r => ({ project: r.project, promoter: r.promoter, district: r.district, registered: r.registered, until: r.until, untilRaw: r.untilRaw, regWith: r.regWith, completion: r.completion, flagged: r.flagged });

/** Tripura's page: one block per project ("Project: NAME", address, "Reg No. : NUMBER", a one-row table headed PROMOTER). */
function parseTripura(html) {
  const h = String(html);
  if (!/class="row defalter_result_list"/.test(h) || !/Reg No\./.test(h)) return null;
  const rows = [];
  for (const b of h.split(/<div class="row defalter_result_list">/).slice(1)) {
    const flag = { hit: false };
    const name = (b.match(/<h1>[\s\S]*?<\/span>([\s\S]*?)<\/h1>/i) || [])[1], reg = plain((b.match(/Reg No\.\s*:\s*([^<]*)</i) || [])[1] || '');
    const tr = rowsOf(b.slice(b.search(/<tbody/i) >= 0 ? b.search(/<tbody/i) : 0)).map(cellsOf).find(c => c.length >= 3);
    if (!reg || !tr) continue;
    rows.push({ reg, pid: '', project: field(name, flag), promoter: field(tr[0], flag, 160), district: '', registered: '', untilRaw: '', until: '', regWith: '', completion: '', flagged: flag.hit });
  }
  return rows;
}
const TR_URL = 'https://reraonline.tripura.gov.in/viewApprovedProjects';

/** Karnataka's search page carries four parallel lists for its autocomplete (acknowledgement no., registration no., project, promoter): that is the whole register. */
function parseKarnatakaList(html) {
  const h = String(html);
  if (!/applicationNameList4/.test(h)) return null;
  const rows = [], q = "'((?:[^'\\\\]|\\\\.)*)'", re = new RegExp('applicationNameList2\\s*\\.push\\(' + q + '\\);\\s*applicationNameList3\\s*\\.push\\(' + q + '\\);\\s*applicationNameList4\\s*\\.push\\(' + q + '\\)', 'g');
  for (const m of h.matchAll(re)) {
    const flag = { hit: false }, reg = plain(m[1]);
    if (!KA_RE.test(norm(reg))) continue;                         // an application with no registration number yet is not a registered project
    rows.push({ reg, project: field(m[2], flag), promoter: field(m[3], flag, 160), flagged: flag.hit });
  }
  return rows;
}
/** Andhra Pradesh's result grid, every row: the keyword search also matches the promoter's name. */
function parseApRows(html) {
  const h = String(html);
  if (!/id="ContentPlaceHolder1_gvApprovedProject"/.test(h)) return /No Data found on your entered text/i.test(h) ? [] : null;
  const span = (n, i) => { const m = h.match(new RegExp('id="ContentPlaceHolder1_gvApprovedProject_' + n + '_' + i + '"[^>]*>([^<]*)<', 'i')); return m ? m[1] : ''; };
  const rows = [];
  for (let i = 0; i < 2000; i++) {
    const reg = plain(span('lblRegistrationNo', i));
    if (!reg) break;
    const flag = { hit: false };
    rows.push({ reg, project: field(span('lblProjectName', i), flag), promoter: field(span('lblPromoter', i), flag, 160), flagged: flag.hit });
  }
  return rows;
}

/** One GET of a page, with the longer time a big list needs; null when the status is not 200 or the body is not text we are willing to read. */
async function getPage(http, url) {
  const r = await http(url, { ...BIG });
  return r.status === 200 ? readText(r) : null;
}

/** A connector whose registration-number lookup reads a list page and finds the row. */
function listConnector({ market = 'in', state, label, hosts, key, matches, url, fetchRows }) {
  return {
    market, state, label, hosts, byIdOnly: true, matches, fetchRows,
    async lookup(name, { http, ids = [] }) {
      const id = ids.map(norm).find(this.matches);
      if (!id) return { match: null, findings: [], pages: [], note: 'no-rera-number' };
      const rows = await safely(() => fetchRows(http));
      const row = rows && rows.find(r => norm(r.reg) === id || (r.pid && norm(r.pid) === id));
      if (!row) return { match: null, findings: [], pages: [] };      // an absent number is not a finding on a list we cannot prove complete
      return build(label, url, { data: listRowData(row) }, row.reg, false);
    }
  };
}
const NIC_PAGE = key => async http => { const h = await getPage(http, LIST_SPECS[key].url); return h && parseList(h, key); };
const assam = listConnector({ state: 'as', label: 'Assam RERA', hosts: ['rera.assam.gov.in'], url: LIST_SPECS.as.url, fetchRows: NIC_PAGE('as'),
  matches: id => /^(?:RERAA[A-Z]{0,3}\d+OF\d{4}(?:-\d{2,4})?|ARERA[A-Z]+\d{4}-\d+)$/.test(norm(id)) });
const jammu = listConnector({ state: 'jk', label: 'Jammu and Kashmir RERA', hosts: ['rera.jk.gov.in'], url: LIST_SPECS.jk.url, fetchRows: NIC_PAGE('jk'),
  matches: id => /^RERA-JK-(?:[A-Z]{3}-)?\d+-\d{4}$/.test(norm(id)) });
const chhattisgarh = listConnector({ state: 'cg', label: 'Chhattisgarh RERA', hosts: ['rera.cgstate.gov.in'], url: LIST_SPECS.cg.url, fetchRows: NIC_PAGE('cg'),
  matches: id => /^P3?CGRERA\d{12,13}$/.test(norm(id)) });
const tripura = listConnector({ state: 'tr', label: 'Tripura RERA', hosts: ['reraonline.tripura.gov.in'], url: TR_URL, fetchRows: async http => { const h = await getPage(http, TR_URL); return h && parseTripura(h); },
  matches: id => /^PRTR\d{8}$/.test(norm(id)) });

const CONNECTORS = { ka: karnataka, br: bihar, ap: andhra, hr: haryana, as: assam, jk: jammu, cg: chhattisgarh, tr: tripura };
/** The health-check market code of each state connector (engine/health.js RERA_CANARIES). */
const MARKET = { ka: 'in-ka', br: 'in-br', ap: 'in-ap', hr: 'in-hr', as: 'in-as', jk: 'in-jk', cg: 'in-cg', tr: 'in-tr' };
const MARKETS = Object.fromEntries(Object.entries(CONNECTORS).map(([k, c]) => [MARKET[k], { registry: k, label: c.label }]));
const hostsOf = () => Object.values(CONNECTORS).flatMap(c => c.hosts);
/** A registration-number-shaped string any state connector recognises, for deciding whether a lookup is worth making. */
const recognises = id => Object.values(CONNECTORS).some(c => c.matches(id));

/* ============================================================ confirming a developer: who is registered under this name? */
/**
 * findPromoters(name, { states, http, env })  ->  { enabled, query, candidates: [...], asked, answered, failed, skipped, withheld, truncated, coverage }
 *
 * Each candidate is ONE registered promoter in ONE state: { promoter (the name as registered), variants (other spellings the same
 * regulator uses), state, stateName, registrationNumbers, projects, projectCount, url, matchType: 'exact' | 'close', source }. The result is a LIST,
 * never a single guess: two companies with the same or a similar name (four different "DGS" groups) come back as separate candidates,
 * and the same name in two states is two candidates (nothing here can say they are one company). Only states with a route the regulator
 * permits are searched (no login, CAPTCHA, one-time password or bot check): a state that is absent from `answered` was not searched.
 * Bounded: at most RERA_PROMOTER_MAX_PORTALS portals (default all eight), RERA_PROMOTER_BUDGET_MS in all (default 40 s), portals asked in parallel.
 * Off unless SOURCE_LADDER=on: with the switch off nothing is read and no request is made.
 */
const STATE_NAMES = { ka: 'Karnataka', br: 'Bihar', ap: 'Andhra Pradesh', hr: 'Haryana', as: 'Assam', jk: 'Jammu and Kashmir', cg: 'Chhattisgarh', tr: 'Tripura' };
const STATE_ALIASES = { karnataka: 'ka', 'andhra pradesh': 'ap', andhra: 'ap', haryana: 'hr', assam: 'as', 'jammu and kashmir': 'jk', 'jammu kashmir': 'jk', 'j and k': 'jk', kashmir: 'jk', chhattisgarh: 'cg', chattisgarh: 'cg', tripura: 'tr', bihar: 'br' };
const DEFAULT_ORDER = ['ka', 'hr', 'cg', 'as', 'ap', 'jk', 'tr'];
const SUFFIX = new Set(['ltd', 'limited', 'pvt', 'private', 'llp', 'co', 'company', 'corp', 'corporation', 'inc', 'the', 'and', 'of']);
const MAX_LIST = 25;

/** Ways each portal gives promoter rows: `rows(http, name)` -> [{ reg, project, promoter, flagged }] or null when the page is not understood. */
const PROMOTER_ROUTES = {
  ka: { url: KA_URL, rows: async http => { const h = await getPage(http, KA_URL); return h && parseKarnatakaList(h); } },
  hr: { url: HR_LIST, rows: async http => (await NIC_PAGE('hr')(http)) },
  as: { url: LIST_SPECS.as.url, rows: NIC_PAGE('as') },
  jk: { url: LIST_SPECS.jk.url, rows: NIC_PAGE('jk') },
  cg: { url: LIST_SPECS.cg.url, rows: NIC_PAGE('cg') },
  tr: { url: TR_URL, rows: async http => { const h = await getPage(http, TR_URL); return h && parseTripura(h); } },
  ap: { url: AP_URL, rows: async (http, core) => {
    const word = [...core].sort((a, b) => b.length - a.length)[0];  // the keyword search matches inside names: ask with the most distinctive word, match the whole name here
    if (!word || word.length < 3) return null;
    const g = await http(AP_URL, {});
    if (g.status !== 200) return null;
    const f = hiddenFields(await readText(g) || '');
    if (!f.__VIEWSTATE) return null;
    const r = await http(AP_URL, { ...BIG, method: 'POST', headers: FORM, body: new URLSearchParams({ ...f, ctl00$ContentPlaceHolder1$txtName: word, ctl00$ContentPlaceHolder1$btnSubmit: 'Search' }).toString() });
    if (r.status !== 200) return null;
    const h = await readText(r);
    return h && parseApRows(h);
  } }
};
const PROMOTER_STATES = Object.keys(PROMOTER_ROUTES);

/** The words of a company name that tell one company from another: no legal suffixes, "M/S", punctuation. */
function coreTokens(name) {
  const N = require('../search/normalize');
  return N.tokens(String(name || '').replace(/\bM\s*\/\s*S\b\.?/gi, ' ')).filter(w => !SUFFIX.has(w));
}
/** 'exact' when every word agrees, 'close' when every word of the query is found (spelling and sound tolerated) in the registered name, else ''. */
function nameMatch(q, p) {
  const N = require('../search/normalize');
  if (!q.length || !p.length) return '';
  if (q.length === p.length && q.every((w, i) => w === p[i])) return 'exact';
  if (p.length > q.length + 3) return '';
  const used = new Set();
  for (const w of q) {
    let best = -1, bs = 0;
    p.forEach((x, i) => { if (!used.has(i)) { const s = N.sim(w, x); if (s > bs) { bs = s; best = i; } } });
    if (bs < 0.86) return '';
    used.add(best);
  }
  return 'close';
}
const PORTAL_TEXT = s => String(s || '').replace(/\s+/g, ' ').trim();

/** Rows -> candidates of one state: rows whose registered promoter name matches, grouped by the name's words. */
function candidatesOf(state, rows, qCore, url) {
  const out = new Map(), seenName = new Map();
  let withheld = 0;
  for (const r of rows) {
    if (!r.promoter) { withheld++; continue; }
    let mt = seenName.get(r.promoter);
    if (mt === undefined) { const core = coreTokens(r.promoter); mt = { core, type: nameMatch(qCore, core) }; seenName.set(r.promoter, mt); }
    if (!mt.type) continue;
    const key = mt.core.join(' ');
    let c = out.get(key);
    if (!c) out.set(key, c = { names: new Map(), regs: new Set(), projects: new Set(), count: 0, type: mt.type });
    c.names.set(PORTAL_TEXT(r.promoter), (c.names.get(PORTAL_TEXT(r.promoter)) || 0) + 1);
    c.regs.add(PORTAL_TEXT(r.pid && /^H?RERA-PKL-/i.test(r.pid) ? r.pid : r.reg)); c.count = c.regs.size;
    if (r.project) c.projects.add(PORTAL_TEXT(r.project)); else withheld++;
    if (r.flagged) withheld++;
  }
  return { withheld, list: [...out.values()].map(c => {
    const names = [...c.names.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    return { promoter: names[0], variants: names.slice(1, 6), state, stateName: STATE_NAMES[state], registrationNumbers: [...c.regs].slice(0, MAX_LIST), projects: [...c.projects].slice(0, MAX_LIST),
      projectCount: c.count, url, matchType: c.type, source: CONNECTORS[state].label };
  }) };
}

async function findPromoters(name, { states, http, env = {}, health } = {}) {
  const query = PORTAL_TEXT(name).slice(0, 120);
  const res = { enabled: false, query, candidates: [], asked: [], answered: [], failed: [], skipped: [], withheld: 0, truncated: false, coverage: { searchable: PROMOTER_STATES.map(k => STATE_NAMES[k]) } };
  if (String((env && env.SOURCE_LADDER) || 'off').toLowerCase() !== 'on') return { ...res, note: 'source-ladder-off' };
  res.enabled = true;
  const qCore = coreTokens(query);
  if (!qCore.length || !qCore.some(w => w.length >= 3) || scanForInjection(query).suspicious) return { ...res, note: 'name-not-searchable' };
  if (typeof http !== 'function') return { ...res, note: 'no-http' };
  const resolve = s => { const k = String(s || '').trim().toLowerCase(); return PROMOTER_ROUTES[k] ? k : STATE_ALIASES[k.replace(/&/g, ' and ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()] || ''; };
  const known = [];
  for (const s of (Array.isArray(states) && states.length ? states : DEFAULT_ORDER)) {
    const k = resolve(s);
    if (k && PROMOTER_ROUTES[k]) { if (!known.includes(k)) known.push(k); }
    else res.skipped.push({ state: PORTAL_TEXT(s).slice(0, 40), reason: k ? 'only a registration-number lookup is permitted there' : 'no permitted route known' });
  }
  const cap = Math.max(1, Number(env.RERA_PROMOTER_MAX_PORTALS) || PROMOTER_STATES.length);
  const HEALTH = health || require('./health');
  const ask = [];
  for (const k of known) {
    if (!HEALTH.isRegistryUsable(MARKET[k])) { res.skipped.push({ state: k, reason: 'switched off by the health check' }); continue; }
    if (ask.length >= cap) { res.truncated = true; res.skipped.push({ state: k, reason: 'portal cap' }); continue; }
    ask.push(k);
  }
  const ms = Math.max(1, Number(env.RERA_PROMOTER_BUDGET_MS) || 40000);
  let timer; const deadline = new Promise(ok => { timer = setTimeout(() => ok('timeout'), ms); });
  const allowed = new Set(hostsOf());
  const guarded = (url, o) => { if (!allowed.has(new URL(url).host)) throw new Error('host not on the allow-list'); return http(url, o); };
  res.asked = ask.slice();
  const outcome = await Promise.all(ask.map(async k => {
    const r = await Promise.race([safely(() => PROMOTER_ROUTES[k].rows(guarded, qCore)), deadline]);
    return { k, r };
  }));
  clearTimeout(timer);
  for (const { k, r } of outcome) {
    if (r === 'timeout') { res.failed.push({ state: k, reason: 'timed out' }); continue; }
    if (!Array.isArray(r)) { res.failed.push({ state: k, reason: 'page not understood' }); continue; }
    res.answered.push(k);
    const c = candidatesOf(k, r, qCore, PROMOTER_ROUTES[k].url);
    res.withheld += c.withheld; res.candidates.push(...c.list);
  }
  res.candidates.sort((a, b) => (a.matchType === b.matchType ? 0 : a.matchType === 'exact' ? -1 : 1) || b.projectCount - a.projectCount || a.promoter.localeCompare(b.promoter));
  if (res.candidates.length > 40) { res.candidates = res.candidates.slice(0, 40); res.truncated = true; }
  return res;
}

module.exports = { CONNECTORS, MARKET, MARKETS, MAX_IDS, hostsOf, recognises, parseKarnataka, parseBihar, parseAp, parseHaryana, field, plain, day, hiddenFields,
  parseList, parseTripura, parseKarnatakaList, parseApRows, findPromoters, coreTokens, nameMatch, PROMOTER_STATES, STATE_NAMES };
