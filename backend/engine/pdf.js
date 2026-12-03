'use strict';
/**
 * ShelterKart — the report as a PDF, printed by a headless Chromium (Playwright) on the server.
 * Playwright is optional: where it is not installed, renderPdf throws code 'pdf_unavailable' and the page offers the
 * browser's own print-to-PDF instead. Fonts: install IBM Plex Sans and Fraunces on the server for the brand faces.
 *
 * One browser is started once and reused; each PDF gets its own context, closed afterwards. At most PDF_CONCURRENCY
 * (default 2) render at a time and the rest wait their turn, so a burst of buyers cannot exhaust the server's memory.
 * If the browser dies it is started again on the next render.
 * The page is printed with JavaScript off and every network request refused (see renderPdf).
 * Every page carries a faint diagonal copyright mark ("© <year> ShelterKart") and the same line, as text, in the footer. The mark is drawn once per
 * process as a transparent PNG (so copying or searching the report's text never picks it up), then laid over each page by a fixed element, which
 * Chromium repeats on every printed page, at 7% ink so the text under it stays readable. It is added here, at print time, so the web page is not marked.
 */
let chromium = null;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }

const available = () => Boolean(chromium);
const limit = () => Math.max(1, Number(process.env.PDF_CONCURRENCY) || 2);
let active = 0; const waiting = [];
const acquire = () => (active < limit() ? (active++, Promise.resolve()) : new Promise(r => waiting.push(r)).then(() => { active++; }));
const release = () => { active--; const next = waiting.shift(); if (next) next(); };

let browserP = null;
async function browser() {
  // A package without its browser (or a browser that cannot start here) is "PDF not available", which the route answers with a 503 and guidance,
  // not an unexplained 500. Found by running the code in a container that had the package but not Chromium.
  if (!browserP) browserP = chromium.launch().catch(e => { browserP = null; throw Object.assign(new Error('the PDF browser could not be started: ' + String(e && e.message).split('\n')[0]), { code: 'pdf_unavailable' }); });
  const b = await browserP;
  if (typeof b.isConnected === 'function' && !b.isConnected()) { browserP = null; return browser(); }
  return b;
}

const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const copyrightLine = (year = new Date().getUTCFullYear()) => `© ${year} ShelterKart`;
const withWatermark = (html, src) => {
  if (!src) return html;
  const mark = `<div aria-hidden="true" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:2147483647;overflow:hidden">`
    + `<img alt="" src="${escHtml(src)}" style="width:150mm;opacity:.07;transform:rotate(-35deg)"></div>`;
  const at = html.lastIndexOf('</body>');
  return at < 0 ? html + mark : html.slice(0, at) + mark + html.slice(at);
};

const marks = new Map();
async function markImage(b, text) {
  if (marks.has(text)) return marks.get(text);
  const context = await b.newContext({ javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false, deviceScaleFactor: 2 });
  try {
    await context.route('**/*', route => route.abort('blockedbyclient'));
    const page = await context.newPage();
    await page.setContent(`<body style="margin:0;background:transparent"><div id="m" style="display:inline-block;padding:4px 12px;text-align:center;white-space:nowrap;font-family:'Fraunces',Georgia,'Liberation Serif',serif;color:#0B1F3A">`
      + `<div style="font-size:64pt;font-weight:600;letter-spacing:.04em;line-height:1.2">${escHtml(text)}</div><div style="font-size:14pt;letter-spacing:.3em;text-transform:uppercase">All rights reserved</div></div></body>`);
    const src = 'data:image/png;base64,' + (await page.locator('#m').screenshot({ omitBackground: true, type: 'png' })).toString('base64');
    marks.set(text, src);
    return src;
  } finally { try { await context.close(); } catch { /* already closed */ } }
}

async function renderPdf(html, { footer = 'ShelterKart. Research, not advice.', watermark = copyrightLine() } = {}) {
  if (!chromium) throw Object.assign(new Error('PDF printing is not installed on this server'), { code: 'pdf_unavailable' });
  await acquire();
  let context = null;
  try {
    const b = await browser();
    // The report is a self-contained page: it needs no script and no network. Everything in it is escaped text, but if an escape gap ever appeared, this
    // renderer would reach the server's internal network without the egress guard, so it is shut: no JavaScript, and every request the page makes is refused.
    context = await b.newContext({ javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false });
    await context.route('**/*', route => route.abort('blockedbyclient'));
    const page = await context.newPage();
    await page.setContent(withWatermark(html, watermark ? await markImage(b, watermark) : null), { waitUntil: 'load' });
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return await page.pdf({ format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' },
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="font:8px sans-serif;color:#52657F;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>${esc(footer)}</span><span>${watermark ? esc(watermark) + ' &middot; ' : ''}<span class="pageNumber"></span> / <span class="totalPages"></span></span></div>` });
  } finally {
    if (context) { try { await context.close(); } catch { /* already closed */ } }
    release();
  }
}

/** For a clean shutdown and for tests. */
async function closeBrowser() { if (browserP) { try { (await browserP).close(); } catch { /* gone */ } browserP = null; } }
const queueState = () => ({ active, waiting: waiting.length, limit: limit() });

module.exports = { renderPdf, available, closeBrowser, queueState, withWatermark, copyrightLine };
