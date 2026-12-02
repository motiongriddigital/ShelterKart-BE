#!/usr/bin/env node
'use strict';
/**
 * Read the open Indian court judgment datasets (AWS Open Data, CC BY 4.0) and keep the cases that name a developer or builder.
 *
 *   node tools/ecourts_ingest.js --years 2024,2025 --courts 27_1,7_26 --dry-run       list what would be read, read nothing
 *   node tools/ecourts_ingest.js --years 2023-2025 --sources hc,sc --max-bytes 500MB   read it, within the byte cap
 *
 *   --years       required: 2024, 2023-2025 or 2023,2025
 *   --courts      High Court codes as in the dataset (27_1 Bombay, 7_26 Delhi, 29_3 Karnataka ...) or "all" (default)
 *   --sources     hc, sc or hc,sc (default both)
 *   --max-bytes   safety cap on bytes downloaded in this run (accepts 500MB, 2GB); default data/ecourts.json limits.defaultMaxBytes (200 MB)
 *   --dry-run     list the archives and their sizes, download none
 *   --force       read archives already recorded as done
 *   --store       file | pg (default: pg when DATABASE_URL is set, else a JSON file, ECOURTS_STORE_FILE or backend/data/ecourts-cases.local.json)
 *
 * Reads only the datasets' public bucket (anonymous HTTPS, no account), through the egress guard, one archive at a time, and only the
 * metadata/tar archives (the raw metadata, one JSON per judgment). It never touches the eCourts portals. Resumable: each finished
 * archive is recorded with its ETag and skipped next time unless it changed; a run stopped by the byte cap or an error picks up there.
 * Only cases whose party names look like a developer are stored (word lists in backend/data/ecourts.json).
 */
const E = require('../backend/engine/ecourts');
const CFG = E.CFG;

class CapReached extends Error {}

const SIZE_RE = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/i;
function parseBytes(v, dflt) {
  if (v == null || v === '') return dflt;
  const m = SIZE_RE.exec(String(v).trim());
  if (!m) throw new Error(`--max-bytes: cannot read "${v}" (use for example 500MB)`);
  const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[(m[2] || 'b').toLowerCase()];
  return Math.floor(Number(m[1]) * mult);
}
function parseYears(v) {
  const out = new Set();
  for (const part of String(v || '').split(',').map(x => x.trim()).filter(Boolean)) {
    const r = /^(\d{4})-(\d{4})$/.exec(part);
    if (r) { for (let y = Number(r[1]); y <= Number(r[2]); y++) out.add(y); continue; }
    if (!/^\d{4}$/.test(part)) throw new Error(`--years: cannot read "${part}"`);
    out.add(Number(part));
  }
  const ys = [...out].sort((a, b) => b - a);
  if (!ys.length) throw new Error('--years is required (for example 2024 or 2023-2025)');
  if (ys.some(y => y < 1950 || y > new Date().getUTCFullYear() + 1)) throw new Error('--years: out of range');
  return ys;
}
const parseCourts = v => (!v || String(v).toLowerCase() === 'all' ? null : String(v).split(',').map(x => x.trim().replace('~', '_')).filter(x => /^\d+_\d+$/.test(x)));

/** The archives under one prefix, from the bucket's public listing (ListObjectsV2). */
async function listArchives(http, src, prefix, { max = 20 } = {}) {
  const host = CFG.buckets[src].host, out = [];
  let token = '';
  for (let page = 0; page < max; page++) {
    const url = `https://${host}/?list-type=2&max-keys=1000&prefix=${encodeURIComponent(prefix)}${token ? '&continuation-token=' + encodeURIComponent(token) : ''}`;
    const r = await http(url);
    if (r.status !== 200) throw new Error(`listing ${prefix}: HTTP ${r.status}`);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = (/<Key>(.*?)<\/Key>/.exec(m[1]) || [])[1] || '', size = Number((/<Size>(\d+)<\/Size>/.exec(m[1]) || [])[1] || 0), etag = ((/<ETag>(.*?)<\/ETag>/.exec(m[1]) || [])[1] || '').replace(/&quot;|"/g, '');
      if (/\.tar(\.gz)?$/.test(key)) out.push({ src, key, size, etag, gz: key.endsWith('.gz') });
    }
    const next = /<NextContinuationToken>(.*?)<\/NextContinuationToken>/.exec(xml);
    if (!next) break;
    token = next[1].replace(/&amp;/g, '&');
  }
  return out;
}

/**
 * Plan and (unless dryRun) run an ingest.
 * @param opts   { years:[...], courts:[...]|null, sources:['hc','sc'], maxBytes, dryRun, force }
 * @param deps   { http(url) -> Response, store, log }
 */
