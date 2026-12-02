'use strict';
/**
 * ShelterKart -- India court cases that name a developer, from the open judgment datasets.
 *
 * SOURCE: "Indian High Court Judgments" and "Indian Supreme Court Judgments" (AWS Open Data, compiled by Dattam Labs, CC BY 4.0).
 * Neither the eCourts services portals nor any scraper of them is touched: those portals show a CAPTCHA on every search. The
 * datasets' own metadata (one JSON record per judgment, packed in tar archives in a public bucket) carries the case caption, which
 * names both parties. The evidence, the licence text and the limits are in docs/connectors/ecourts-open-data.md.
 *
 * TWO HALVES, joined only by the store:
 *   ingest  (tools/ecourts_ingest.js)  reads the tar archives, keeps ONLY the cases where a party looks like a developer or builder
 *                                      (data/ecourts.json word lists), and writes them to the store: Postgres when DATABASE_URL is set,
 *                                      a JSON file otherwise.
 *   lookup  (lookup() below, used by indiaOfficial in engine/registry.js behind ECOURTS_SOURCE=on) reads the store by NAME. It makes
 *                                      no network request at report time.
 *
 * WHAT A FINDING MEANS: "a judgment names this company as a party". It is a name match against party names as typed on the order
 * (spelling, "M/s", "Pvt Ltd", "through its partner ..." all vary), so it is a lead to read and never proof of identity, and being a
 * party (claimant or respondent) is never a finding against anyone. Nothing is said about outcome or fault. A search with no match
 * returns NOTHING (never "no cases"): the dataset holds decided High Court and Supreme Court judgments only.
 * Court text is untrusted data (connectors/untrusted.js): captions are stripped of markup and control characters, cut to a length,
 * and a caption that reads like an instruction to an AI system is withheld.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Readable } = require('stream');
const CFG = require('../data/ecourts.json');
const { scanForInjection } = require('../connectors/untrusted');

const SET = a => new Set(a.map(x => String(x).toLowerCase()));
const DEV = SET(CFG.developerWords), NOT_DEV = SET(CFG.notDeveloperWords), GENERIC = SET(CFG.genericWords), COMMON = SET(CFG.commonWords), FORMS = SET(CFG.legalForms);
const L = CFG.limits;
const enabled = env => String((env && env.ECOURTS_SOURCE) || 'off').toLowerCase() === 'on';

/* ------------------------------------------------------------------ names */
const stem = w => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const tokens = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\bm\s*\/\s*s\b|\bm\.\s*s\.?(?=\s)/g, ' ').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
const CUT_RE = new RegExp('\\b(' + CFG.cutAfter.map(x => x.replace(/ /g, '\\s+')).join('|') + ')\\b', 'i');
const TAIL_RE = /\b(and|&)\s+(others?|ors|anr|another|anothers|etc)\b|\b(ors|anr|etc)\b\.?/i;

/** The name of one side of a caption: what stands before "through its partner ...", "and others", "(deceased)". */
function cutSide(side) {
  let s = String(side || '').replace(/&/g, ' and ').replace(/\([^)]*\)/g, ' ').replace(/^\s*\d+[.)]?\s+/, '');
  for (const re of [CUT_RE, TAIL_RE]) { const m = re.exec(s); if (m) s = s.slice(0, m.index); }
  return s.replace(/\s+/g, ' ').trim();
}
/** Names a side may carry: the cut side as a whole, and each comma or semicolon separated part of it. */
const candidates = side => { const c = cutSide(side); return c ? [...new Set([c, ...c.split(/[,;]/).map(x => x.trim()).filter(x => x.length > 2)])] : []; };

/** A name as sets: every word (legal forms and filler removed, plural stemmed), and the part of it that tells companies apart. */
function parts(name) {
  const all = [], distinct = new Set(), generic = new Set();
  for (const raw of tokens(name)) {
    const w = stem(raw);
    if (w.length < 2 || FORMS.has(raw) || FORMS.has(w) || raw === 'and' || raw === 'the' || raw === 'of') continue;
    all.push(w);
    (GENERIC.has(raw) || GENERIC.has(w) || DEV.has(raw) || DEV.has(w) ? generic : distinct).add(w);
  }
  return { all: [...new Set(all)], distinct, generic };
}
const hasDev = p => p.all.some(w => DEV.has(w));
const hasNotDev = text => tokens(text).some(w => NOT_DEV.has(w) || NOT_DEV.has(stem(w)));

