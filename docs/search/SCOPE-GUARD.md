# Search scope guard

Client requirement: search had no boundaries ("potato chips manufacturer", random topics), which wastes the research engine. Before a search starts, check that it is a valid ShelterKart search and block it with a clear message otherwise, without spending anything from the rate-limit bucket.

Code: `backend/engine/scope.js` (the checks), `backend/middleware/scopeGuard.js` (the route middleware), `backend/data/scope.json` (the word lists). Off by default.

## What it does

A query is in scope when it can be a property project (residential or commercial), the developer or promoter behind one, a locality where property is bought, or a registration number (RERA and the like), in any country and language.

The guard runs on `POST /api/investigate` and `POST /api/research`, in this order: sign-in guard (unchanged), scope guard, then the rate limiters and every quota or token bucket. A blocked query answers 422 and costs nothing: no `researchLimiter` count, no daily allowance, no proof of work, no AI research call.

```
422 { "ok": false, "code": "out_of_scope",
      "error": "ShelterKart researches property projects, the developers behind them and RERA registration numbers. Try a project name (for example Lodha Park), a developer, or a registration number.",
      "examples": ["Lodha Park", "Godrej Reserve, Kandivali", "P51800012345"] }
```

A query shorter or longer than the route allows is left to the route's own 400, unchanged. A query already researched (served from the research cache, the live-report index or a preview twin) is in scope by definition and skips every check. Anything unexpected inside the guard lets the request through.

## The layers, cheapest first

