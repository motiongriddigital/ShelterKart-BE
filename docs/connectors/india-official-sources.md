# India: official sources checked for the source ladder (2 December 2026)

Question: what does the official rung return for India today, and are there workable official alternatives to MahaRERA? Checked 2 December 2026, 16:30 to 17:20 UTC, from the build machine with `curl`, Node's `fetch` through the production egress guard, and web search. Rules applied: a connector is built only from a real response shape seen from the official source (header of `backend/engine/registry.js`); a CAPTCHA, a login, a one-time password, a bot challenge, a robots.txt disallow or a TLS error ends the attempt for that source. Nothing here bypassed any of them, no certificate check was switched off, no signup or purchase was made, no credentials were used. Agent string used for probing: `Mozilla/5.0 (compatible; ShelterKartResearch/1.0)`; the connectors send `ShelterKart-Connector/1.0`.

**Second pass (2 December 2026, 17:30 to 20:30 UTC, same rules): every state and union territory re-checked or checked for the first time, four more portals built (Assam, Jammu and Kashmir, Chhattisgarh, Tripura), and a name route added (`findPromoters`, below).** The table of every state and UT is in the section "Every state and union territory". Same agent strings. One slip is recorded: a probe was sent with `curl -k` once and was stopped by the tool guard before it ran; no request with certificate checking off was ever made.

## What the official rung returned for India before this work

