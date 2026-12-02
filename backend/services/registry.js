'use strict';
const { MARKETS } = require('../engine/markets');
const { CONNECTORS, LADDER_CONNECTORS, RERA_STATE_CONNECTORS, RERA_MARKETS } = require('../engine/registry');
const LADDER = require('../engine/sourceLadder');
const ECOURTS = require('../engine/ecourts');
const HEALTH = require('../engine/health');
const { guardedFetch } = require('../connectors/egress');
const { makeRegistryHttp } = require('../engine/registryHttp');

const { loadBulk } = require('../engine/bulk/loader');
const BULK_SPECS = { lv: require('../engine/bulk/latvia').spec };

module.exports = function setup(c) {
  const { pgStore, pool } = c;
  // SOURCE_LADDER=on adds the state RERA portals to the egress allow-list and to the nightly health run; off, both are exactly as before.
  const ladderOn = () => LADDER.enabled(process.env);
  const registryAllowSet = new Set([...Object.values(CONNECTORS).flatMap(c => c.hosts), ...(ladderOn() ? Object.values(LADDER_CONNECTORS).flatMap(c => c.hosts) : [])]);
  const registryHttp = makeRegistryHttp({ guardedFetch, allowSet: registryAllowSet });
  let healthRunning = false;
  const runSourceHealth = async () => {
    if (healthRunning) return null;                       // never two runs at once
    healthRunning = true;
    try {
      const main = await HEALTH.runHealthChecks({ connectors: CONNECTORS, markets: MARKETS, http: registryHttp, env: process.env, store: pgStore });
      if (!ladderOn()) return main;
      const rera = await HEALTH.runHealthChecks({ connectors: RERA_STATE_CONNECTORS, markets: RERA_MARKETS, http: registryHttp, env: process.env, store: pgStore, canaries: HEALTH.RERA_CANARIES });
      return [...(main || []), ...rera];
    }
    finally { healthRunning = false; }
  };
  /* The bulk registers (engine/bulk): one polite download per country per day, loaded into Postgres. Needs a database. */
  const runBulk = async (country, opts = {}) => {
    const spec = BULK_SPECS[country];
    if (!spec) return { status: 'failed', kind: 'unknown', detail: `no bulk register for "${country}"` };
    if (!process.env.DATABASE_URL) return { status: 'failed', kind: 'no_database', detail: 'the bulk registers are stored in Postgres: DATABASE_URL is not set' };
    const allow = new Set(spec.hosts);
    const fetchFile = (url, { headers }) => guardedFetch(url, { allowSet: allow, headers, timeoutMs: 60000 }).then(r => r.response);
    return loadBulk({ spec, pool, fetchFile, log: m => console.log(m), ...opts });
  };
  /* Confirm a developer through RERA: the registered promoters matching a name, as a list of candidates (engine/reraStates.js findPromoters). Off unless SOURCE_LADDER=on. */
  const findPromoters = (name, opts = {}) => require('../engine/reraStates').findPromoters(name, { http: registryHttp, env: process.env, ...opts });
  /* ECOURTS_SOURCE=on (with SOURCE_LADDER=on): the court-case lookup reads the app's own Postgres pool; without a database it reads the local JSON store. */
  if (ECOURTS.enabled(process.env) && pool) ECOURTS.setStore(ECOURTS.pgStore(pool));
  Object.assign(c, { registryHttp, runSourceHealth, runBulk, BULK_SPECS, findPromoters });
};
