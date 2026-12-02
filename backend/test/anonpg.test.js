'use strict';
/** The Postgres side of the signed-out token bucket. Runs only with TEST_DATABASE_URL set (a scratch database): the migrations are applied, then the same bucket is spent from many connections at once. */
const assert = require('assert');
let passed = 0, failed = 0;
async function t(name, fn) { try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
(async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) { console.log('  skip TEST_DATABASE_URL is not set: the Postgres bucket is not exercised here (the memory store runs the same plan in anon.test.js)'); console.log('\n0 passed, 0 failed'); return; }
  const { Pool } = require('pg'), { migrate } = require('../../tools/migrate'), { makePgStore } = require('../accounts/store');
  const pool = new Pool({ connectionString: url, max: 12 });
  await migrate(pool);
  const store = makePgStore(pool), now = new Date('2026-12-02T10:00:00Z'), k = n => ({ key: 'test:' + n + ':' + process.pid, capacity: 5 });
  await t('twenty connections spending at once from one bucket of five let exactly five through', async () => {
    const r = await Promise.all(Array.from({ length: 20 }, () => store.anonSpend({ keys: [k('a')], delta: -1, now })));
    assert.strictEqual(r.filter(x => x.ok).length, 5);
  });
  await t('a request needing two buckets takes from neither when one is empty, even under load', async () => {
    const dev = k('dev'), net = { ...k('net'), capacity: 50 };
    const r = await Promise.all(Array.from({ length: 30 }, () => store.anonSpend({ keys: [dev, net], delta: -1, now })));
    assert.strictEqual(r.filter(x => x.ok).length, 5);
    const left = (await pool.query(`SELECT tokens FROM anon_buckets WHERE key=$1`, [net.key])).rows[0].tokens;
    assert(Math.abs(Number(left) - 45) < 1e-6, 'network bucket holds ' + left);
  });
  await t('refill by time, and giving a token back is capped at capacity', async () => {
    const b = k('refill'); for (let i = 0; i < 5; i++) await store.anonSpend({ keys: [b], delta: -1, now });
    assert.strictEqual((await store.anonSpend({ keys: [b], delta: -1, now })).ok, false);
    assert.strictEqual((await store.anonSpend({ keys: [b], delta: -1, now: new Date(now.getTime() + 721e3) })).ok, true);
    await store.anonSpend({ keys: [b], delta: 1, now: new Date(now.getTime() + 721e3) }); await store.anonSpend({ keys: [b], delta: 1, now: new Date(now.getTime() + 722e3) });
    const row = (await pool.query(`SELECT tokens FROM anon_buckets WHERE key=$1`, [b.key])).rows[0]; assert(Number(row.tokens) <= 5 + 1e-9);
  });
  await t('grants are kept once, and cleaning up drops idle buckets and old grants', async () => {
    await store.anonGrant('dev:' + process.pid, 'SK-AAAAAAAAAAAA', 'view', now); await store.anonGrant('dev:' + process.pid, 'SK-AAAAAAAAAAAA', 'view', now);
    assert.strictEqual(await store.anonHasGrant('dev:' + process.pid, 'SK-AAAAAAAAAAAA', 'view'), true);
    assert.strictEqual(await store.anonHasGrant('dev:' + process.pid, 'SK-AAAAAAAAAAAA', 'pdf'), false);
    await store.purge(new Date(now.getTime() + 40 * 86400e3));
    assert.strictEqual(await store.anonHasGrant('dev:' + process.pid, 'SK-AAAAAAAAAAAA', 'view'), false);
    assert.strictEqual((await pool.query(`SELECT 1 FROM anon_buckets WHERE key LIKE 'test:%'`)).rows.length, 0);
  });
  await pool.end();
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
