-- Court cases in which a real-estate developer or builder is a party, read from the open Indian High Court and Supreme Court
-- judgment datasets (AWS Open Data, CC BY 4.0) by tools/ecourts_ingest.js, and looked up by NAME at report time (engine/ecourts.js).
-- Only cases whose party names look like a developer are kept. Nothing is read from the courts' own portals. Evidence: docs/connectors/ecourts-open-data.md.

CREATE TABLE IF NOT EXISTS ecourts_cases (
  id            TEXT        PRIMARY KEY,
  src           TEXT        NOT NULL,
  court         TEXT,
  court_code    TEXT,
  bench         TEXT,
  year          INTEGER,
  cnr           TEXT,
  case_ref      TEXT,
  petitioner    TEXT,
  respondent    TEXT,
  decision_date DATE,
  disposal      TEXT,
  is_final      BOOLEAN,
  link          TEXT        NOT NULL,
  dev_parties   JSONB       NOT NULL DEFAULT '[]',
  party_keys    TEXT[]      NOT NULL DEFAULT '{}',
  loaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ecourts_cases_party_keys_idx ON ecourts_cases USING GIN (party_keys);
CREATE INDEX IF NOT EXISTS ecourts_cases_cnr_idx ON ecourts_cases (cnr);

CREATE TABLE IF NOT EXISTS ecourts_ingest_log (
  object_key  TEXT        PRIMARY KEY,
  bucket      TEXT        NOT NULL,
  etag        TEXT,
  bytes       BIGINT,
  rows_seen   INTEGER,
  rows_kept   INTEGER,
  done_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
