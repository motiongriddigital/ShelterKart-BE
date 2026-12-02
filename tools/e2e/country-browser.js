'use strict';
/**
 * Drives the REAL search page in a browser (Chromium via Playwright) against the real front end and the real back end, inside Docker (docs/sandbox/). One scenario per country
 * pick: the project found, "not found in <country>" with cards, confirm then the PDF, the developer choice and the stop. Screenshots go to /shots. Exits 1 on any failure.
 * Usage (see tools/e2e/country-sandbox.sh): FE=http://skcountry-fe:3000 BE=http://skcountry-be:4000 node tools/e2e/country-browser.js live|demo
 */
const fs = require('fs'), path = require('path');
const { chromium } = require('/work/backend/node_modules/playwright');
const FE = process.env.FE || 'http://localhost:3000', BE = process.env.BE || 'http://localhost:4000', MODE = process.argv[2] || 'live', OUT = process.env.SHOTS || '/shots';
fs.mkdirSync(OUT, { recursive: true });
let failed = 0, n = 0; const results = [];
const ok = (label, c, extra) => { if (!c) failed++; results.push({ label, ok: Boolean(c), extra: c ? '' : String(extra || '') }); console.log((c ? '  ok   ' : '  FAIL ') + label + (!c && extra ? '   ' + String(extra).slice(0, 200) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1280, height: 1100 }, acceptDownloads: true }), page = await ctx.newPage();
  const problems = []; page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 160)));
  // Each step is shown as the search card (where the answer appears) and, with the country row, which country was picked; a report page is shown as it is.
  const shot = async (name, withCountry = true) => {
    n++; const base = path.join(OUT, `${MODE}-${String(n).padStart(2, '0')}-${name}`);
    if (/\/r\/SK-/.test(page.url())) { await page.screenshot({ path: base + '.png' }); return; }
    const card = page.locator('#search'); await card.scrollIntoViewIfNeeded().catch(() => {}); await sleep(300); await card.screenshot({ path: base + '.png' }).catch(() => page.screenshot({ path: base + '.png' }));
    if (withCountry) { const row = page.locator('#markets'); await row.scrollIntoViewIfNeeded().catch(() => {}); await sleep(300); await row.screenshot({ path: base + '-country.png' }).catch(() => {}); }
  };
  async function open() {
    await page.goto(FE + '/', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#searchInput'); await sleep(500);
    for (const name of [/^No thanks$/, /^OK$/]) { const b = page.getByRole('button', { name }).first(); if (await b.count()) await b.click().catch(() => {}); }   // the cookie notices: the most private answer
    await sleep(200);
  }
  async function pick(label) { await page.getByRole('button', { name: 'Select ' + label, exact: true }).click(); await sleep(250); }
  async function search(q) { await page.fill('#searchInput', q); await page.getByRole('button', { name: /^Search$/ }).first().click(); }
  const panelText = async () => (await page.locator('#search').innerText()).replace(/\s+/g, ' ');
  async function waitFor(re, ms = 60000) {   // the text of the search panel until it matches; a page change to a report (/r/SK-...) also ends the wait
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (/\/r\/SK-/.test(page.url())) { await page.waitForLoadState('domcontentloaded').catch(() => {}); return ''; }
      let t = ''; try { t = await panelText(); } catch { /* the page is changing */ }
      if (re.test(t)) return t;
      await sleep(400);
    }
    try { return await panelText(); } catch { return ''; }
  }
  async function downloadPdf() {
    const link = page.locator('a.pdf').first(); await link.waitFor({ timeout: 20000 });
    const href = await link.getAttribute('href'), seen = [];
    const onResp = r => { if (/preview\.pdf/.test(r.url())) seen.push(r.status() + ' ' + (r.headers()['content-type'] || '')); }; page.on('response', onResp);
    // The link is followed by the browser itself, as a buyer would: a download event is what a PDF attachment gives.
    const waiting = page.waitForEvent('download', { timeout: 90000 }).catch(() => null); await link.click(); const dl = await waiting; page.off('response', onResp);
    if (!dl) return 'NO-DOWNLOAD (' + href + ': ' + seen.join(', ') + ')';
    const f = path.join(OUT, `${MODE}-download-${n}.pdf`); await dl.saveAs(f); return fs.readFileSync(f).subarray(0, 5).toString();
  }

  if (MODE === 'demo') {
    console.log('demo mode: the cards follow the selected country');
    await open(); await pick('United Kingdom'); await shot('uk-picked');
    const samples = (await page.locator('#samples').innerText()).replace(/\s+/g, ' ');
    ok('the sample cards list the selected country first: UK shows London and not Mumbai or Dubai', /London/.test(samples) && !/Mumbai|Dubai/.test(samples), samples);
    await search('Hubtown Celeste'); let t = await waitFor(/Not found in United Kingdom/); await shot('uk-hubtown-not-found');
    ok('UK picked, an Indian sample typed: "Not found in United Kingdom" and a card for India, not the Indian report', /Not found in United Kingdom/.test(t) && /India/.test(t) && /This is it/.test(t) && !/\/report\//.test(page.url()), t);
    await page.getByRole('button', { name: 'This is it' }).first().click();
    await page.waitForFunction(() => /Hubtown Celeste/.test(document.body.innerText) && !/This is it/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
    await page.locator('#report, [id*="report"]').first().scrollIntoViewIfNeeded().catch(() => {}); await sleep(800); await shot('uk-hubtown-confirmed');
    ok('confirming the card opens the sample report of that project, in its own country', !/This is it/.test(await page.locator('body').innerText()) && /Hubtown Celeste/.test(await page.locator('body').innerText()));
    await open(); await pick('United Kingdom'); await search('Kensington'); await sleep(1800); await shot('uk-kensington');
    ok('a UK sample typed with the UK picked opens straight away', /Kensington/i.test(await page.locator('body').innerText()));
    await open(); await pick('India'); await search('Sky Villas'); t = await waitFor(/Matches so far|Sky Villas/); await shot('in-sky-villas');
    ok('India picked: Sky Villas lists only the Indian records (Mumbai, Pune) and none from Dubai', /Mumbai/.test(t) && /Pune/.test(t) && !/Dubai Marina|Dubai ·/.test(t), t);
    await open(); await pick('United States'); await search('Sky Villas'); t = await waitFor(/Not found in United States/); await shot('us-sky-villas');
    ok('United States picked: nothing in the US, so "not found" with cards for India and Dubai', /Not found in United States/.test(t) && /India/.test(t), t);
  } else {
    console.log('live mode: the real back end, strict country');
    const idx = await (await fetch(BE + '/api/admin/search/shadow', { headers: { Authorization: 'Basic ' + Buffer.from('admin:sandbox-admin-password-1').toString('base64') } })).json().catch(() => ({}));
    ok('the back end is up with its project index', idx && idx.ok === true, JSON.stringify(idx).slice(0, 100));
    const dgs = [['Haryana', 'Gurugram', 'DGS Developers Private Limited'], ['Karnataka', 'Bengaluru', 'DGS Developers LLP'], ['Bihar', 'Patna', 'DGS Developers (India) Limited'], ['Andhra Pradesh', 'Visakhapatnam', 'DGS Developers and Infra Pvt Ltd']], list = [];
    dgs.forEach(([st, city, legal], i) => { for (let k = 0; k <= i; k++) list.push({ id: `in-dgs-${i}-${k}`, market: 'in', name: `DGS Project ${i}${k}`, city, locality: '', developer: { name: 'DGS Developers', legal: [legal], aliases: [] }, regIds: [`REG-${i}-${k}`], origin: 'registry', source: { label: st + ' RERA', url: 'https://rera.example.gov.in/' + i, date: '2026-12-01' } }); });
    const seeded = await (await fetch(BE + '/api/admin/search/projects', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('admin:sandbox-admin-password-1').toString('base64') }, body: JSON.stringify(list) })).json().catch(() => ({}));
    ok('four companies named DGS (1 to 4 projects each) are loaded into the project index', seeded.ok === true && seeded.added === list.length, JSON.stringify(seeded).slice(0, 200));

    console.log('India picked, an Indian project: found');
    await open(); await pick('India'); await shot('in-picked'); await search('Hubtown Celeste'); await waitFor(/never/, 40000);
    await sleep(1500); await shot('in-hubtown-report');
    ok('India + Hubtown Celeste: the report page opens', /\/r\/SK-/.test(page.url()), page.url());
    const got1 = await downloadPdf(); ok('the report page offers the PDF and the download is a real PDF', got1.startsWith('%PDF'), got1);

    console.log('United Kingdom picked, the Indian project typed: not found in the UK, cards, confirm, PDF');
    await open(); await pick('United Kingdom'); await search('Hubtown Celeste'); let t = await waitFor(/Not found in United Kingdom|not in United Kingdom/); await shot('uk-hubtown-not-found');
    ok('UK + Hubtown Celeste: "not in United Kingdom" with the message from the server and a card for India', /not in United Kingdom/.test(t) && /India/.test(t) && /Hubtown Celeste/.test(t) && /This is it/.test(t) && !/\/r\/SK-/.test(page.url()), t);
    ok('one card, not two: the research and ShelterKart\'s own records are merged', (await page.locator('li[data-card="project"]').count()) === 1, String(await page.locator('li[data-card="project"]').count()));
    ok('the card shows developer, place, registration number and the source', /Hubtown Limited/.test(t) && /P51900008925/.test(t) && /maharera/i.test(t), t);
    await page.getByRole('button', { name: 'This is it' }).first().click(); await waitFor(/never/, 40000); await sleep(1500); await shot('uk-hubtown-confirmed-report');
    ok('confirming opens a report for the Indian project (a new search, in India)', /\/r\/SK-/.test(page.url()), page.url());
    const got2 = await downloadPdf(); ok('and only now the PDF can be downloaded', got2.startsWith('%PDF'), got2);

    for (const [country, label, query, owner] of [['United Kingdom', 'UK', 'Canary Wharf Riverside', 'GB'], ['United States', 'US', 'Hudson Yards Residences', 'US'], ['Dubai', 'UAE', 'Palm Jumeirah Residences', 'AE']]) {
      console.log(`${label} picked, a ${label} project: found`);
      await open(); await pick(country); await search(query); await waitFor(/never/, 40000); await sleep(1200); await shot(`${label.toLowerCase()}-found`);
      ok(`${label} + ${query}: found, the report page opens`, /\/r\/SK-/.test(page.url()), page.url());
    }
    console.log('United States picked, a UAE project: not found in the US, with a UAE card');
    await open(); await pick('United States'); await search('Palm Jumeirah Residences'); t = await waitFor(/not in United States|Not found in United States/); await shot('us-palm-not-found');
    ok('US + Palm Jumeirah Residences: not found in the US, card for the United Arab Emirates', /not in United States/.test(t) && /United Arab Emirates/.test(t), t);

    console.log('the developer choice');
    await open(); await pick('India'); await search('DGS Developers'); t = await waitFor(/Which one are you looking for/); await shot('in-dgs-which-one');
    const cards = await page.locator('li[data-card="developer"]').count();
    ok('"DGS Developers" in India: "Which one are you looking for?" with several company cards', /Which one are you looking for/.test(t) && cards >= 3, `${cards} cards: ${t}`);
    ok('each card has legal name, city, country, number of projects and source (state and registration number too when the source is a RERA register: see the unit tests)', /DGS Developers Private Limited/.test(t) && /Gurugram/.test(t) && /Bengaluru/.test(t) && /Patna/.test(t) && /Visakhapatnam/.test(t) && /\b4 projects/.test(t) && /Source/.test(t), t);
    await page.getByRole('button', { name: 'This is it' }).first().click(); await waitFor(/never/, 40000); await sleep(1500); await shot('in-dgs-confirmed-report');
    ok('choosing one company researches that company only and opens its report', /\/r\/SK-/.test(page.url()), page.url());
    await open(); await pick('India'); await search('Zzyzx Builders'); t = await waitFor(/builder or developer/); await shot('in-not-a-developer');
    ok('a name that is not a developer: stopped with a clear message, no report, no PDF', /could not confirm that "Zzyzx Builders" is a builder or developer/.test(t) && !/\/r\/SK-/.test(page.url()) && (await page.locator('a.pdf').count()) === 0, t);
    console.log('off-topic and location');
    await open(); await pick('United Kingdom'); await search('best pizza in mumbai'); await sleep(2500); await shot('uk-off-topic');
  }
  ok('no script errors in the page', problems.length === 0, problems.join(' | '));
  fs.writeFileSync(path.join(OUT, `${MODE}-results.json`), JSON.stringify({ mode: MODE, at: new Date().toISOString(), results }, null, 1));
  await browser.close(); console.log(failed ? `\n${failed} FAILED` : '\nall passing'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