/** Does this side of a caption look like a real-estate developer or builder? Returns the matching names (empty when none). */
function developerNames(side) {
  const out = [];
  for (const c of candidates(side)) {
    const p = parts(c);
    if (hasDev(p) && !hasNotDev(c) && p.distinct.size) out.push(c);
  }
  return out;
}
const keysOf = names => [...new Set(names.flatMap(n => [...parts(n).distinct]))].sort();

/** Two words one typing slip apart (one letter added, dropped, changed or swapped), for words of 7 letters or more: "Siddharth" and "Sidharth". */
function close(a, b) {
  if (a === b) return true;
  if (a.length < 7 || b.length < 7 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const x = a.slice(i + 1), y = b.slice(i + 1);
  return a.length === b.length ? (x === y || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))) : (a.length > b.length ? x === b.slice(i) : a.slice(i) === y);
}
const hasClose = (w, set) => [...set].some(x => close(w, x));

/** Score of a searched name against a name on an order, 0 when they should not be treated as the same. */
function nameScore(query, cand) {
  const q = parts(query), c = parts(cand);
  if (!q.distinct.size || q.distinct.size !== c.distinct.size || ![...q.distinct].every(w => hasClose(w, c.distinct))) return 0;
  if (q.generic.size && c.generic.size && ![...q.generic].some(w => c.generic.has(w))) return 0;
  const inter = q.all.filter(w => hasClose(w, c.all)).length;
  return (2 * inter) / (q.all.length + c.all.length);
}
/** Why a searched name cannot be matched safely, or '' when it can. */
function weakName(query) {
  const q = parts(query);
  if (!q.distinct.size) return 'name-too-generic';
  if ([...q.distinct].every(w => COMMON.has(w))) return 'name-too-common';
  return '';
}

/* ------------------------------------------------------------ untrusted text */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '...', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };
const decode = s => String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' '; }
  return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
});
/** Court text as safe display text: no markup, no control characters, one line, cut to length. */
const CTRL = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]', 'g');
const plain = (s, max) => decode(String(s || '').replace(/<[^>]*>/g, ' ')).replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, max || L.maxTitleChars);

