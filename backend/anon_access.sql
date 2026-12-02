-- Anonymous (signed-out) visitors: a hidden token bucket per visitor and per network, and the reports a visitor has already been let into.
-- A bucket holds the tokens left at updated_at; the refill since then is worked out when it is next used. A bucket idle for an hour is full,
-- so idle rows are deleted. Keys are peppered hashes: no cookie value and no address is stored. Additive and idempotent. Applied by tools/migrate.js.
-- See docs/accounts/ANON-ACCESS.md.

CREATE TABLE IF NOT EXISTS anon_buckets (
  key        TEXT PRIMARY KEY,
  tokens     DOUBLE PRECISION NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_anon_buckets_updated ON anon_buckets (updated_at);

CREATE TABLE IF NOT EXISTS anon_grants (
  device_key TEXT NOT NULL,
  ref        TEXT NOT NULL,
  kind       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (device_key, ref, kind)
);
CREATE INDEX IF NOT EXISTS idx_anon_grants_created ON anon_grants (created_at);