Two things, both behind `SOURCE_LADDER=on`: the registry connector (IBBI's insolvency claims page, only when a CIN is known) and an AI search told to cite only official hosts (`*.gov.in` counts as official). A RERA project record in India therefore reached the report only if the AI search happened to retrieve a state portal page. MahaRERA (Mumbai) is still not built (`docs/connectors/maharera.md`); re-checked 2 Dec 2026: `maharerait.maharashtra.gov.in` still fails certificate verification (curl `ssl_verify_result=20`, the incomplete chain), and verification stays on.

## Result per source

BUILD = connector shipped (switched on only with `SOURCE_LADDER=on`). NOT BUILT = evidence below.

### (a) State RERA portals

| State | Host | Result | Evidence (2 Dec 2026) |
| --- | --- | --- | --- |
| Karnataka | rera.karnataka.gov.in | **BUILD** | robots.txt: 404 (no file, so nothing is disallowed, RFC 9309). No CAPTCHA anywhere on the search page. `POST /projectViewDetails` with `regNo=<number>` (the portal's own form) returns the result table (`approvedTable`) for a known number and the bare form for an unknown one. Real answers saved: `ka-found.html`, `ka-none.html`. The answer is the whole 6.3 MB page (the table is near its end) and took 9 to 12 s. Terms and copyright policy read: no automation clause; "material may be reproduced free of charge after taking proper permission ... the source must be prominently acknowledged". Also offers name and promoter search (same form): not built, see below. Certificate PDFs at `/certificate?CER_NO=<number>`: not fetched. A "Mahiti Kanaja" open-data link on the page answered 200 `text/html` (an application shell, no JSON shape seen): not used. |
| Bihar | rera.bihar.gov.in | **BUILD** | robots.txt: `User-agent: *` / `Allow: /`. "Verify registration" page (`Rptverifyregistration_project.aspx`, ASP.NET): GET the form, post the number back with its hidden fields, no CAPTCHA, no login. Answers promoter, project, number, date, "Approved Project!", or "Invalid Registration Number!". Saved: `br-form.html`, `br-found.html`, `br-none.html`. Copyright policy: reproduction "after taking proper permission", source to be acknowledged. |
| Andhra Pradesh | rera.ap.gov.in | **BUILD** | robots.txt: 404. "Approved projects" keyword search (`Reports/ApprovedProjectSearch.aspx`) accepts the registration number as the keyword, no CAPTCHA, no login. Grid row or "No Data found on your entered text". Saved: `ap-form.html`, `ap-found.html`, `ap-none.html`. Terms: use implies acceptance, no automation clause; copyright: "may not be reproduced partially or fully, without due permission from NIC ... source must be appropriately acknowledged". |
| Haryana | haryanarera.gov.in | **BUILD** | robots.txt: 404. `GET /admincontrol/registered_projects/1` is one static 2.6 MB page of all 1,139 registered projects (1.8 s), no CAPTCHA; the row is found by its number. No miss message exists, so an absent number produces nothing. Saved (trimmed to head and 3 rows): `hr-list.html`. The Terms of Use page was reachable but its text held no clause; read nothing on automation. |
| Uttar Pradesh | up-rera.in | NOT BUILT | robots.txt: `Disallow: /cgi-bin/` only. The project search (`/project`) asks for a mobile number and a one-time password. `/projects` is a 15 MB page that had not finished after 45 s. No usable per-number lookup. |
| Tamil Nadu | rera.tn.gov.in | NOT BUILT | robots.txt disallows `/uploads/` and `/*.pdf$`. The list pages (`/building/list-project` and siblings) returned 200 with no project table in the HTML, so no response shape was seen. `tnrera.in` is a parked domain, not the regulator (do not cite it). |
| Gujarat | gujrera.gujarat.gov.in | NOT BUILT | robots.txt: 404. An Angular single-page app; its JavaScript bundle references a Captcha; no data endpoint was seen. |
| Telangana | rera.telangana.gov.in -> rerait.telangana.gov.in | NOT BUILT | The project search page (`/SearchList/Search`) carries a CAPTCHA image. |
| Punjab | rera.punjab.gov.in | NOT BUILT | The public project page has CAPTCHA fields on every search tab. |
| Rajasthan | rera.rajasthan.gov.in | NOT BUILT | Reachable (200), an Angular single-page app; no data endpoint seen, no shape. |
| Kerala | rera.kerala.gov.in | NOT BUILT | robots.txt allows all, but the site answers HTTP 503 with a JavaScript bot challenge (Prophaze). A bot check is not passed. |
| Goa | rera.goa.gov.in | NOT BUILT | robots.txt: 404. The linked project pages are of the "ViewRegOTP" kind (one-time password implied); not opened further. |
| Delhi | rera.delhi.gov.in | NOT BUILT | Connection timed out twice (12 s). |
| West Bengal | wbhira.gov.in, rera.wb.gov.in, wbrera.gov.in | NOT BUILT | Host not found, or no answer. |
| Maharashtra | maharerait.maharashtra.gov.in | NOT BUILT | Incomplete certificate chain, verification stays on (see `maharera.md`). |
| Assam | rera.assam.gov.in | **BUILD** | robots.txt: 404. Terms of Use (`/login/terms_of_use`, NIC text): reproduction "after taking proper permission", source acknowledged, no automation clause. `GET /admincontrol/registered_projects/1` is one 4.1 MB page (11 s) of 1,342 rows in the same NIC list software as Haryana: number, project, promoter, location, district, approved and expiry dates. No CAPTCHA, no login. Saved (head and 12 rows): `as-list.html`. |
| Jammu and Kashmir | rera.jk.gov.in | **BUILD** | robots.txt: 404. Same list page and software (60 KB, 7 projects today: certificate number, project ID, project, builder, location, district). Terms of Use same NIC text as Assam. Saved whole: `jk-list.html`. |
| Chhattisgarh | rera.cgstate.gov.in | **BUILD** | robots.txt: 404. `GET /Approved_project_List.aspx` is one 11.5 MB page (2.8 MB compressed, 14 to 22 s) of 2,192 approved projects: project, registration number, authorised name, promoter, type, district, approval and proposed end dates. The "captcha" strings in the page belong to a login box script; the list needs none. Terms of use and Disclaimer pages read: no clause on automation or reproduction. Saved (head and 8 rows): `cg-list.html`. |
| Tripura | reraonline.tripura.gov.in | **BUILD** | robots.txt: 404 (application server error page). `GET /viewApprovedProjects` is one 300 KB page of all 247 approved projects: project, address, registration number, promoter, promoter type, property type, land area. No CAPTCHA, no login. The state site's copyright policy (rera.tripura.gov.in) allows reproduction free of charge with the source acknowledged; the application's own terms were not found. Saved (first 6 projects): `tr-list.html`. |

Name search, second pass: **a name route is built, but only as `findPromoters`** (below), which matches names locally against a list or a keyword result and returns every distinct promoter, never one guess. A lookup by name still never produces a finding about a project; only a registration number does.

Found today and used for the name route: Karnataka's search page embeds, for its own autocomplete, four parallel lists (acknowledgement number, registration number, project name, promoter name) of 10,155 entries (7,476 distinct promoter spellings; about 1,000 entries have no registration number yet). Saved (13 entries): `ka-list.html`. Andhra Pradesh's keyword search also matches the promoter's name (keyword "builders": 685 rows, one 1.6 MB page, no paging). Saved (7 rows): `ap-names.html`.

### (b) data.gov.in

NOT BUILT. `www.data.gov.in/robots.txt` is `User-agent: *` / `Disallow: /` (2 Dec 2026), so the site is closed to automation. `api.data.gov.in/resource/<id>` answers HTTP 400 `{"error": "Authorization field missing"}`: the API needs a key from a signup, which was not done. The only RERA resource found by search is "State/UTs-wise RERA implementation progress report" (counts per state, as of 19 March 2022), and its page says the API for it does not exist (a "Request API" form). **Open decision for the owner:** an API key would unlock only state-level totals, not per-project records; not worth a signup for this purpose. The MoHUA "RERA tracker" PDFs are also counts, not projects.

### (c) CERSAI

NOT BUILT. `cersai.org.in` robots.txt: 404; the home page is reachable. Secondary sources (not the official pages) say its public search of security interests costs about 10 rupees plus GST per search. A paid search is not freely public; nothing built. **Open decision:** whether a per-search fee is acceptable and, if so, how it would be paid and accounted for.

### (d) MCA21 company master data

NOT BUILT. `www.mca.gov.in` answered HTTP 403 to automation for both `/robots.txt` and the master-data page. Master data lookups need a CAPTCHA, and full documents are paid. Not attempted beyond the 403.

### (e) eCourts and Indian Kanoon

NOT BUILT. eCourts case-status search (`services.ecourts.gov.in`) is reachable but its page carries a CAPTCHA (`captcha_image`, CNR captcha block). Indian Kanoon: the site's robots.txt disallows only listed cached and document paths and the search page was reachable, but the machine-readable route is the paid API (`api.indiankanoon.org` answers "Authorization field missing" and has a pricing page), and the website's own terms (`/members/terms/`) were not read in full. A court-case search by company name also cannot tell two companies with similar names apart. **Open decision:** read Indian Kanoon's terms, and decide on the paid API if court records are wanted.

## What was built

`backend/engine/reraStates.js`: eight connectors (`ka`, `br`, `ap`, `hr`, and from the second pass `as`, `jk`, `cg`, `tr`), each with a parser written only from the saved fixtures in `backend/test/fixtures/rera/`. The four list connectors read the whole list page and find the row by number (header-driven columns, comments in the page ignored); an absent number says nothing, because a list page cannot prove it is complete.

- Looked up by registration number only, and only a state a number can belong to (Karnataka `PRM/KA/RERA/...`, Bihar `BRERAP...`, Andhra Pradesh `P` plus 11 digits starting 01 to 26, Haryana `RERA-PKL-...` or `HRERA-PKL-...`, Assam `RERAA KM 100 OF 2022-2023`, Jammu and Kashmir `RERA-JK-JMU-6-2026` or `RERA-JK-84-2026`, Chhattisgarh `PCGRERA` or `P3CGRERA` plus 12 or 13 digits, Tripura `PRTR` plus 8 digits). A MahaRERA-shaped number (`P519...`) contacts no portal.
- "No project for this number" is said only where the portal answers it unambiguously (Karnataka, Bihar), worded as what the search returned ("may be mistyped or issued by another authority"), never as a verdict. Andhra Pradesh shares the `P` + 11 digit shape with Telangana, and Haryana's list has no miss message, so those two stay silent when the number is absent.
- A page that is not understood (changed layout, error page, status other than 200, a row for another number, a body over 16 MB) produces no finding.
- Text from a portal (project and promoter names, status, place) is promoter-written: markup, control characters and links are stripped, length is capped, and text that reads like an instruction (`connectors/untrusted.js`) is dropped and the claim says so.
- Bounded: at most 3 numbers per lookup, one portal request per number (two for the postback portals), 12 s per request, 30 s for the whole India check (`INDIA_OFFICIAL_BUDGET_MS` overrides it).
- Wiring (all gated by `SOURCE_LADDER=on`): `LADDER_CONNECTORS.in` in `engine/registry.js` runs IBBI first, then the portals, and is merged over `CONNECTORS` only in `services/liveReports.js` (the ladder's registry function). `CONNECTORS`, the research lane, `engine/markets.js` and the nightly health run are unchanged with the switch off; `services/registry.js` adds the four hosts to the egress allow-list and the portals to the health run only when the switch is on. Hosts are `*.gov.in`, already official in `data/source-tiers.json`, so that file is unchanged.
- Health: per-portal canaries (`RERA_CANARIES`, markets `in-ka`, `in-br`, `in-ap`, `in-hr`, `in-as`, `in-jk`, `in-cg`, `in-tr`) look up one number read from the portal itself and read robots.txt for the paths used; a portal confirmed down is not asked (the usual two-failure rule).
- `data/registers.json`: eight entries, `confirmed: false`, noting the copyright wording above.
- The registry client (`engine/registryHttp.js`) accepts an optional per-request `timeoutMs` (capped at 40 s); the three big list pages ask for 30 s (the default stays 12 s for everyone else). Nothing else in the lane changed.

## Verified live on 2 Dec 2026 (production egress guard, TLS verification on)

Known numbers found on all four portals, an unknown Karnataka number and an unknown Bihar number answered as described, the Andhra Pradesh unknown number stayed silent, and the four canaries passed. Timings: Karnataka 9 to 12 s, Bihar under 1 s, Andhra Pradesh about 2 s, Haryana about 2 s. Second pass: the Assam, J&K, Chhattisgarh and Tripura pages and Karnataka's embedded list were fetched live on the same day (Assam 11 s, J&K 0.3 s, Chhattisgarh 14 to 22 s, Tripura under 2 s, Karnataka 10 s) and the saved fixtures are cut from those real responses; the connectors themselves were exercised against the fixtures only (the production egress guard was not run for the new four).

## Every state and union territory (checked 2 December 2026)

BUILT = a connector reads a route the portal serves without login, CAPTCHA, one-time password, bot check or TLS error. Hosts that did not resolve were also tried under the spellings secondary guides give. "robots.txt 404" means no file, so nothing is disallowed (RFC 9309). Times are UTC, 17:30 to 20:30.

| State or UT | Status | Evidence (2 Dec 2026) and why |
| --- | --- | --- |
| Andhra Pradesh | built | rera.ap.gov.in; number lookup and, now, promoter keyword search (685 rows for "builders", no CAPTCHA). |
| Arunachal Pradesh | not built | `rera.arunachal.gov.in` does not resolve; guides give only `www.arunachalpradesh.gov.in` (the general state site). No RERA portal found. |
| Assam | built | rera.assam.gov.in, list page, 1,342 rows (above). |
| Bihar | built | rera.bihar.gov.in, number lookup only (the verify page has no list or name search). |
| Chhattisgarh | built | rera.cgstate.gov.in, approved-projects list, 2,192 projects (above). |
| Goa | not built | rera.goa.gov.in: robots.txt 404; the home page search form (project or agent name, district) carries a CAPTCHA image (`captcha.jpg`); "View registration" asks for an e-mail one-time password. |
| Gujarat | not built | gujrera.gujarat.gov.in: robots.txt 404 (re-read today); the PR 108 finding stands (Angular app, bundle references a CAPTCHA, no data endpoint seen). Bundle not re-opened. |
| Haryana | built | haryanarera.gov.in, list page, 1,139 rows; now also a promoter source. Gurugram's own authority (hareraggm.gov.in) was opened: its public search takes a five-digit "Project TempID", there is no name search or list, and the other routes are logins. Not built. |
| Himachal Pradesh | not built | hprera.nic.in: robots.txt path serves an HTML error page (no file). The dashboard has a project search by name, registration number or promoter that needs no login or CAPTCHA (`GET /PublicDashboard/GetFilteredProjectsPV`), but every query tried, including the form's own empty default and every district ticked, answered "No Registered Project(s) match your search criteria". No real result row was seen, so no parser. (hprera.in is a news blog, not the regulator; do not cite it.) |
| Jharkhand | not built | `jharera.jharkhand.gov.in`: certificate chain not verifiable (`ssl_verify_result=20`); verification stays on. `jrera.jharkhand.gov.in` does not resolve. |
| Karnataka | built | rera.karnataka.gov.in, number lookup and, now, the embedded list as a promoter source. |
| Kerala | not built | rera.kerala.gov.in: robots.txt allows all, but the site still answers HTTP 503 with a JavaScript bot challenge (re-checked today). A bot check is not passed. |
| Madhya Pradesh | not built | rera.mp.gov.in and www.rera.mp.gov.in: the TLS handshake is refused by a modern client ("unsafe legacy renegotiation disabled"); no page read. |
| Maharashtra | not built | maharerait.maharashtra.gov.in: incomplete certificate chain (`ssl_verify_result=20`). maharera.maharashtra.gov.in answers HTTP 403 to automated requests including robots.txt. maharerait.mahaonline.gov.in and maharera.mahaonline.gov.in: connection failed. See `maharera.md`. |
| Manipur | not built | `rera.manipur.gov.in` does not resolve; guides name only the e-services portal (`eservicesmanipur.gov.in/eda`), which is not a RERA project list. |
| Meghalaya | not built | `rera.meghalaya.gov.in` and `meghalayarera.gov.in` do not resolve; a secondary guide says the state site is not fully functional. No portal found. |
| Mizoram | not built | rera.mizoram.gov.in answers 404 at its root. The department site (udpa.mizoram.gov.in, robots.txt allows all) has RERA pages (about, registration, legal authority, complaint) and no project list. |
| Nagaland | not built | `rera.nagaland.gov.in` does not resolve; no RERA portal found. |
| Odisha | not built | rera.odisha.gov.in is an Angular app (robots path serves the app shell). Its data calls go to `reraapps.odisha.gov.in/pms/api/...`; one call to the listing endpoint answered `{"status":400,"message":"Token Mismatch"}` inside a signed envelope, i.e. it wants a request token the app computes with a key shipped in its script. Forging that token is not done. |
| Punjab | not built | rera.punjab.gov.in: robots.txt 404. The search pages carry a CAPTCHA (PR 108). **But** the site publishes `pdf/registered-projects/List_of_Registered_Projects.pdf` (16 Oct 2026, 2,107 projects, 290 pages, 3 MB: promoter, project, registration number, type, location, address). It is a permitted, public, downloadable list. Not built because reading a PDF needs a PDF text library and the backend has none (adding a dependency is a decision for a person; `pdftotext` output of it was inspected). The most valuable next step for the name route. |
| Rajasthan | not built | rera.rajasthan.gov.in (robots path serves the app shell): an Angular app whose script sends an `X-API-KEY` header with a key embedded in the script. That is a credential, not a public endpoint; not used. |
| Sikkim | not built | `rera.sikkim.gov.in` does not resolve; no RERA portal found. |
| Tamil Nadu | not built | rera.tn.gov.in: robots.txt (re-read) disallows `/uploads/` and `/*.pdf$`; the list pages hold no project table in the HTML (PR 108). |
| Telangana | not built | rera.telangana.gov.in (robots 404) and rerait.telangana.gov.in (robots 404): the search page carries a CAPTCHA (PR 108). |
| Tripura | built | reraonline.tripura.gov.in, approved-projects list, 247 projects (above). |
| Uttar Pradesh | not built | up-rera.in: robots.txt (re-read) `Disallow: /cgi-bin/` only; the project search asks for a mobile number and a one-time password (PR 108); the 15 MB list page was not retried. |
| Uttarakhand | not built | `ukrera.uk.gov.in`: TLS handshake refused ("unsafe legacy renegotiation disabled"); `rera.uk.gov.in` timed out at 15 s. |
| West Bengal | not built | `hira.wb.gov.in` and `rera.wb.gov.in`: TLS handshake refused (legacy renegotiation); `wbhira.gov.in` and `wbrera.gov.in` do not resolve. |
| Andaman and Nicobar Islands | not built | `rera.andaman.gov.in` does not resolve; no RERA portal found. |
| Chandigarh | not built | No separate regulator site found (searches and `rera.chd.gov.in`, `chandigarh.gov.in` fail: refused / certificate chain). Chandigarh-area projects appear in Punjab's list. |
| Dadra and Nagar Haveli and Daman and Diu | not built | `rera.dnh.gov.in` does not resolve; no RERA portal found. |
| Delhi | not built | rera.delhi.gov.in and www.rera.delhi.gov.in: connection timed out at 15 to 20 s on three tries today. |
| Jammu and Kashmir | built | rera.jk.gov.in, list page (above). |
| Ladakh | not built | `rera.ladakh.gov.in` does not resolve; no RERA portal found. |
| Lakshadweep | not built | `rera.lakshadweep.gov.in` does not resolve; no RERA portal found. |
| Puducherry | not built | prera.py.gov.in is the authority's site; certificate chain not verifiable (`ssl_verify_result=20`), verification stays on. |

**Built (8 of 36): Andhra Pradesh, Assam, Bihar, Chhattisgarh, Haryana, Jammu and Kashmir, Karnataka, Tripura.** Of these, the name route (`findPromoters`) covers seven: every built state except Bihar. **Still missing (28), by reason:** needs a CAPTCHA, one-time password or token: Goa, Gujarat, Odisha, Rajasthan, Telangana, Uttar Pradesh, Punjab's search pages; bot challenge: Kerala; certificate or TLS problem on the portal's side: Jharkhand, Madhya Pradesh, Maharashtra, Puducherry, Uttarakhand, West Bengal, Chandigarh; unreachable or no portal found: Arunachal Pradesh, Delhi, Manipur, Meghalaya, Mizoram, Nagaland, Sikkim, Andaman and Nicobar, Dadra and Nagar Haveli and Daman and Diu, Ladakh, Lakshadweep; no data seen or no list: Himachal Pradesh, Tamil Nadu. Punjab's PDF list is the one permitted route not yet read (needs a PDF library).

**The biggest buyer markets are still missing:** Maharashtra (Mumbai, Pune), Delhi and NCR's Delhi side, Gujarat, Tamil Nadu, Telangana, Uttar Pradesh. Of the eight built states only Karnataka (Bengaluru) and Haryana (Panchkula, Ambala; not Gurugram) are major buyer markets. A developer with no registration in a built state will return no candidates, and that says nothing about whether the developer is registered elsewhere.

## Confirm the developer through RERA: `findPromoters`

`reraStates.findPromoters(name, { states, http, env })` (also `LADDER_CONNECTORS.in.findPromoters(name, ctx)` and `findPromoters` on the services context in `services/registry.js`). Off unless `SOURCE_LADDER=on` (with the switch off it makes no request and answers `{ enabled: false, note: 'source-ladder-off' }`; the rest of the code path is untouched).

It asks every state that has a permitted list or keyword route (Karnataka, Haryana, Chhattisgarh, Assam, Andhra Pradesh, Jammu and Kashmir, Tripura; or only the `states` given, by code or name), in parallel, through the injected registry client (so the production egress guard and the allow-list apply; the function also refuses any host that is not one of the eight), and matches the name locally with `search/normalize.js` (spelling, sound and a missing letter tolerated; legal suffixes, "M/S" and punctuation ignored). Portal text goes through the same cleaning as every other portal text (`field`: markup, control characters, links and instruction-like text removed, length capped).

Answer: a LIST of candidates, one per registered promoter name per state: `{ promoter (as registered), variants (other spellings the same regulator holds), state, stateName, registrationNumbers, projects, projectCount, url, matchType: 'exact' | 'close', source }`, exact before close, then by project count; plus `asked`, `answered`, `failed` (timed out, page not understood), `skipped` (a state with no permitted route, a portal the health check switched off, the portal cap), `withheld` (rows whose text was dropped), `truncated`, and `coverage.searchable` (the states searched, so the caller can say what a silence means). `exact` means every word of the registered name agrees with the query after suffixes are dropped; `close` means every word of the query is found in the registered name (spelling or sound tolerated, a few extra words allowed). Bounds: `RERA_PROMOTER_MAX_PORTALS` (default all seven routes), `RERA_PROMOTER_BUDGET_MS` (default 40 s in all; a portal that has not answered is abandoned and listed as failed, the others are kept).

Limits, stated plainly:
- **Same name, different companies.** Within one state, two rows with the same registered name (after dropping "Private Limited", "Pvt Ltd" and the like) are one candidate: the regulator's own text cannot tell them apart. Different spellings ("DGS Developers", "DGS Realty LLP", "DGS Infra and Housing") stay separate candidates. The same name in two states is two candidates; nothing here says whether they are one group. Telling several companies of one name apart for a buyer is a job for the registration numbers, addresses and the developer's CIN, which the caller holds.
- **Only the states in `coverage.searchable`.** A developer registered only in Maharashtra, Gujarat, Tamil Nadu, Telangana, Delhi or Uttar Pradesh is invisible here, and so is a promoter registered under a group's other company.
- **Promoter names are what the promoter wrote** (and, in Karnataka, free text: one entry holds two companies joined by "and"). Karnataka's list is the portal's autocomplete data, which also holds acknowledged but not yet registered applications; those are left out.
- **Lists change and are big:** a Karnataka answer is a 6.5 MB page (about 10 s), Chhattisgarh's 11.5 MB (14 to 22 s), Assam's 4 MB (11 s). Nothing is cached yet (see "Load" below).
- **A candidate is evidence, not a verdict.** It says the regulator lists this promoter name with these projects; it does not say the company a buyer is dealing with is that promoter.

## Not verified, and open decisions

- **Copyright wording.** Karnataka, Bihar and Andhra Pradesh ask for permission before material is "reproduced" and for the source to be acknowledged. The connectors cite single facts with a link to the portal's search page; they do not copy pages. Whether that needs the authorities' permission is a question for a person: write to the three authorities, or decide it is citation. All four register entries stay `confirmed: false` until then.
- **Coverage.** Mumbai (MahaRERA), Delhi, Gujarat, Tamil Nadu, Telangana and Uttar Pradesh are still not covered, so the largest buyer markets in India still depend on the AI search of official hosts. The two passes add depth for eight states, not for the main market.
- **Copyright wording (second pass).** Assam and Jammu and Kashmir ask for permission before material is reproduced (same NIC text as Karnataka and Bihar); the new four register entries stay `confirmed: false`. The name route returns promoter and project names with a link, as the number lookups do.
- **Not run live:** `findPromoters` was exercised against fixtures cut from the real pages and mock transports only; no end-to-end run through the production egress guard was done for the new portals, and the AP keyword route was tried once by hand.
- **Load.** A Karnataka lookup pulls a 6.5 MB page; Chhattisgarh's 11.5 MB page and Assam's 4 MB page are pulled in full for a single number and for every promoter search. It happens at most once per number per investigation; the ladder does not cache it. A shared cache (`engine/httpcache.js`) is a later step.
- A registration number must already be in the dossier (found by the search) for a portal to be asked; the connectors never guess a number.