/* ------------------------------------------------------------ record parsers */
const dateIn = (html, label) => { const m = new RegExp(label + '\\s*:?\\s*</span>\\s*<font[^>]*>\\s*(\\d{2})-(\\d{2})-(\\d{4})', 'i').exec(html); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const fieldIn = (html, label) => { const m = new RegExp(label + '\\s*:?\\s*</span>\\s*<font[^>]*>\\s*([^<]*)', 'i').exec(html); return m ? plain(m[1], 120) : ''; };
const isoDate = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[1]}-${m[2]}-${m[3]}` : ''; };

/** One judgment record from a High Court tar archive. The web scraper keeps only the page fragment (raw_html); the mobile API rows are structured. */
function parseHc(rec, name) {
  if (!rec || typeof rec !== 'object') return null;
  let pet = '', res = '', ref = '', cnr = '', decided = '', disposal = '', final = null, court = '', mobile = false;
  if (typeof rec.petitioner === 'string' || typeof rec.respondent === 'string') {
    mobile = true; pet = rec.petitioner || ''; res = rec.respondent || '';
    ref = String(rec.title || '').split(' of ')[0]; cnr = rec.cnr || ''; decided = isoDate(rec.decision_date); disposal = rec.disposal_nature || ''; final = typeof rec.is_final === 'boolean' ? rec.is_final : null;
    court = rec.court || '';
  } else if (typeof rec.raw_html === 'string') {
    const h = rec.raw_html;
    const al = /aria-label="([^"]*?)\s+pdf"/i.exec(h), fl = /<font size='3'>(.*?)<\/button>/is.exec(h);
    const cap = decode(al ? al[1] : fl ? fl[1].replace(/<[^>]*>/g, '') : '');
    const m = /^(.*?)\s+of\s+(.*)$/s.exec(cap);
    if (!m) return null;
    ref = m[1];
    const sides = m[2].split(/\s+\.Array\[\d+\]\.\s+/);
    const vs = sides.length === 2 ? sides : m[2].split(/\s+Vs\.?\s+/i);
    if (vs.length < 2) return null;
    pet = vs[0]; res = vs.slice(1).join(' Vs ');
    cnr = (/CNR\s*:?\s*<\/span>\s*<font[^>]*>\s*([A-Z0-9]+)/i.exec(h) || [])[1] || ''; decided = dateIn(h, 'Decision Date'); disposal = fieldIn(h, 'Disposal Nature');
    court = rec.court_name || (/Court\s*:\s*([^<]+)</.exec(h) || [])[1] || '';
  } else return null;
  return { pet: plain(pet, L.maxPartyChars), res: plain(res, L.maxPartyChars), ref: plain(ref, 60), cnr: plain(cnr, 30), decided, disposal: plain(disposal, 80), final, court: plain(court, 80), mobile, pdf: String(rec.pdf_link || '').split('/').pop(), name };
}

/** One judgment record from a Supreme Court tar archive: the caption and the decision details live in raw_html. */
function parseSc(rec, name) {
  if (!rec || typeof rec.raw_html !== 'string') return null;
  const h = rec.raw_html;
  const m = /<font size='4'>\s*<strong>(.*?)<span class='fst-italic'>\s*versus\s*<\/span>(.*?)<\/strong>/is.exec(h);
  if (!m) return null;
  const cn = /Case No\s*:?\s*<\/span>\s*<font[^>]*>\s*([^<]*)/i.exec(h);
  return { pet: plain(m[1], L.maxPartyChars), res: plain(m[2], L.maxPartyChars), ref: plain(cn ? cn[1] : '', 60), cnr: '', decided: dateIn(h, 'Decision Date'), disposal: fieldIn(h, 'Disposal Nature'), final: true,
    court: 'Supreme Court of India', mobile: false, path: String(rec.path || '').replace(/[^0-9A-Za-z_-]/g, ''), citation: plain(rec.nc_display || '', 30), name };
}

const bucketUrl = (src, key) => `https://${CFG.buckets[src].host}/${key}`;
const yearOf = key => (/year=(\d{4})/.exec(key) || [])[1] || '';
const partOf = (key, what) => (new RegExp(what + '=([^/]+)').exec(key) || [])[1] || '';

/**
 * Turn one parsed record into a store row, or null when no party looks like a developer.
 * @param src   'hc' | 'sc'
 * @param p     result of parseHc / parseSc
 * @param key   the archive's object key (carries the year, court and bench)
 */
function caseFrom(src, p, key) {
  if (!p) return null;
  const dev = [];
  for (const [side, text] of [['petitioner', p.pet], ['respondent', p.res]]) for (const n of developerNames(text)) dev.push({ side, name: n.slice(0, 120) });
  if (!dev.length) return null;
  const year = Number(yearOf(key)) || (p.decided ? Number(p.decided.slice(0, 4)) : null);
  const base = String(p.name || '').replace(/\.json$/, '').replace(/[^0-9A-Za-z_.-]/g, '');
  let id, link, courtCode = '', bench = '';
  if (src === 'sc') { id = 'sc:' + p.path; link = bucketUrl('sc', `metadata/json/year=${year}/${p.path}.json`); }
  else {
    courtCode = partOf(key, 'court'); bench = partOf(key, 'bench');
    id = `hc:${courtCode}:${base}`;
    link = !p.mobile && /^[0-9A-Za-z_.-]+\.pdf$/.test(p.pdf) ? bucketUrl('hc', `data/pdf/year=${year}/court=${courtCode}/bench=${bench}/${p.pdf}`) : CFG.buckets.hc.registry;
  }
  return { id, src, court: p.court, court_code: courtCode, bench, year, cnr: p.cnr || p.citation || null, case_ref: p.ref, petitioner: p.pet, respondent: p.res,
    decision_date: p.decided || null, disposal: p.disposal || null, is_final: p.final, link, dev_parties: dev, party_keys: keysOf(dev.map(d => d.name)) };
}

