'use strict';
/**
 * The scope guard rules (layer 1 only, no AI, no network) measured on a fixed evaluation set, test/fixtures/scope-eval.json.
 * The main set was written before the word lists were read (a blind set for them). The adversarial set holds off-topic queries
 * that contain words a property name could contain; it found four wrong accepts, which led to "a property word plus an off-topic word
 * goes to the classifier"; after that change it is no longer blind. Prints the figures so a change to the lists shows what it did.
 */
const assert = require('assert');
const S = require('../engine/scope');
const SET = require('./fixtures/scope-eval.json');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const verdict = c => { const r = S.rulesVerdict({ query: c.q, location: '', country: 'IN' }); return { ...c, v: r.ask ? 'ask' : (r.ok ? 'accept' : 'reject'), reason: r.reason }; };
const pct = (a, b) => (b ? Math.round(1000 * a / b) / 10 + '%' : 'n/a');

(async () => {
  const main = SET.cases.map(verdict), adv = SET.adversarial.map(verdict), all = main.concat(adv);
  const acc = all.filter(r => r.v === 'accept'), rej = all.filter(r => r.v === 'reject'), ask = all.filter(r => r.v === 'ask');
  const accOk = acc.filter(r => r.expect === 'in').length, rejOk = rej.filter(r => r.expect === 'out').length;
  console.log(`  rules only, ${all.length} queries (${main.length} main, ${adv.length} adversarial): settled ${acc.length + rej.length} (${pct(acc.length + rej.length, all.length)}), handed to the classifier ${ask.length}`);
  console.log(`  accepts ${acc.length}: precision ${pct(accOk, acc.length)}; rejects ${rej.length}: precision ${pct(rejOk, rej.length)}`);
  await t('the evaluation set has about 30 or more queries, in scope and off scope', () => { assert(all.length >= 30); assert(all.filter(r => r.expect === 'in').length >= 15 && all.filter(r => r.expect === 'out').length >= 15); });
  await t('main set: everything the rules accept is in scope, everything they reject is off scope', () => {
    const wrong = main.filter(r => (r.v === 'accept' && r.expect !== 'in') || (r.v === 'reject' && r.expect !== 'out'));
    assert.deepStrictEqual(wrong.map(r => r.q), []);
  });
  await t('main set: the rules settle at least 80 percent without a classifier', () => assert(main.filter(r => r.v !== 'ask').length / main.length >= 0.8));
  await t('adversarial set: the rules never accept an off-topic query that only contains a property-looking word', () => assert.deepStrictEqual(adv.filter(r => r.v === 'accept').map(r => r.q), []));
  await t('queries marked hard are not wrongly settled (they may only be accepted or rejected correctly, or asked)', () => {
    assert.deepStrictEqual(all.filter(r => r.hard && ((r.v === 'accept' && r.expect !== 'in') || (r.v === 'reject' && r.expect !== 'out'))).map(r => r.q), []);
  });
  await t('a property word with an off-topic word is asked, not accepted: "Skyline restaurant menu"', () => assert.strictEqual(S.rulesVerdict({ query: 'Skyline restaurant menu' }).ask, true));
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