async function run(opts, { http, store, log = () => {} }) {
  const maxBytes = opts.maxBytes, sources = opts.sources || ['hc', 'sc'];
  const found = [];
  for (const src of sources) {
    for (const y of opts.years) {
      const prefixes = src === 'hc' && opts.courts ? opts.courts.map(c => `metadata/tar/year=${y}/court=${c}/`) : [`metadata/tar/year=${y}/`];
      for (const p of prefixes) found.push(...await listArchives(http, src, p));
    }
  }
  const plan = [], skippedDone = [], overCap = [];
  let planned = 0;
  for (const a of found) {
    if (!opts.force && store && await store.isDone(a.key, a.etag)) { skippedDone.push(a); continue; }
    if (planned + a.size > maxBytes) { overCap.push(a); continue; }
    planned += a.size; plan.push(a);
  }
  const summary = { dryRun: Boolean(opts.dryRun), maxBytes, listed: found.length, planned: plan.length, plannedBytes: planned, skippedDone: skippedDone.length, overCap: overCap.length, overCapBytes: overCap.reduce((n, a) => n + a.size, 0),
    objectsDone: 0, bytesRead: 0, rowsSeen: 0, rowsKept: 0, errors: [], stoppedByCap: false };
  for (const a of plan) log(`${opts.dryRun ? 'would read' : 'will read'} ${a.key} (${a.size} bytes)`);
  for (const a of overCap) log(`over the cap, not read: ${a.key} (${a.size} bytes)`);
  if (opts.dryRun) return summary;

  for (const a of plan) {
    let seen = 0, kept = 0, bytes = 0, batch = [];
    try {
      const r = await http(`https://${CFG.buckets[a.src].host}/${a.key.split('/').map(encodeURIComponent).join('/')}`);
      if (r.status !== 200 || !r.body) throw new Error(`HTTP ${r.status}`);
      const onBytes = n => { bytes += n; summary.bytesRead += n; if (summary.bytesRead > maxBytes) throw new CapReached(`byte cap of ${maxBytes} reached`); };
      for await (const e of E.tarEntries(E.bodyChunks(r, { gz: a.gz, onBytes }))) {
        if (!e.name.endsWith('.json')) continue;
        let rec; try { rec = JSON.parse(e.data.toString('utf8')); } catch { continue; }
        seen++;
        const base = e.name.split('/').pop();
        const row = E.caseFrom(a.src, a.src === 'sc' ? E.parseSc(rec, base) : E.parseHc(rec, base), a.key);
        if (row) { kept++; batch.push(row); if (batch.length >= 200) { await store.upsertCases(batch); batch = []; } }
      }
      if (batch.length) await store.upsertCases(batch);
      await store.logDone(a.key, { bucket: CFG.buckets[a.src].host, etag: a.etag, bytes, rows_seen: seen, rows_kept: kept });
      summary.objectsDone++; summary.rowsSeen += seen; summary.rowsKept += kept;
      log(`done ${a.key}: ${seen} records, ${kept} kept`);
    } catch (e) {
      if (batch.length) { try { await store.upsertCases(batch); } catch { /* the archive stays not-done and is read again */ } }
      summary.rowsSeen += seen; summary.rowsKept += kept;
      if (e instanceof CapReached) { summary.stoppedByCap = true; log(`stopped: ${e.message}; ${a.key} is not marked done and will be read again`); break; }
      summary.errors.push({ key: a.key, error: String((e && e.message) || e).slice(0, 160) });
      log(`failed ${a.key}: ${summary.errors[summary.errors.length - 1].error}`);
    }
  }
  return summary;
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run' || a === '--force') { o[a.slice(2)] = true; continue; }
    const m = /^--(years|courts|sources|max-bytes|store)(?:=(.*))?$/.exec(a);
    if (!m) throw new Error(`unknown argument "${a}"`);
    o[m[1]] = m[2] !== undefined ? m[2] : argv[++i];
  }
  return o;
}

async function main() {
  require('../backend/node_modules/dotenv').config({ path: require('path').join(__dirname, '..', 'backend', '.env') });
  const { guardedFetch } = require('../backend/connectors/egress');
  const a = parseArgs(process.argv.slice(2));
  const allow = new Set(Object.values(CFG.buckets).map(b => b.host));
  const http = url => guardedFetch(url, { allowSet: allow, timeoutMs: 60000 }).then(r => r.response);
  const opts = { years: parseYears(a.years), courts: parseCourts(a.courts), sources: a.sources ? a.sources.split(',').map(x => x.trim()).filter(x => ['hc', 'sc'].includes(x)) : ['hc', 'sc'],
    maxBytes: parseBytes(a['max-bytes'], CFG.limits.defaultMaxBytes), dryRun: Boolean(a['dry-run']), force: Boolean(a.force) };
  if (a.courts && !opts.courts) { /* "all" */ }
  else if (a.courts && !opts.courts.length) throw new Error('--courts: no valid court code (examples: 27_1, 7_26)');
  const mode = a.store || (process.env.DATABASE_URL ? 'pg' : 'file');
  const store = mode === 'pg' ? E.openStore(process.env) : E.fileStore();
  if (mode === 'pg' && store.kind !== 'pg') throw new Error('--store pg needs DATABASE_URL');
  console.log(`store: ${store.kind === 'pg' ? 'Postgres' : store.file}`);
  const out = await run(opts, { http, store, log: console.log });
  console.log(JSON.stringify(out));
  await store.close();
  process.exit(out.errors.length ? 1 : 0);
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exit(2); });

module.exports = { run, listArchives, parseBytes, parseYears, parseCourts, parseArgs, CapReached };
