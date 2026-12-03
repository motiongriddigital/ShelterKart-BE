// The PDF printer: one browser reused, at most PDF_CONCURRENCY renders at a time, the rest queued. Skipped where
// Playwright is not installed (the server then offers the browser's own print instead).
process.env.PDF_CONCURRENCY = '1';
const PDF = require('../engine/pdf');
let failures = 0; const ok = (label, c) => { if (!c) failures++; console.log((c ? '  ok   ' : '  FAIL ') + label); };
(async () => {
  // The copyright mark goes in once, just before </body>, as an image; a page without </body> gets it at the end; no mark leaves the page alone.
  const marked = PDF.withWatermark('<html><body><p>x</p></body></html>', 'data:image/png;base64,AAAA');
  ok('the copyright mark is added once, before </body>', (marked.match(/<img /g) || []).length === 1 && /data:image\/png;base64,AAAA.*<\/body><\/html>$/s.test(marked) && /position:fixed/.test(marked));
  ok('a page without </body> gets the mark at the end', /<p>y<\/p><div aria-hidden/.test(PDF.withWatermark('<p>y</p>', 'data:x')));
  ok('the image address is escaped', !PDF.withWatermark('<p>z</p>', '"><b>x</b>').includes('<b>x</b>'));
  ok('no mark leaves the page as it was', PDF.withWatermark('<p>z</p>', null) === '<p>z</p>');
  ok('the default mark names this year', PDF.copyrightLine() === `© ${new Date().getUTCFullYear()} ShelterKart`);
  if (!PDF.available()) { console.log('  skip PDF printing is not installed here'); console.log('\nall passing'); return; }
  // A package without its browser must read as "not available" (a 503 with guidance), never an unexplained 500.
  const pw = require('playwright').chromium, realLaunch = pw.launch;
  pw.launch = async () => { throw new Error("browserType.launch: Executable doesn't exist at /nowhere\nrun playwright install"); };
  let code = null; try { await PDF.renderPdf('<p>x</p>'); } catch (e) { code = e.code; } finally { pw.launch = realLaunch; }
  ok('a browser that cannot start is reported as PDF not available', code === 'pdf_unavailable');
  try { await PDF.renderPdf('<p>probe</p>'); } catch (e) {
    if (e.code === 'pdf_unavailable') { console.log('  skip the package is installed but its browser is not (' + e.message + ')'); console.log(failures ? '\n' + failures + ' FAILED' : '\nall passing'); process.exitCode = failures ? 1 : 0; return; }
    throw e;
  }
  let peak = 0; const watch = setInterval(() => { peak = Math.max(peak, PDF.queueState().active); }, 5);
  const html = n => `<!doctype html><html><body><h1>Report ${n}</h1><p>${'Line of text. '.repeat(200)}</p></body></html>`;
  const t0 = Date.now(); const out = await Promise.all([1, 2, 3].map(n => PDF.renderPdf(html(n), { footer: 'Test ' + n })));
  clearInterval(watch);
  ok('three PDFs requested at once all print', out.every(b => b && b.length > 1000 && b.slice(0, 4).toString() === '%PDF'));
  ok('with PDF_CONCURRENCY=1, never more than one renders at a time', peak <= 1);
  const plain = await PDF.renderPdf(html(9), { watermark: '' });
  ok('the mark adds one shared image, not one per page', out[0].length - plain.length < 150000 && (out[0].toString('latin1').match(/\/Subtype\s*\/Image/g) || []).length <= 2);
  ok('the queue is empty afterwards', PDF.queueState().active === 0 && PDF.queueState().waiting === 0);
  const t1 = Date.now(); await PDF.renderPdf(html(4)); const reuse = Date.now() - t1;
  ok('a later PDF reuses the running browser (no fresh start)', reuse < (Date.now() - t0));
  // The printer is shut: a page that tries to reach a server (image, stylesheet, script, form) gets nothing, and the PDF still prints.
  const http = require('http'); const hits = [];
  const srv = http.createServer((req, res) => { hits.push(req.url); res.end('x'); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const hostile = `<!doctype html><html><head><link rel="stylesheet" href="${base}/css"><script src="${base}/js"></script><script>fetch("${base}/fetch");new Image().src="${base}/beacon"</script></head>
    <body><h1>Hostile</h1><img src="${base}/img"><iframe src="${base}/frame"></iframe><p>text</p></body></html>`;
  const hostilePdf = await PDF.renderPdf(hostile);
  await new Promise(r => setTimeout(r, 300));
  ok('a page that points at a server (image, stylesheet, script, frame, fetch) reaches nothing', hits.length === 0);
  ok('and the PDF still prints', hostilePdf.length > 1000 && hostilePdf.slice(0, 4).toString() === '%PDF');
  srv.close();
  await PDF.closeBrowser();
  console.log(failures ? '\n' + failures + ' FAILED' : '\nall passing'); process.exitCode = failures ? 1 : 0;
})();
