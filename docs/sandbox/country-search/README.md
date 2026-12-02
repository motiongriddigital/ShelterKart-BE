# Country and developer search: sandbox run (3 December 2026)

What was run, inside Docker only (nothing on the host), with no paid API key:

- **Back end**: this branch, `node server.js` in a `node:22-slim` container, with `SEARCH_COUNTRY_STRICT=on`, `SEARCH_DEVELOPER_CHECK=on`, accounts off, real PDF printing (Chromium in the container). The AI engine is a stub (`tools/e2e/ai-stub-country.js`) that knows four fictional projects (UK, India, US, UAE) and deliberately answers with the project it knows **whatever country the prompt asked for**, so what is tested is the server's own country check. Four companies named "DGS" were loaded into the project index.
- **Front end**: `fix/country-search` of ShelterKart-FE (the real Next.js app, `next dev`), once with `NEXT_PUBLIC_DEMO_MODE=false` (live: the real back end) and once in demo mode.
- **Browser**: Chromium driven by Playwright (`tools/e2e/country-browser.js`), clicking the real country buttons and the real search box, sharing the front end's network namespace so the site is `http://localhost:3000`.
- **How to repeat**: `FE_SRC=<front end checkout> tools/e2e/country-sandbox.sh` (own network and containers named `skcountry-*`, removed at the end; set `KEEP_CACHE=1` to keep the npm and browser volumes between runs).

## Live mode: 18 of 18 checks passed

| | Check |
| --- | --- |
| pass | the back end is up with its project index |
| pass | four companies named DGS (1 to 4 projects each) are loaded into the project index |
| pass | India + Hubtown Celeste: the report page opens |
| pass | the report page offers the PDF and the download is a real PDF |
| pass | UK + Hubtown Celeste: "not in United Kingdom" with the message from the server and a card for India |
| pass | one card, not two: the research and ShelterKart's own records are merged |
| pass | the card shows developer, place, registration number and the source |
| pass | confirming opens a report for the Indian project (a new search, in India) |
| pass | and only now the PDF can be downloaded |
| pass | UK + Canary Wharf Riverside: found, the report page opens |
| pass | US + Hudson Yards Residences: found, the report page opens |
| pass | UAE + Palm Jumeirah Residences: found, the report page opens |
| pass | US + Palm Jumeirah Residences: not found in the US, card for the United Arab Emirates |
| pass | "DGS Developers" in India: "Which one are you looking for?" with several company cards |
| pass | each card has legal name, city, country, number of projects and source (state and registration number too when the source is a RERA register: see the unit tests) |
| pass | choosing one company researches that company only and opens its report |
| pass | a name that is not a developer: stopped with a clear message, no report, no PDF |
| pass | no script errors in the page |

Screenshots (the search card, and the country row showing which country was picked):

- `live-01-in-picked.png` (+ `live-01-in-picked-country.png`, the country row)
- `live-02-in-hubtown-report.png`
- `live-03-uk-hubtown-not-found.png` (+ `live-03-uk-hubtown-not-found-country.png`, the country row)
- `live-04-uk-hubtown-confirmed-report.png`
- `live-05-uk-found.png`
- `live-06-us-found.png`
- `live-07-uae-found.png`
- `live-08-us-palm-not-found.png` (+ `live-08-us-palm-not-found-country.png`, the country row)
- `live-09-in-dgs-which-one.png` (+ `live-09-in-dgs-which-one-country.png`, the country row)
- `live-10-in-dgs-confirmed-report.png`
- `live-11-in-not-a-developer.png` (+ `live-11-in-not-a-developer-country.png`, the country row)
- `live-12-uk-off-topic.png` (+ `live-12-uk-off-topic-country.png`, the country row)

Downloaded in the browser from the report page: `live-download-2.pdf` (India, found) and `live-download-4.pdf` (UK pick, confirmed Indian project): both start with `%PDF`.

## Demo mode: 7 of 7 checks passed

| | Check |
| --- | --- |
| pass | the sample cards list the selected country first: UK shows London and not Mumbai or Dubai |
| pass | UK picked, an Indian sample typed: "Not found in United Kingdom" and a card for India, not the Indian report |
| pass | confirming the card opens the sample report of that project, in its own country |
| pass | a UK sample typed with the UK picked opens straight away |
| pass | India picked: Sky Villas lists only the Indian records (Mumbai, Pune) and none from Dubai |
| pass | United States picked: nothing in the US, so "not found" with cards for India and Dubai |
| pass | no script errors in the page |

- `demo-01-uk-picked.png` (+ `demo-01-uk-picked-country.png`, the country row)
- `demo-02-uk-hubtown-not-found.png` (+ `demo-02-uk-hubtown-not-found-country.png`, the country row)
- `demo-03-uk-hubtown-confirmed.png`
- `demo-04-uk-kensington.png` (+ `demo-04-uk-kensington-country.png`, the country row)
- `demo-05-in-sky-villas.png` (+ `demo-05-in-sky-villas-country.png`, the country row)
- `demo-06-us-sky-villas.png` (+ `demo-06-us-sky-villas-country.png`, the country row)

## What went wrong on the way, and what it was

1. First run: the browser step crashed because the page changes from the search page to the report page (a test bug, fixed).
2. The PDF download failed in the browser although the back end and the front end proxy both served a correct PDF (checked from other containers). Cause: the back end's security headers (helmet) send `upgrade-insecure-requests`, so on plain http the browser upgrades the PDF link to https on any host name except localhost. Correct in production (https), a trap in a sandbox; the browser now shares the front end's network so the site is `localhost`. No product change.
3. Real findings fixed from this run: the "not found" card lacked the registration number (the research found it but it was not copied onto the card), and the same project came back twice (the research and ShelterKart's own records): now one merged card. Both are covered by unit and route tests.

## Not covered

The AI is stubbed: real engines' compliance with the country line, real card quality and real cost are unmeasured. Mail, payments and sign-in are off in this run (covered by their own tests and `tools/e2e_flags.js`). The developer cards here come from ShelterKart's own index; RERA-sourced cards (with state and registration number) are covered by the unit tests and need the RERA connectors with `SOURCE_LADDER=on`.
