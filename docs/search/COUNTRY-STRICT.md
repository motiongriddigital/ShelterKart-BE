# The selected country, honoured strictly (and which developer)

Client requirements, 2 and 3 December 2026: (a) in the demo the United Kingdom was picked and Indian results came back, and it happens for every country; (b) a result counts only if its location matches both the query and the selected country; (c) with nothing in the country, say "not found in <country>" and offer cards for where it exists, and make the PDF only for a result the buyer confirms; (d) check that a searched term is a real builder or developer, and when several companies share the name ask which one. Contract for the front end: `docs/api/COUNTRY-DEVELOPER-SEARCH-CONTRACT.md`. Switches: `SEARCH_COUNTRY_STRICT=on`, `SEARCH_DEVELOPER_CHECK=on` (both off by default: nothing changes).

## 1. Root cause: where the country was lost (traced end to end)

| # | Where | What happens | Evidence |
| --- | --- | --- | --- |
| 1 | **Front end, live search** | The country picked on the map is stored in `usePreferences.market`, but the live search never reads it. `useCustomResearch.search` sends `{ query, location, tier }` only: no country, no market. | `ShelterKart-FE` master `src/hooks/useCustomResearch.ts` (the call), `src/store/preferences.ts` (`market`), `src/hooks/useMarketSelection.ts` |
| 2 | **Front end, the location** | `location` is `city` when it is a "real place", else the constant `DEFAULT_RESEARCH_LOCATION = 'Mumbai'`. Picking a country resets `city` to that market's first entry ("All ..."), which is not a real place, so **every country is searched as Mumbai**. | `src/constants/research.ts`; `setMarket` in `src/store/preferences.ts` resets the city to `MARKETS[market].cities[0]` |
| 3 | **Front end, demo cards** | In demo mode (the default, `NEXT_PUBLIC_DEMO_MODE !== 'false'`) `showResults` runs `matchDemoRecords(q, DEMO_RECORDS)` over all records and `groupByCountry` lists every country: the selected market is not an input. | `src/hooks/useSearch.ts`, `src/utils/demoSearch.ts`, `SuggestPanel.tsx` |
| 4 | **Back end route the front end calls** | `POST /api/custom/research` exists only on Meet's draft PR 97 (do not merge): it reads `{ query, location, market, tier }` and sends `query + location + market` as one text to the search provider. No country filter at all. It is not on `main`: against `main` the call 404s. | `origin/feat-custom-report-meet:backend/custom/customReport.js` (`searchQueryFor`) |
| 5 | **Back end on `main`, `POST /api/investigate`** | The country reached the server but only as a soft input: it fed the pause check, the daily caps, the reuse key and the country playbook. The prompts never said "only in <country>", the answer was never checked against it, and `cleanCode` accepted `UK` (not an ISO code; the playbook key is `GB`), so the UK got no playbook and no country anywhere in the prompt. | `modules/investigate.js` (`PRICING.cleanCode(b.country)`), `engine/investigator.js` (`sweepPrompt`) |
| 6 | **Back end on `main`, `POST /api/research`** | Takes `market` (a locale code) and no `country` at all. | `modules/research.js` |

So the answer to "is the country reaching the backend?": **not from the live search (1, 2), and only weakly where it does reach it (5)**. "Ignored by the ladder / AI search?": yes, nothing told the search or checked its answer. "The front end not sending it?": yes, and it also sent Mumbai.

## 2. How good search products handle it (and the choice)

- **Hard filter versus bias.** Google Places Autocomplete separates `includedRegionCodes` / `componentRestrictions` (a restriction: results must be in the countries) from `locationBias` (a nudge: results may extend beyond). Mapbox Geocoding separates `country` (a filter) from `proximity` (a bias). A selected country on a map is the buyer's explicit scope, so it is a **restriction**.
- **Did you mean / disambiguation.** Elastic and Baymard recommend offering alternatives instead of a dead end ("no results"); Zoopla's API returns a disambiguation list of candidate areas (with type and region) when a name matches several places and lets the caller choose. So a failed search shows candidates with enough detail to tell them apart, and the buyer chooses.
- **Never silently widen.** None of these widen a restricted search on their own; the user opts in.
- **Chosen:** hard filter, then "Not found in <country>", then cards of what exists elsewhere (project, developer, city, country, source, confidence), then an explicit confirm. One card shape serves both countries and same-named companies.

