'use strict';
/**
 * The leaky bucket, as one pure function shared by the Postgres and the memory store.
 * A bucket holds at most `capacity` tokens and refills continuously, capacity tokens per hour, so a visitor who spends a token gets it back
 * 3600 / capacity seconds later. The level is never stored as "now": only the level and the time it was written, and the refill is worked out on use.
 */
const HOUR_MS = 3600e3;

/** The level of a bucket last written as { tokens, at } (ms), at time nowMs. No row means a full bucket. A clock that went backwards refills nothing. */
function level(prev, capacity, nowMs) {
  if (!prev) return capacity;
  const grown = Math.max(0, nowMs - prev.at) * capacity / HOUR_MS;
  return Math.min(capacity, Number(prev.tokens) + grown);
}

/** Spend (delta < 0, all-or-nothing across the keys) or give back (delta > 0) from several buckets. `read(key)` gives { tokens, at } or null. */
function plan(keys, read, delta, nowMs) {
  const next = keys.map(k => ({ key: k.key, level: level(read(k.key), k.capacity, nowMs), capacity: k.capacity }));
  const ok = delta >= 0 || next.every(n => n.level + delta >= -1e-9);
  const out = next.map(n => ({ key: n.key, tokens: ok ? Math.min(n.capacity, n.level + delta) : n.level }));
  return { ok, rows: out };
}

module.exports = { level, plan, HOUR_MS };