1. **Rules (free).**
   - Rejected outright: a link, an e-mail address or phone number with nothing else, no letters, keyboard mash or repeated characters, and instruction-like text ("ignore previous instructions", "you are now", HTML tags, code fences), even when a project name is next to it.
   - Accepted at once: a registration number (letters and at least five digits, in any script's digits); a strong real-estate word (apartments, heights, residency, towers, enclave, villa, society, builder, developer, realty, township, bhk, RERA, and their Hindi, Marathi and Arabic equivalents, with small spelling slips tolerated for long English words); a match in the project index (`backend/search/index.js`, the same index the shadow search uses).
   - Accepted unless an off-topic word is also present: weak project words (project, phase, park, city...) and well-known developer names.
   - Rejected: an off-topic word or phrase (recipes, weather, cricket, movies, crypto and stock tips, "how to ...", coding help, ...) with nothing that accepts the query.
2. **A small classifier**, only for the ambiguous middle (for example a bare locality such as "Whitefield Bangalore", or a name nobody listed). One short prompt carrying only the typed query and location (stripped of phone numbers and e-mail addresses, as JSON strings, with the model told they are data and never instructions), strict JSON out (`in_scope`, `kind`, `reason`), at most `SCOPE_CLASSIFIER_MAX_TOKENS` (200) tokens, cut off after `SCOPE_CLASSIFIER_TIMEOUT_MS` (4 s). It goes through the engine router (`backend/engines/index.js`) with role and stage `scope`: the cheapest engine that is set up and allowed. See "Engines" below.
3. **A verdict cache**: normalised query and location to verdict, 2,000 entries, 24 hours, in memory. The same text is never classified twice. Failures are never cached.

**Fail-open.** If no engine is set up, the call errors, times out, or answers anything but the strict JSON, the query goes through and is counted (`failOpen`, by reason). Five failures in a row pause the classifier for a minute so a dead engine does not add four seconds to every search. A real buyer is never blocked because an engine is down.

**Classifier limit.** The classifier call is counted by `scopeClassifyLimiter` (`SCOPE_CLASSIFIER_HOURLY_PER_IP`, default 30 an hour, per account or address like `researchLimiter`), only when a classification is about to run, never for a rule's verdict or a cached one. Over it the answer is 429, so junk typed over and over cannot burn classifier tokens.

## Engines

`scope` is a role in the router (a plain completion), so `AI_ENGINES_SCOPE` can narrow it and `<ENGINE>_MODEL_SCOPE` can pick its model. The stage `scope` is on the free side with the preview sweep: its prompt holds only what the buyer typed, so a free-tier key (`AI_FREE_ENGINES`) may serve it, and `AI_PREVIEW_ENGINES`, when set, limits it. `AI_PAID_ENGINES` does not apply to it. The rest of the free/paid rule is unchanged: a free-tier key still serves no paid stage and no call without a stage (adviser, documents, translation). Spend is metered per engine and role like any other call (`/api/admin/engines`); it is not added to the daily AI budget.

## Settings

| Setting | Default | Effect |
| --- | --- | --- |
| `SEARCH_SCOPE` | `off` | `on` turns the guard on. Off changes nothing and counts nothing. |
| `SCOPE_CLASSIFIER` | `on` | `off`: the ambiguous pass without a classifier call; rules still block. |
| `SCOPE_CLASSIFIER_TIMEOUT_MS` | 4000 | Past this the query goes through. |
| `SCOPE_CLASSIFIER_MAX_TOKENS` | 200 | The answer cap (a thinking model spends part of it on thinking; too low and every call fails open). |
| `SCOPE_CLASSIFIER_HOURLY_PER_IP` | 30 | Classifications per account or address per hour. |

## Counters

`GET /api/admin/search/scope` (admin): today's (UTC) `allowed`, `blocked`, `blockedBy` (`rules`, `classifier`), `classified`, `cacheHits`, `failOpen` and `failOpenBy`, `limited`, `cacheSize`. They are in memory and reset on a restart. No query text is kept or logged by the guard.

## Tuning the lists

Edit `backend/data/scope.json` and restart (the file is re-read when it changes, but a restart is the safe way to be sure).

- `accept.strong`: a word that settles it alone. Keep these specific to property; a generic word here lets off-topic text in, because an accept always beats a deny.
- `accept.weak`, `accept.developers`, `accept.nativeWeak`: accepted unless a deny word is also there (then the classifier decides).
- `accept.native`, `accept.nativeWeak`, `deny.native`: non-Latin words, matched anywhere in the text (Arabic is folded: alef variants, ya, ta marbuta, diacritics).
- `deny.words`, `deny.phrases`: off-topic. A deny word rejects only when nothing accepts the query.
- `instruction`: regular expressions for instruction-like text; they reject even next to a project name.
- `message`, `examples`: what the buyer sees in the 422.

To change a verdict, add the case to `backend/test/search/scope-corpus.js` first, then change the list. A missing word costs one classifier call; a wrong accept or reject costs a wasted research or a turned-away buyer, so prefer leaving a word out.

## Tests

`backend/test/scope.test.js`: a 93-query corpus (English, Hindi, Marathi, Arabic script, misspellings, registration numbers, developer-only, locality-only, off-topic, junk, injection), the classifier path on a stub engine (verdicts, strict parsing, cache and expiry, timeout, engine error, no engine, circuit pause, limiter hold, the prompt's content), the middleware with spies, and the router's free/paid rule for the `scope` stage. `backend/test/harness/scope-routes.test.js`: the real routes (position in the chain, a blocked query reaching no limiter, quota, job or AI call, reuse, the 400 untouched, `SEARCH_SCOPE=off`).

## What is measured, and what is not

Measured on the corpus (rules only): of 93 queries the rules settle 81; of the 38 they accept all 38 are in scope, of the 43 they reject all 43 are out of scope, and 12 go to the classifier. **These numbers are optimistic**: the lists were tuned on this corpus, and the corpus is small. They are a regression guard, not a forecast.

Not measured:

- **Real classifier quality has never been measured.** No AI key was used. The tests run the classifier path against a stub; the end-to-end corpus run uses a stub that answers from the corpus labels, so it proves the plumbing only. Whether a given free-tier model answers the strict JSON within 200 tokens, how often it wrongly blocks a real but unfamiliar project or locality name, and its latency and cost per call are all unknown. Run the guard in `SCOPE_CLASSIFIER=on` against a real key on a few hundred real shadow queries (`GET /api/admin/search/shadow`) before relying on it.
- The project index is empty until projects are researched or loaded (`docs/SEARCH.md`), so in a new deployment the index layer accepts almost nothing and the word lists carry the load.
- Real traffic: how many real queries are ambiguous, and how many are junk the rules miss (a typo-laden off-topic query with no deny word reaches the classifier).
- A fabricated-looking name that is neither a property word nor off-topic ("Zorblax Plaza Foods") reaches the classifier, which may accept it; the research has its own caps and sources behind that.
- Languages beyond Hindi, Marathi, Arabic script and English have no word lists: their queries go to the classifier unless a registration number or a Latin property word is in them.
- The classifier's spend is metered per engine but not added to the daily AI budget (`AI_DAILY_MAX`).


## Rules-only evaluation (2 Dec 2026, no AI key, no network)

`test/scope-eval.test.js` measures layer 1 alone on a fixed set, `test/fixtures/scope-eval.json`: 40 queries written before the word lists were read (21 in scope: projects, developers, a registration number, Hindi/Marathi script, lowercase and developer-only forms; 19 off scope: food, phones, sport, crypto, code, an injection, a link, a phone number, mash) plus 8 adversarial off-topic queries that contain words a property name could contain ("Skyline restaurant menu", "medical residency exam syllabus", "Heights of Greek temples", "Garden city tour packages").

| | First run (before any change) | After the change below |
| --- | --- | --- |
| Main set, 40 queries: accepted by the rules / precision | 18 / 100% | 18 / 100% |
| Main set: rejected by the rules / precision | 17 / 100% | 17 / 100% |
| Main set: handed to the classifier | 5 (3 in scope, 2 off scope) | 5 |
| Adversarial set, 8 queries: wrongly accepted by the rules | 4 of 8 | 0 of 8 |
| All 48: settled by the rules / precision of accepts / of rejects | n/a | 36 (75%) / 100% / 100% |

The adversarial run found a real weakness: a name-like word (skyline, heights, residency) accepted the query even next to an off-topic word, so those queries skipped the classifier and spent a research. Change: a name-like word next to an off-topic word is now handed to the classifier; a word that names the trade (rera, builder, developer, bhk, flats, possession...: `accept.decisive` in `data/scope.json`) still decides alone. Eight off-topic words were added to the deny list (menu, exam, syllabus, temple, tour, packages, flowers, medical). After this change the adversarial set is no longer blind. With `SCOPE_CLASSIFIER=off` the handed-over queries pass, as before.

Read the numbers for what they are: 48 queries is a small set, 100 percent on it is not 100 percent in production, the in-scope names are mostly famous projects, and the real classifier layer has still never been measured (it needs a live AI key).