/* ------------------------------------------------------------------- tar */
/** Entries of a tar stream (ustar, GNU long names and pax path records). `chunks` is any async iterable of Buffers. Entries over maxEntryBytes are skipped, not buffered. */
async function* tarEntries(chunks, { maxEntryBytes = 4 * 1024 * 1024 } = {}) {
  let buf = Buffer.alloc(0), longName = null;
  const it = chunks[Symbol.asyncIterator]();
  const need = async n => { while (buf.length < n) { const { value, done } = await it.next(); if (done) return false; buf = Buffer.concat([buf, Buffer.from(value)]); } return true; };
  const skip = async n => { while (n > 0) { if (!buf.length && !(await need(1))) return false; const take = Math.min(n, buf.length); buf = buf.subarray(take); n -= take; } return true; };
  const str = (b, a, z) => { const s = b.subarray(a, z); const i = s.indexOf(0); return s.subarray(0, i < 0 ? s.length : i).toString('utf8'); };
  while (await need(512)) {
    const h = buf.subarray(0, 512); buf = buf.subarray(512);
    if (h.every(x => x === 0)) continue;
    const size = h[124] & 0x80 ? Number(h.readBigUInt64BE(128) & 0x7fffffffffffffffn) : parseInt(str(h, 124, 136).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error('tar: unreadable entry size');
    const type = String.fromCharCode(h[156] || 48), pad = (512 - (size % 512)) % 512;
    let name = str(h, 0, 100); const prefix = str(h, 345, 500); if (prefix && h.subarray(257, 262).toString() === 'ustar') name = prefix + '/' + name;
    if (['L', 'x', 'g', '0'].includes(type) && size <= maxEntryBytes) {
      if (!(await need(size + pad))) return;
      const body = buf.subarray(0, size); buf = buf.subarray(size + pad);
      if (type === 'L') { longName = str(body, 0, body.length); continue; }
      if (type === 'x') { const m = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8')); if (m) longName = m[1]; continue; }
      if (type === 'g') continue;
      yield { name: longName || name, data: Buffer.from(body) }; longName = null; continue;
    }
    if (!(await skip(size + pad))) return;               // directories, links, oversized entries: skip their data
    longName = null;
  }
}

/** The body of a downloaded response as chunks, gunzipped when the object is a .tar.gz; `onBytes(n)` sees every compressed byte read and may throw to stop. */
function bodyChunks(response, { gz, onBytes }) {
  const raw = Readable.fromWeb(response.body);
  const counted = (async function* () { for await (const c of raw) { if (onBytes) onBytes(c.length); yield c; } })();
  if (!gz) return counted;
  const gunzip = zlib.createGunzip(), src = Readable.from(counted);
  src.on('error', e => gunzip.destroy(e));                  // pipe() does not forward a source error: without this a cap or a dropped connection is an unhandled 'error' event
  return src.pipe(gunzip);
}

/* ----------------------------------------------------------------- stores */
const DATA_FILE = () => process.env.ECOURTS_STORE_FILE || path.join(__dirname, '..', 'data', 'ecourts-cases.local.json');

/** The JSON-file store: used when there is no database. One file: { cases: {id: row}, log: {objectKey: {...}} }. */
function fileStore(file = DATA_FILE()) {
  let cache = null, mtime = 0;
  const load = () => {
    let st = null; try { st = fs.statSync(file); } catch { /* none yet */ }
    if (cache && ((!st && !mtime) || (st && st.mtimeMs === mtime))) return cache;
    if (!st) return (cache = { cases: {}, log: {} });
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); cache = { cases: j.cases || {}, log: j.log || {} }; mtime = st.mtimeMs; } catch { cache = { cases: {}, log: {} }; }
    return cache;
  };
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ cases: cache.cases, log: cache.log })); fs.renameSync(tmp, file); mtime = fs.statSync(file).mtimeMs; };
  return {
    kind: 'file', file,
    async upsertCases(rows) { const s = load(); const at = new Date().toISOString(); for (const r of rows) s.cases[r.id] = { ...r, loaded_at: at }; if (rows.length) save(); },
    async findByKeys(keys, limit = 500) { const set = new Set(keys); return Object.values(load().cases).filter(r => (r.party_keys || []).some(k => set.has(k))).slice(0, limit); },
    async logDone(key, info) { const s = load(); s.log[key] = { ...info, done_at: new Date().toISOString() }; save(); },
    async isDone(key, etag) { const e = load().log[key]; return Boolean(e) && (!etag || !e.etag || e.etag === etag); },
    async status() { const s = load(); const rows = Object.values(s.cases); const at = rows.map(r => r.loaded_at).sort().pop() || null; return { count: rows.length, loadedAt: at, objects: Object.keys(s.log).length }; },
    async close() { /* nothing open */ }
  };
}

