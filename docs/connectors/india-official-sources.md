# India: official sources checked for the source ladder (2 December 2026)

Question: what does the official rung return for India today, and are there workable official alternatives to MahaRERA? Checked 2 December 2026, 16:30 to 17:20 UTC, from the build machine with `curl`, Node's `fetch` through the production egress guard, and web search. Rules applied: a connector is built only from a real response shape seen from the official source (header of `backend/engine/registry.js`); a CAPTCHA, a login, a one-time password, a bot challenge, a robots.txt disallow or a TLS error ends the attempt for that source. Nothing here bypassed any of them, no certificate check was switched off, no signup or purchase was made, no credentials were used. Agent string used for probing: `Mozilla/5.0 (compatible; ShelterKartResearch/1.0)`; the connectors send `ShelterKart-Connector/1.0`.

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
| Others glanced at | Madhya Pradesh, Himachal, Uttarakhand, Jharkhand, Odisha, Assam, Chhattisgarh | NOT BUILT | MP refuses the TLS handshake (legacy renegotiation); Himachal, Uttarakhand and Jharkhand did not resolve or answer; Odisha's robots.txt path serves a script shell; Assam and Chhattisgarh answered but were not examined. Not part of the candidate list; nothing built. |

Not built on purpose even where the same form allows it: **lookup by promoter or project name** (Karnataka, Andhra Pradesh). A name search can match the wrong project (the name-alike trap that `registry.js` already guards against), and the brief asked for registration numbers first.

### (b) data.gov.in

NOT BUILT. `www.data.gov.in/robots.txt` is `User-agent: *` / `Disallow: /` (2 Dec 2026), so the site is closed to automation. `api.data.gov.in/resource/<id>` answers HTTP 400 `{"error": "Authorization field missing"}`: the API needs a key from a signup, which was not done. The only RERA resource found by search is "State/UTs-wise RERA implementation progress report" (counts per state, as of 19 March 2022), and its page says the API for it does not exist (a "Request API" form). **Open decision for the owner:** an API key would unlock only state-level totals, not per-project records; not worth a signup for this purpose. The MoHUA "RERA tracker" PDFs are also counts, not projects.

### (c) CERSAI

NOT BUILT. `cersai.org.in` robots.txt: 404; the home page is reachable. Secondary sources (not the official pages) say its public search of security interests costs about 10 rupees plus GST per search. A paid search is not freely public; nothing built. **Open decision:** whether a per-search fee is acceptable and, if so, how it would be paid and accounted for.

### (d) MCA21 company master data

NOT BUILT. `www.mca.gov.in` answered HTTP 403 to automation for both `/robots.txt` and the master-data page. Master data lookups need a CAPTCHA, and full documents are paid. Not attempted beyond the 403.

### (e) eCourts and Indian Kanoon

NOT BUILT. eCourts case-status search (`services.ecourts.gov.in`) is reachable but its page carries a CAPTCHA (`captcha_image`, CNR captcha block). Indian Kanoon: the site's robots.txt disallows only listed cached and document paths and the search page was reachable, but the machine-readable route is the paid API (`api.indiankanoon.org` answers "Authorization field missing" and has a pricing page), and the website's own terms (`/members/terms/`) were not read in full. A court-case search by company name also cannot tell two companies with similar names apart. **Open decision:** read Indian Kanoon's terms, and decide on the paid API if court records are wanted.

## What was built

`backend/engine/reraStates.js`: four connectors (`ka`, `br`, `ap`, `hr`), each with a parser written only from the saved fixtures in `backend/test/fixtures/rera/`.

- Looked up by registration number only, and only a state a number can belong to (Karnataka `PRM/KA/RERA/...`, Bihar `BRERAP...`, Andhra Pradesh `P` plus 11 digits starting 01 to 26, Haryana `RERA-PKL-...` or `HRERA-PKL-...`). A MahaRERA-shaped number (`P519...`) contacts no portal.
- "No project for this number" is said only where the portal answers it unambiguously (Karnataka, Bihar), worded as what the search returned ("may be mistyped or issued by another authority"), never as a verdict. Andhra Pradesh shares the `P` + 11 digit shape with Telangana, and Haryana's list has no miss message, so those two stay silent when the number is absent.
- A page that is not understood (changed layout, error page, status other than 200, a row for another number, a body over 16 MB) produces no finding.
- Text from a portal (project and promoter names, status, place) is promoter-written: markup, control characters and links are stripped, length is capped, and text that reads like an instruction (`connectors/untrusted.js`) is dropped and the claim says so.
- Bounded: at most 3 numbers per lookup, one portal request per number (two for the postback portals), 12 s per request, 30 s for the whole India check (`INDIA_OFFICIAL_BUDGET_MS` overrides it).
- Wiring (all gated by `SOURCE_LADDER=on`): `LADDER_CONNECTORS.in` in `engine/registry.js` runs IBBI first, then the portals, and is merged over `CONNECTORS` only in `services/liveReports.js` (the ladder's registry function). `CONNECTORS`, the research lane, `engine/markets.js` and the nightly health run are unchanged with the switch off; `services/registry.js` adds the four hosts to the egress allow-list and the portals to the health run only when the switch is on. Hosts are `*.gov.in`, already official in `data/source-tiers.json`, so that file is unchanged.
- Health: per-portal canaries (`RERA_CANARIES`, markets `in-ka`, `in-br`, `in-ap`, `in-hr`) look up one number read from the portal itself and read robots.txt for the paths used; a portal confirmed down is not asked (the usual two-failure rule).
- `data/registers.json`: four entries, `confirmed: false`, noting the copyright wording above.

## Verified live on 2 Dec 2026 (production egress guard, TLS verification on)

Known numbers found on all four portals, an unknown Karnataka number and an unknown Bihar number answered as described, the Andhra Pradesh unknown number stayed silent, and the four canaries passed. Timings: Karnataka 9 to 12 s, Bihar under 1 s, Andhra Pradesh about 2 s, Haryana about 2 s.

## Not verified, and open decisions

- **Copyright wording.** Karnataka, Bihar and Andhra Pradesh ask for permission before material is "reproduced" and for the source to be acknowledged. The connectors cite single facts with a link to the portal's search page; they do not copy pages. Whether that needs the authorities' permission is a question for a person: write to the three authorities, or decide it is citation. All four register entries stay `confirmed: false` until then.
- **Coverage.** Mumbai (MahaRERA), Delhi, Gujarat, Tamil Nadu, Telangana and Uttar Pradesh are still not covered, so the largest buyer markets in India still depend on the AI search of official hosts. This work adds depth for four states, not for the main market.
- **Load.** A Karnataka lookup pulls a 6 MB page. It happens at most once per number per investigation; the ladder does not cache it. A shared cache (`engine/httpcache.js`) is a later step.
- A registration number must already be in the dossier (found by the search) for a portal to be asked; the connectors never guess a number.
