# The source ladder

Built 2 December 2026. The client's rule for the search layer: official and government sources first, then trusted brokers and listing sites, then the open web, and the open web only when the first two found nothing. Before anything reaches the PDF the data is analysed: basic for free users, deep (with an AI research pass) for premium users.

Switch: `SOURCE_LADDER=off|on` (`backend/.env.example`). **Off is the default and nothing changes**: with it off, the investigator's dossiers and engine calls were compared with `origin/main` for both preview modes and the hashes were identical, and `backend/test/sourceladder-investigator.test.js` pins that no ladder text, `ladder` or `analysis` field appears.

## The tiers (who is premium, who is free)

The tier follows the path the investigation is on, not a flag a caller can set.

| | Free (the preview) | Premium (the paid completion) |
| --- | --- | --- |
| Where | `sweep()` in `engine/investigator.js` | `complete()` |
| Ladder depth | first-look prompt, `stage: "sweep"`, the preview budget and panel | full prompt told what the first look found, `stage: "deep"`, `INVESTIGATE_DEEP_*` budget, then the usual lead rounds, reviewer and questions |
| Engines | the preview stage only: the one stage a free-tier engine may serve (`docs/ai-tiers.md`) | paid engines only (`deep`, `analysis`, `leads`, `reviewer`, `questions`) |
| Final analysis | basic, in code, **no AI call** | deep, in code, plus one AI research pass (`stage: "analysis"`, role `verify`) |

## The rungs (`engine/sourceLadder.js`)

1. **official**: the registry connectors (when the promoter is already known; `SOURCE_LADDER=on` passes the egress-guarded registry client in `services/liveReports.js`), then an AI search told to cite only official hosts. Official means the grounding list (`data/source-tiers.json`: `.gov` suffixes, exchanges, registers) or the dossier's list that decides "verified".
2. **broker**: only if rung 1 produced nothing usable. The search is told to use only the vetted hosts of the buyer's country. A country with no vetted host skips the rung.
3. **open**: only if rungs 1 and 2 produced nothing usable.

A rung is **usable** when at least one finding survives the code filter: it must cite an address of that rung's tier that the engine's search **actually returned** (a cited page nobody retrieved counts for nothing), so a prompt that is ignored cannot slip a broker page into the official rung. The broker rung also admits official pages it happens to return. A rung that throws counts as empty and the error is recorded in the trace (`dossier.ladder`, `state.ladder`). If every rung that ran failed, the free sweep fails like any outage (the existing "engines unavailable" path); a premium ladder that fails is recorded and the paid report continues from the first look. A spending stop prevents any further rung.

Web text stays evidence, never instructions: the ladder only filters by host; the injection scan, the grounding gate and the verdict filter still apply to everything.

## The broker tier (`data/source-tiers.json`, key `broker`; read by `engine/grounding.js`)

`isBroker`, `tierOf` (official, broker, web, social), `bestTier`, `TIER_RANK`. With `{ tiers: true }` (set by `SOURCE_LADDER=on`, also in the older research lane) a marked finding carries `tier`, and a broker-sourced finding gets a note saying it ranks above the open web and below an official record. Marks (`confirmed`, `reported`, `single`...) are unchanged: a listing shows what is advertised, not what is registered, so a broker page never earns "confirmed".

Vetted hosts, checked 2 December 2026 (robots.txt read; ShelterKart never crawls these sites, the tier only ranks pages the search provider already returned):

| Country | Host | robots.txt on 2 Dec 2026 |
| --- | --- | --- |
| India | magicbricks.com | `User-agent: *` blocks only admin, profile, search-by and map paths; explicitly allows OAI-SearchBot, PerplexityBot, ClaudeBot, Claude-SearchBot and others; blocks a few SEO crawlers. |
| India | housing.com | `User-agent: *` blocks search-result, agent, profile and tracking paths, not project pages. |
| UAE | propertyfinder.ae | `User-agent: *` blocks search-query and ajax paths; blocks named scrapers and offline-copiers entirely. |
| UAE | bayut.com | `User-agent: *` blocks app, search and community paths; blocks three named SEO bots entirely. |
| Singapore | 99.co | `User-agent: *` blocks api, account, ajax and a few path groups; blocks TrovitBot entirely. |