/** The Postgres store (ecourts_cases, ecourts_ingest_log; migration ecourts_cases.sql). `pool` is any object with query(). */
function pgStore(pool, { ownsPool = false } = {}) {
  const rowOut = r => ({ ...r, decision_date: r.decision_date instanceof Date ? r.decision_date.toISOString().slice(0, 10) : r.decision_date, dev_parties: r.dev_parties || [], party_keys: r.party_keys || [] });
  return {
    kind: 'pg',
    async upsertCases(rows) {
      for (const r of rows) {
        await pool.query(
          `INSERT INTO ecourts_cases (id, src, court, court_code, bench, year, cnr, case_ref, petitioner, respondent, decision_date, disposal, is_final, link, dev_parties, party_keys, loaded_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16::text[],NOW())
           ON CONFLICT (id) DO UPDATE SET court = EXCLUDED.court, year = EXCLUDED.year, cnr = EXCLUDED.cnr, case_ref = EXCLUDED.case_ref, petitioner = EXCLUDED.petitioner, respondent = EXCLUDED.respondent,
             decision_date = EXCLUDED.decision_date, disposal = EXCLUDED.disposal, is_final = EXCLUDED.is_final, link = EXCLUDED.link, dev_parties = EXCLUDED.dev_parties, party_keys = EXCLUDED.party_keys, loaded_at = NOW()`,
          [r.id, r.src, r.court, r.court_code, r.bench, r.year, r.cnr, r.case_ref, r.petitioner, r.respondent, r.decision_date, r.disposal, r.is_final, r.link, JSON.stringify(r.dev_parties || []), r.party_keys || []]);
      }
    },
    async findByKeys(keys, limit = 500) {
      return ((await pool.query(`SELECT * FROM ecourts_cases WHERE party_keys && $1::text[] ORDER BY decision_date DESC NULLS LAST LIMIT $2`, [keys, limit])).rows || []).map(rowOut);
    },
    async logDone(key, info) {
      await pool.query(`INSERT INTO ecourts_ingest_log (object_key, bucket, etag, bytes, rows_seen, rows_kept) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (object_key) DO UPDATE SET etag = EXCLUDED.etag, bytes = EXCLUDED.bytes, rows_seen = EXCLUDED.rows_seen, rows_kept = EXCLUDED.rows_kept, done_at = NOW()`, [key, info.bucket || '', info.etag || null, info.bytes || 0, info.rows_seen || 0, info.rows_kept || 0]);
    },
    async isDone(key, etag) { const r = ((await pool.query(`SELECT etag FROM ecourts_ingest_log WHERE object_key = $1`, [key])).rows || [])[0]; return Boolean(r) && (!etag || !r.etag || r.etag === etag); },
    async status() { const r = ((await pool.query(`SELECT count(*)::int AS n, max(loaded_at) AS at FROM ecourts_cases`)).rows || [])[0] || {}; return { count: Number(r.n) || 0, loadedAt: r.at ? new Date(r.at).toISOString() : null }; },
    async close() { if (ownsPool && pool.end) await pool.end(); }
  };
}

let current = null;
/** The store the connector reads (the server hands in its own pool through setStore; tools and tests may open one). */
const setStore = s => { current = s; };
function openStore(env = process.env) {
  if (env.DATABASE_URL) { const { Pool } = require('pg'); return pgStore(new Pool(require('../lib/dbConfig').directOptions(env)), { ownsPool: true }); }
  return fileStore(env.ECOURTS_STORE_FILE || undefined);
}
const storeFor = env => current || (current = openStore(env));

/* ----------------------------------------------------------------- lookup */
const day = d => { const x = d ? new Date(d + 'T00:00:00Z') : null; return x && !isNaN(x) ? x.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''; };