## 3. How it works

1. **Reading the country** (`engine/countryScope.js`): any ISO code, `UK`/`uk` (the market code), names (`United Kingdom`, `Britain`, `UAE`...). With the switch on `country` is required (400 `country_required`).
2. **Before any spend:** a typed location that is a known place of another country (Mumbai with the UK picked) is refused: 422 `location_country_mismatch`. Unknown places are never a conflict; ambiguous ones (Birmingham, London, Hyderabad) support either country (`data/places.json`).
3. **The prompt** says "Research ONLY a project located in <country>; if it exists only elsewhere, say where" and asks for `matches_elsewhere`.
4. **The answer is checked in code** (`countryScope.verify`), never on the engine's word: the country the project names decides alone, then its registration number's shape (an Indian RERA number is Indian), then the places in its location; the name must match what was typed; a typed city must match the found city. A result that cannot be placed is `unverified` and does not count.
5. **Nothing found in the country:** the job ends `not_found_in_country` with the message and cards (from the project the research found elsewhere, the engine's `matches_elsewhere`, and ShelterKart's own project index in other markets). **No report is stored, no PDF can be made, nothing more is spent** (a dossier that is not accepted is not stored as the report: found and fixed while testing, see the test "no PDF can be fetched").
6. **Confirm:** `POST /api/investigate/:ref/confirm { choiceId }` starts a new search for that card in its own country. A confirmed search is a search: it spends a token and counts against the caps. The PDF is made only for a search that is found.
7. **Developers** (`engine/developerCheck.js`, extending the scope guard: the guard labels a query `developer` when a known developer name stands alone; `searchFor: "developer"`, or company words in the name, do the same): the free sources are asked first (state RERA registers when `SOURCE_LADDER=on` and the connector exists, company registers, ShelterKart's project index). Evidence is scored 0 to 1 (weights in the module header; 0.5 and above is a real developer). Two or more different companies at or above the bar: `needs_confirmation` with a card each (legal name, city, state, country, registration id, number of projects, source), "Which one are you looking for?". One: it goes on, naming that company in the research. None could be checked (no data is not "not a developer"): the first look runs, its findings are scored (`scoreAfterFirstLook`), and below the bar the search **stops before any PDF** with "We could not confirm that ... is a builder or developer".

## 4. Coverage: what the developer check can and cannot see today

- India: state RERA registers where a permitted route exists (docs/connectors/india-official-sources.md and its successor); MCA company data has a CAPTCHA and is not used; eCourts is separate (docs/connectors/ecourts-open-data.md). So an Indian developer is checked against the states that are built, ShelterKart's index, and the first look; the biggest markets (Maharashtra, Delhi, Gujarat, Tamil Nadu, Telangana, Uttar Pradesh) may not be covered, and then only the first look decides.
- Other countries: a company register connector where one exists (`registry.js`); a company hit alone is not proof of a developer (weight 0.45).
- The project index starts empty and grows from researched projects.

## 5. Tests

`test/countryscope.test.js` (every selectable country; ambiguity; the placing matrix across eight countries), `test/developercheck.test.js` (including four different "DGS" companies), `test/countrystrict-investigator.test.js` (UK, India, US, UAE: the prompt, the check, the switch off byte for byte), `test/harness/country-flow.test.js` (the real routes: every country against every other, not found, cards, confirm, the PDF, the developer choice, the stop, the switches off). The browser run with the front end is recorded in `docs/sandbox/`.

## 6. Not measured

Real engines' compliance with the country line, how often a real project's location is left blank (it then counts as not found), and real card quality: a live AI key has never been used.