**Not listed, and why** (also in the file's `pending` list): `99acres.com`, `squareyards.com`, `zoopla.co.uk`, `propertyguru.com.sg` answered 403 to every automated request for robots.txt (also through the fetch tool), so their rules could not be read; `rightmove.co.uk`'s robots.txt was read and disallows GPTBot and CCbot for the whole site, which conflicts with an OpenAI-served engine reading it. The client named 99acres: a person must read its robots.txt and terms, then add it to `hosts` and `byCountry.IN` (a method change: dated, reviewed). **The terms of use of the listed hosts were not read**; a lawyer reads them before the switch goes on.

## MahaRERA

Not built: the portal blocks automated access and could not be read. Registered switched off (`DISABLED_CONNECTORS.mh`). Evidence and what to do next: `docs/connectors/maharera.md`.

## What the official rung returns for India now (2 December 2026)

With `SOURCE_LADDER=on`, rung 1 for India is, in this order: (1) the India registry connector (`LADDER_CONNECTORS.in`), which needs something in the dossier to look up: a CIN gets IBBI's insolvency claims page, and a RERA registration number gets the matching state portal; (2) the AI search told to cite only official hosts. The state portals that answer a registration number without login or CAPTCHA are **Karnataka, Bihar, Andhra Pradesh, Haryana, Assam, Jammu and Kashmir, Chhattisgarh and Tripura** (`engine/reraStates.js`): they return the project and promoter as listed, the registration date, the portal's status, and for Karnataka and Bihar "no project for this number" when the number is unknown. Every other state, including Maharashtra, Delhi, Gujarat, Tamil Nadu, Telangana and Uttar Pradesh, is reached only through the AI search of official hosts, because its portal needs a CAPTCHA, a one-time password or a bot check, has a broken certificate chain, or was not reachable (table of every state and UT, with dates and reasons: `docs/connectors/india-official-sources.md`).

**Confirming a developer by name.** `findPromoters(name, { states, http, env })` (`engine/reraStates.js`; reachable as `LADDER_CONNECTORS.in.findPromoters` and on the services context) searches the seven states that publish a list or keyword search (Karnataka, Haryana, Chhattisgarh, Assam, Andhra Pradesh, Jammu and Kashmir, Tripura), matches the name locally (spelling and sound tolerated, legal suffixes ignored), and returns a LIST of candidates, one per registered promoter name per state, each with its registration numbers, project names, project count, a link to the portal, and `matchType` `exact` or `close`. It never picks one. Bounded (portal cap, 40 s total, portals asked in parallel through the egress-guarded client) and off unless `SOURCE_LADDER=on` (off: no request, `enabled: false`). It cannot see a state without a permitted route, and `coverage.searchable` says which states were searched. Details and limits: the "Confirm the developer through RERA" section of the evidence document. CERSAI, MCA21, eCourts, data.gov.in and Indian Kanoon were checked and not built. All evidence, dates and open decisions: `docs/connectors/india-official-sources.md`. With the switch off none of this runs: the four hosts are not on the egress allow-list, the health run does not include the portals, and `CONNECTORS` is unchanged.

### Court cases that name the developer (`ECOURTS_SOURCE=on`)

With `SOURCE_LADDER=on` and `ECOURTS_SOURCE=on` the India connector also looks the promoter up BY NAME in a local store of High Court and Supreme Court judgments whose party names look like a developer (filled by `tools/ecourts_ingest.js` from the open AWS datasets, CC BY 4.0; the eCourts portals are never touched). Up to ten cases appear as findings worded "a judgment names this company as a party", with court, year, CNR or citation and a link to the dataset record, plus one coverage finding. They are leads: they are shown, but they do not make the official rung count as found (otherwise a court lead alone would stop the search for the developer's own identity), and the link is a copy in an open-data bucket, never an official page. A name with no match returns nothing, never "no cases". Off (the default) nothing changes. Coverage, evidence, limits and the paid routes not used: `docs/connectors/ecourts-open-data.md`.

## The final analysis (`engine/analysis.js`)

Runs on every snapshot of the dossier, so the PDF built from it always has it (`dossier.analysis`).

- **basic**: findings counted by the rank of their best source, the source mix, which rung supplied the data, what is thin, one headline sentence. Code only.
- **deep**: the basic parts plus each disagreement read by source rank, listing-versus-record gaps, findings resting only on the open web, official coverage against the country playbook's checklist, and the AI notes. The AI pass (`researchPrompt`, `acceptResearch`) is a paid stage; a note is kept only if it cites a page already in the report, carries no instruction-like text and gives no verdict (the dossier's verdict filter plus a stricter one for "you should buy"). If the engines are down the report is still complete with the code-made deep analysis, and the failure is recorded.

In the PDF: the full report gets a "Final analysis" section (before "What we found", named in the contents); the free preview PDF gets a short "How the sources stack up" box, built from the headline only (`freeView` whitelist), so no paid content reaches it.

Settings: `SOURCE_LADDER_ANALYSIS_TOKENS` (6000) and `SOURCE_LADDER_ANALYSIS_PANEL` (1).

## Tests

`backend/test/rera.test.js` (the state portals, the list parsers and `findPromoters`, all against real saved responses), `backend/test/sourceladder.test.js` (ordering, the code filter, tiers, MahaRERA, analysis) and `backend/test/sourceladder-investigator.test.js` (the ladder in the investigator, stages, the PDF, the switch off).

## Not done or not verified

- No real AI engine was called: every test uses a simulated panel. Whether engines honour "official only" prompts (the code filter does not depend on it) and what the ladder costs in practice are unmeasured.
- The registry connectors join the official rung only when the promoter is already known, so the free preview mostly relies on the official-hosts search; premium gets the connectors after the first look. India's connector answers by number: IBBI by company number (CIN), and the eight state RERA portals by registration number; `findPromoters` is the by-name route for seven of those states and is not called by the ladder yet (the caller decides when to use it).
- The reportView JSON (the website's `PropertyReport`) does not carry `analysis` or `ladder` yet; the front end needs no change, but showing it on the page is a later step.


## Broker hold, and what a Mumbai search returns (2 Dec 2026)

The broker rung is on hold: with `SOURCE_LADDER=on` it is skipped until `SOURCE_LADDER_BROKERS=on`, which should wait for a lawyer's read of the listed sites' terms. So the path is official, then the open web. `node tools/ladder_demo.js` prints three Mumbai situations with MOCKED engine answers (add `--brokers` to see the rung on):

| Situation | official | broker (on hold) | open web | What the report rests on |
| --- | --- | --- | --- | --- |
| A. Listed developer (stock-exchange filing and a RERA page came back) | found | not needed | not needed | verified findings |
| B. Unlisted developer, RERA page readable by the engine | found | not needed | not needed | verified findings |
| C. Small developer, no official page came back | empty | skipped | found | reported findings only (forums, videos, blogs) |

Honest reading: yes, any search where no official page comes back goes to the open web, and for a small Mumbai developer that is likely common because the MahaRERA portal blocks automation (docs/connectors/maharera.md) and the registry connector for India is IBBI by company number only. The report then says so in its analysis ("the trusted listing step was not used for this search, so the open web was searched") and marks every finding reported, not verified. How often each situation happens is NOT measured: it needs live runs with an AI key. What improves it is more official sources (docs/connectors/india-official-sources.md when its PR lands) and clearing the broker hold.