/** The one-line caption of a case, as safe text; a caption that reads like an instruction to an AI system is replaced. */
function caption(r) {
  const text = `${plain(r.petitioner, 100)} v. ${plain(r.respondent, 100)}`;
  return scanForInjection(text).suspicious ? { text: '[caption withheld: the text of the record reads like an instruction]', flagged: true } : { text: text.slice(0, L.maxTitleChars), flagged: false };
}

/**
 * Look a developer up by name in the local store. Reads the store only: no network request.
 * Returns the registry-connector shape: { match, findings, pages } or { skipped } or { match: null, ..., note }.
 */
async function lookup(name, ctx = {}) {
  const q = plain(name, 160);
  if (!q) return { match: null, findings: [], pages: [], note: 'no-name' };
  const weak = weakName(q);
  if (weak) return { match: null, findings: [], pages: [], note: weak };
  const store = ctx.ecourts || storeFor(ctx.env || process.env);
  const st = await store.status();
  if (!st || !st.count) return { skipped: 'the eCourts open-data store is empty: run tools/ecourts_ingest.js first' };
  const rows = await store.findByKeys([...parts(q).distinct], 500);
  const scored = [];
  for (const r of rows) {
    let best = 0, who = '';
    for (const d of r.dev_parties || []) { const s = nameScore(q, d.name); if (s > best) { best = s; who = d.name; } }
    if (best >= L.minScore) scored.push({ r, score: best, who });
  }
  if (!scored.length) return { match: null, findings: [], pages: [], note: 'no-match' };
  // One line per case: the same case appears once per order (and once per source), the best-scored row, then the latest order, is kept.
  const byCase = new Map();
  for (const s of scored) {
    const k = s.r.cnr || s.r.id;
    const cur = byCase.get(k);
    if (!cur || s.score > cur.score || (s.score === cur.score && String(s.r.decision_date || '') > String(cur.r.decision_date || ''))) byCase.set(k, s);
  }
  const cases = [...byCase.values()].sort((a, b) => b.score - a.score || String(b.r.decision_date || '').localeCompare(String(a.r.decision_date || '')));
  const shown = cases.slice(0, L.maxFindings);
  const asOf = st.loadedAt ? day(String(st.loadedAt).slice(0, 10)) : '';
  const F = (id, claim, url) => ({ id, topic: 'legal', claim, kind: 'fact', urls: [url], lane: 'registry', lead: true });
  const findings = shown.map((s, i) => {
    const r = s.r, cap = caption(r);
    const court = r.src === 'sc' ? 'Supreme Court of India' : (r.court || 'a High Court');
    const claim = `A judgment names this company as a party: ${court}, ${r.year || String(r.decision_date || '').slice(0, 4) || 'year not stated'}, ${cap.text}${r.case_ref ? ` (${r.case_ref})` : ''}${r.cnr ? `, ${r.src === 'sc' ? 'citation' : 'CNR'} ${r.cnr}` : ''}. Matched by name as written on the order ("${plain(s.who, 100)}"), so confirm it is the same company before relying on it.`;
    return F('e' + (i + 1), claim, r.link);
  });
  const more = cases.length - shown.length;
  const url = CFG.buckets.hc.registry;
  findings.push(F('e0', `The open Indian court judgment datasets${asOf ? ` (store last loaded ${asOf})` : ''} list ${cases.length} case${cases.length === 1 ? '' : 's'} whose party names resemble "${q}"${more > 0 ? `, ${shown.length} shown` : ''}. These are decided High Court and Supreme Court judgments only, matched by name: a match is a lead, not proof it is the same company, and being a party to a case says nothing about who was at fault. Pending cases, district and taluka courts, consumer commissions, tribunals (including NCLT and the RERA appellate tribunals) and arbitration are not covered, and recent judgments appear late. Data: ${CFG.attribution}.`, url));
  const pages = [...new Set(shown.map(s => s.r.link))].map(u => ({ url: u, title: 'Indian court judgments open data: ' + (shown.find(s => s.r.link === u).r.case_ref || 'record') }));
  return { match: { name: q, id: 'ecourts', url, score: shown[0].score }, findings, pages, total: cases.length };
}

module.exports = { enabled, lookup, setStore, openStore, fileStore, pgStore, storeFor, parseHc, parseSc, caseFrom, developerNames, nameScore, weakName, parts, keysOf, cutSide,
  plain, tarEntries, bodyChunks, caption, CFG, bucketUrl };
