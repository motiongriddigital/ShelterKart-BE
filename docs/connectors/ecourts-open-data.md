# India court cases that name a developer: the open judgment datasets (checked 2 December 2026)

Question: can ShelterKart show Indian court cases in which a developer or builder is a party, without a CAPTCHA, a scraper of the eCourts portals, or a paid vendor? Checked 2 December 2026, from the build machine with `curl`, Node and WebFetch; everything below is anonymous HTTPS to public pages and to the datasets' public buckets. Rules applied: the eCourts services portals (CAPTCHA on every search, no public API) were NOT opened, no scraper of them was used, nothing was signed up for, no credentials were entered, no paid API was called. Small files only were downloaded (the largest single read was 13 MB; the real runs below read 30 MB and 8 MB).

Answer: yes, for decided High Court and Supreme Court judgments only, by company NAME, as a lead and never as proof. Built behind `ECOURTS_SOURCE=on` (default off). What it cannot see is stated in "Coverage" and is not negotiable by wording.

## The two datasets (verified)

| | Indian High Court Judgments | Indian Supreme Court Judgments |
| --- | --- | --- |
| Registry page | https://registry.opendata.aws/indian-high-court-judgments/ | https://registry.opendata.aws/indian-supreme-court-judgments/ |
| Bucket | `s3://indian-high-court-judgments`, region ap-south-1 | `s3://indian-supreme-court-judgments`, region ap-south-1 |
| Managed by | Dattam Labs (contact on the registry page) | Dattam Labs |
| Licence (registry page, field "License" and the page's own schema.org data) | CC-BY-4.0 | CC-BY-4.0 |
| Registry says "Update Frequency" | Quarterly | Bi-monthly |
| The project's own docs say | "Daily" (`opendata/docs/dataset.md`; README: "synced daily via GitHub Actions") | "Twice every month" |
| What the bucket shows | newest object 1 Dec 2026 19:51 UTC (metadata tar), 1 Dec 2026 19:49 UTC (parquet) | newest object 28 Nov 2026 22:32 UTC |
| Source of the records (project docs) | eCourts judgments portal (judgments.ecourts.gov.in) plus, for some courts, the eCourts mobile API | scr.sci.gov.in |
| Size per the project | 25 High Courts, 45 benches, about 19.4 million judgments, years 1950 to 2026 (STATS.md dated 23 Nov 2026: 19,431,500 PDFs, 19,608,378 metadata records, 1.43 TiB of tar archives) | about 35 thousand judgments, 1950 to present |
| Documentation | github.com/vanga/indian-high-court-judgments, `opendata/docs/dataset.md`, `STATS.md` | github.com/vanga/indian-supreme-court-judgments |

Where the registry and the project disagree about cadence (quarterly versus daily), the bucket's own object dates agree with the project: both buckets changed within the last four days. Treat the cadence as "frequent, not guaranteed".

Access: `curl "https://indian-high-court-judgments.s3.ap-south-1.amazonaws.com/?delimiter=/"` lists the top level (`data/`, `metadata/`) with no account and no signature; the registry page gives `aws s3 ls --no-sign-request s3://indian-high-court-judgments/`. Individual objects download over HTTPS from the same host. The project asks bulk users to prefer the tar and parquet objects over millions of single files.

### Bucket layout (High Court; the Supreme Court bucket has the same shape without `court=` and `bench=`)

```
data/pdf/year=2024/court=27_1/bench=hcaurdb/<CNR>_<n>_<date>.pdf      judgment PDFs, one object each
data/tar/...                                                          the same PDFs in tar archives
metadata/json/year=2024/court=27_1/bench=hcaurdb/<CNR>_<n>_<date>.json one record per judgment (web-scraped rows only)
metadata/tar/year=2024/court=27_1/bench=hcaurdb/metadata.tar.gz        those records in one archive (35,512 records, 7.1 MB)
metadata/tar/.../part-<stamp>.tar.gz, part-mobile.tar                  later additions and the mobile-API rows (part-mobile.tar is not compressed)
metadata/tar/.../metadata.index.json                                   list of files per archive
metadata/parquet/year=2024/court=27_1/bench=hcaurdb/metadata.parquet   structured table (16.9 MB for this bench-year), plus metadata-mobile.parquet
metadata/parquet_case_details/court=.../bench=.../case_details-mobile.parquet  per-bench table keyed by CNR (mobile rows)
```
Court codes use `STATE_COURT` (Bombay `27_1`, Delhi `7_26`, Karnataka `29_3`, Madras `33_10`); the 25 codes were all present under `year=2024`. The list with bench names is `opendata/docs/high_courts.csv` in the project.

### Size of the metadata alone (listing sums, 2 December 2026)

| Prefix | Objects | Bytes |
| --- | --- | --- |
| HC `metadata/parquet/` | 1,494 | 8,089,342,716 (7.53 GiB) |
| HC `metadata/parquet_case_details/` | 11 | 70,652,935 (0.07 GiB) |
| HC `metadata/tar/` | 3,028 (1,534 `.tar.gz`, 104 `.tar`, 1,390 index files) | 6,355,561,993 (5.92 GiB) |
| SC `metadata/parquet/` | 77 | 48,616,152 (0.05 GiB) |
| SC `metadata/tar/` | 154 (77 `.tar`, 77 index) | 268,477,340 (0.25 GiB) |

High Court tar bytes by year (the years that matter for current developers): 2019 0.27 GiB, 2020 0.17, 2021 0.24, 2022 0.36, 2023 0.39, 2024 0.92, 2025 1.33, 2026 0.64. The parquet is not smaller than the tar because the parquet keeps the `raw_html` column. The individual `metadata/json/` objects were not summed (millions of objects). Cost of one court-year, measured: Bombay 2024 is 13 archives and 29.6 MB for the compressed part (59,952 records) plus 328 MB more in six archives (mostly three large uncompressed mobile parts: 193 MB, 92 MB and 32 MB) that the real run left over its cap.

## What a record holds (real records read from the bucket)

Three shapes. Real samples, order text cut and advocates removed, are the test fixtures in `backend/test/fixtures/ecourts/` (19 web-scraped and 5 mobile High Court records from Bombay, Aurangabad bench, 2024; 12 Supreme Court records from 2024). One full web record: `https://indian-high-court-judgments.s3.ap-south-1.amazonaws.com/metadata/json/year=2024/court=27_1/bench=hcaurdb/HCBM030000022024_1_2024-09-06.json` (last modified 22 Feb 2026).

1. **High Court, web-scraped** (in `metadata.tar.gz` and `part-<stamp>.tar.gz`): `court_code`, `court_name`, `raw_html`, `pdf_link`, `downloaded`. The case caption is inside `raw_html` and carries BOTH PARTIES: `aria-label="CA/11829/2024 of THE STATE OF MAHARASHTRA, THRU. THE SECRETARY ... .Array[93]. SWASTIK REALTY PVT LTD THR ITS MANAGING DIRECTOR ..."`, the same caption as `CA/11829/2024 of PETITIONER Vs RESPONDENT`, the judge, an excerpt of the order text, and a block with `CNR`, `Date of registration`, `Decision Date` and `Disposal Nature`. There is no separate petitioner or respondent field; the caption is the only place the parties appear, so the parser splits it.
2. **High Court, mobile API** (`part-mobile.tar`, `metadata-mobile.parquet`): structured fields `title`, `petitioner`, `respondent`, `pet_advocate`, `res_advocate`, `cnr`, `case_type`, `case_no`, `bench_name`, `judicial_section`, `decision_date`, `disposal_nature`, `order_number`, `order_type`, `is_final`, `fir_no`, `lower_court`, `source = "mobile"` and more. These rows include INTERIM orders (`order_type: "View Interim Order"`, `is_final: false`); `pdf_exists` is null, so no PDF link can be built from them. The same case can appear once per order and once from each source; the project says to dedupe on `(cnr, decision_date, order_number)`.
3. **Supreme Court** (`metadata.tar`): the raw JSON has only `raw_html`, `path`, `citation_year`, `nc_display` (neutral citation, e.g. `2024INSC559`) and `scraped_at`. The caption is in `raw_html` (`<strong>YASH DEVELOPERS<span class='fst-italic'> versus </span>HARIHAR KRUPA ...</strong>`) with `Decision Date`, `Case No` and `Disposal Nature`. The parquet adds `petitioner`, `respondent`, `cnr` (an `ESCR...` number), `citation`, `case_id` and a summary; the raw tar does not carry the CNR.

Fields asked about and where they exist: case title yes (all); parties yes (caption in the web and SC raw records, own fields in mobile rows and SC parquet); court yes; decision date yes; CNR yes (HC all shapes, SC parquet only); disposal nature yes; date of registration yes (HC); petitioner and respondent as fields only in mobile rows and SC parquet.

Decision: the ingest reads the tar archives (raw JSON), not the parquet. The reason is that Node has no parquet reader without a new dependency and a native or WASM decompressor, and the parquet is as large as the tar. Reading the SC parquet would add the CNR for Supreme Court rows; reading the HC parquet would add nothing the tar lacks. Reverse it by adding a parquet reader and a second parser; the store and the connector do not change.

## Coverage (state this wherever the data is shown)

- Decided judgments and orders of the High Courts (25 courts, 45 benches) and the Supreme Court of India only. Mobile-API rows include interim orders.
- NOT covered: pending cases; district and taluka courts; consumer commissions (state and district forums, NCDRC); tribunals, including NCLT, NCLAT, and the RERA appellate tribunals; arbitration; any matter that was never decided or never published to the portals.
- Lag: the dataset is updated by its maintainers from the portals on a schedule; a judgment is absent until it is on the portal and has been synced. A short lag is expected; the length was not measured.
- Party names are as typed on the order: spelling varies ("MS", "M/S", "PVT LTD", "PRIVATE LIMITED", a stray numeral, typing slips), several companies share a name, and "through its partner ..." is part of the caption. A name match is a lead, never proof the case is about this company, and being a party says nothing about fault or outcome. The finding wording in code is "a judgment names this company as a party" and a coverage line travels with every result.
- Case coverage by court differs a lot (Sikkim 2,467 records, Bombay 2.46 million); a missing case in a small court is weaker evidence of anything than in a large one, and "no match" is never reported as "no cases".

## Licence and attribution

The registry lists both datasets as CC-BY-4.0, and the projects' READMEs say "free to use, share, and adapt with attribution". The licence text itself was not fetched (the registry page only names it); the legal code is at https://creativecommons.org/licenses/by/4.0/. Attribution used in the product: every result carries "Indian High Court Judgments and Indian Supreme Court Judgments, Dattam Labs, AWS Open Data, CC BY 4.0" in its coverage line. The underlying court orders are public records scraped from the courts' portals; CC-BY covers the compilation. Owner decisions, not legal advice: (1) ask a lawyer whether showing a court caption that names a private individual (a partner or proprietor "through whom" the firm sues) in a report on a developer is acceptable under India's data protection law; the store keeps the caption (300 characters a side) of cases whose party looks like a developer and nothing from outside it; (2) ask Dattam Labs or accept the attribution wording above.

## What was built

| Piece | File |
| --- | --- |
| Word lists and limits, editable | `backend/data/ecourts.json` (`developerWords`, `notDeveloperWords`, `genericWords`, `commonWords`, `legalForms`, `cutAfter`, `limits`) |
| Parsers, name matcher, stores, connector | `backend/engine/ecourts.js` |
| Resumable ingest | `tools/ecourts_ingest.js` |
| Tables | `backend/ecourts_cases.sql` (migration 25, `ecourts_cases` and `ecourts_ingest_log`) |
| Wiring | `indiaOfficial` in `backend/engine/registry.js` (after IBBI and the state RERA portals), `registryFrom` in `backend/engine/sourceLadder.js`, the lead rule in `backend/engine/investigator.js`, the pool hand-over in `backend/services/registry.js` |
| Tests | `backend/test/ecourts.test.js` (31 checks on the real fixtures), one more in `backend/test/sourceladder-investigator.test.js` |

### Run it

```
node tools/ecourts_ingest.js --years 2024-2026 --courts 27_1,7_26 --dry-run          # list what it would read, read nothing
node tools/ecourts_ingest.js --years 2024-2026 --courts 27_1,7_26 --max-bytes 500MB  # read it, within the cap
node tools/ecourts_ingest.js --years 2020-2026 --sources sc                          # the Supreme Court only
```
`--years` is required; `--courts` defaults to all; `--sources` to `hc,sc`; `--max-bytes` to 200 MB; `--force` re-reads archives already done. The store is Postgres when `DATABASE_URL` is set (apply the migration first: `node tools/migrate.js`), else the JSON file `backend/data/ecourts-cases.local.json` (override with `ECOURTS_STORE_FILE`). The tool reads only the two dataset hosts, through the egress guard, one archive at a time; an archive is recorded as done with its ETag and skipped next time unless it changed; an archive stopped by the cap or an error is not recorded and is read again. To use it at report time: `SOURCE_LADDER=on` and `ECOURTS_SOURCE=on`. Off (the default) the India result is exactly what it was before (a test compares it, and the store is never touched), no host is added to the egress allow-list, and the connector makes no network request even when on.

### Measured on the real bucket (2 December 2026)

- Bombay High Court 2024, 13 archives, 29.6 MB read: 59,952 records, 487 kept (0.8 percent), 485 distinct rows in the store (the same row arrived twice). Six archives (328 MB, mostly uncompressed mobile parts) were over the 30 MB cap and not read.
- Supreme Court 2024 and 2025: 1,679 records, 40 kept.
- Lookups on that store: "Swastik Realty Pvt Ltd" returned 3 cases; "Honesty Land Developers" 2; "Yash Developers" 1 (Supreme Court, citation 2024INSC559); "Zorbax Builders" none; "Developers" refused as too generic.

### Known limits of the matching (all deliberate, none hidden)

- Precision over recall. The distinctive words of two names must agree (a word of seven letters or more may differ by one typing slip: "Siddharth" and "Sidharth"), and the business words (developers, realty, constructions ...) must share at least one. "Prakash Developers" does not match "Shree Prakash Developers" (the extra distinctive word "Shree" breaks it); "Swastik Constructions" does not match "Swastik Realty".
- A name made only of common words or surnames ("Shree Developers", "Patil Constructions", "Sai ...") is refused (`name-too-common`), and a name made only of business words ("Developers", "Builders Pvt Ltd") is refused (`name-too-generic`): a handful of cases would be a coin toss with thousands of others.
- Contractors and infrastructure firms count as developers because the word list asked for "infrastructure" and "constructions"; public bodies and lenders are removed by `notDeveloperWords` (authority, board, corporation, society, finance, bank ...). The lists are data; change them and re-run the ingest for the years you need.
- A developer named only after "through" or "now through" in a caption is not seen (`cutAfter`); a caption with no company word in it is not seen; a one-word company whose only spelling differs in a short word is not found (the index key must overlap).
- The finding links to the dataset's record, not to an official page: a judgment PDF in the bucket for web-scraped High Court rows, the metadata record for Supreme Court rows, the registry page for mobile rows (no per-row object exists). A copy in the open-data bucket is never marked "official", so such a finding reads as reported, not verified.
- A case-name lead does not make the official rung count as "found": without that rule a court lead alone would have stopped the open-web search for the developer's own identity. The rule is in `investigator.js` (`lead: true`) and tested.

## Other routes, none used

All of these become owner decisions. Nothing was signed up for, no credentials were entered, no paid API was called, and no vendor's page was submitted a form.

| Route | What the sources say (read 2 December 2026) | Verdict |
| --- | --- | --- |
| **NJDG Open API** (National Judicial Data Grid, e-Committee of the Supreme Court; NDSAP, the National Data Sharing and Accessibility Policy) | Secondary summaries (the primary press release, PIB `PRID=1947489`, answered HTTP 403 to automated reading): the Open API gives Central and State Government departments, with a department ID and access key, and institutional litigants a feed of NJDG data on their own cases; institutional litigants register on NAPIX (the National API Exchange Platform), the application goes to the e-Committee of the Supreme Court for approval; one source says extension to non-institutional litigants is only planned; an e-Committee newsletter of June 2024 says the earlier Bharat API is to migrate to a NIC API. The public NJDG search is separate and is a web page for citizens, not an API. Cost: not found. | A private developer-checking company is not an institutional litigant, so it is not eligible as described. Applying may be free, but that was not confirmed and approval is uncertain; the data is the applicant's own litigation, not a search by any developer's name. Not used. |
| **Indian Kanoon API** (https://api.indiankanoon.org/) | Pricing page (`https://api.indiankanoon.org/pricing/` and `https://indiankanoon.org/members/pricing`): prepaid, per request in rupees: Search 0.50, Original Document 0.50, Document 0.20, Document Fragment 0.05, Document Metainfo 0.02 (the members page lists the same except Original Document, which it omits). "Free Rs 500 to develop and test" on sign-up. "Non-commercial use case will get free Rs. 10,000 every month", after use-case verification by the site administrator. Payment gateway "is being integrated"; until then NEFT, RTGS or SWIFT transfer, quoting the registered API e-mail. Commercial licence and enterprise pricing: not stated on either page. Terms (`/terms/`): attribution required ("powered by IKanoon" logo on direct display, a prominent credit for RAG or fine-tuning); termination at will on one month's notice; price changes with one week's notice; "AS IS", no warranty; Indian law, arbitration in Bangalore; nothing on commercial use, storing or redistributing results, or rate limits. API (`/documentation/`): search, document, original document, fragment, metainfo; search accepts `title:` and `author:` and `bench:` filters; no party-name filter is documented; the result fields shown are `tid`, `title`, `headline`, `docsource`, `docsize`. | A free-text legal search, not a "cases where company X is a party" feed: a title search for a company name is the nearest, with the same name-match caveats and judgments only. The Rs 10,000 a month allowance is for non-commercial use, and a due-diligence report sold to buyers is commercial; whether it needs a separate commercial arrangement is not stated and would have to be asked of the operator. Not used. |
| **eCourtsIndia API** (https://ecourtsindia.com/api/pricing) | Plans, rupees, excluding 18 percent GST: Pay As You Go prepaid from 1,000 (billed 1,180), calls at three times the base rate, credits never expire; Enterprise Monthly 10,000 a month for 10,000 credits at base rate, unused credits do not roll over; Enterprise Annual 1,00,000 a year for 1,20,000 credits. Pay-as-you-go packs 1,000, 2,000, 5,000, 10,000, 25,000, 50,000 (the page's FAQ gives different pack sizes: an inconsistency on the page). 200 free credits on sign-up, no card. Base rates per call: Case Search 0.20, Case Detail 0.50, Case Refresh 0.05, Cause List Search 1.00, Order Download (PDF) 1.25, Order plus AI Summary 2.50, Order Markdown and PDF 1.75, Legal Check 33 per job. Pay-as-you-go rates are three times those (Case Search 0.60, Case Detail 1.50). Up to 50,000 requests a day, 99.9 percent SLA, failed requests not charged. Coverage listed: Supreme, High, District, Tribunal and Consumer courts. Commercial use requires a paid plan. Academic, student, journalist and non-profit use free. NOT stated: whether search works by party or litigant name, where the data comes from, licence or storage terms. | The only listed vendor with a fully public price. A Legal Check job is a per-person or per-company check at 33 (base) or 99 (pay as you go). Whether it can search by company name was not confirmed on the page; ask before paying. Where its data comes from was not stated: ask before relying on it (this project's rule is that the source of an official record must be a source we are allowed to use). Not used. |
| **LegalKart** (https://services.legalkart.com/) | Its own page: "A one-time account setup fee applies on the first recharge", "No monthly platform subscription", failed provider calls not billed, no rupee figure for either; "High Court, District Court, Supreme Court, and registry lookups"; party-name search not stated; source not stated. The reported "Rs 2,000 one time plus Rs 2 to 5 per call" comes from a competitor's blog (the eCourtsIndia blog, 15 November 2026) and from Vakeel360's comparison table ("Rs 2,000 setup + Rs 2-5/call"); LegalKart's own page does not show those figures. | Reported figures unconfirmed by the vendor; treat as unverified. Not used. |
| **Vakeel360** (https://vakeel360.com/api) | "Fixed monthly plans. No setup fees, no per-call charges", "Pricing based on your usage requirements": no figure published (quote on request, API key within 24 hours). Party-name search: yes ("Search cases by CNR number, case number, or party name across all supported courts"). Lists High Courts, NCLT, NCLAT, CAT, ITAT, CESTAT, DRAT, RERA authorities and over 121 eCourts-enabled district courts (via a comparison page). Data "directly from court servers ... real-time"; how it is retrieved is not stated. | The only one found that offers party-name search across tribunals and RERA bodies, which is the gap in the open data. Price unknown. Ask how it gets "live" data without the portals' CAPTCHA before using it. Not used. |
| **Surepass** (https://surepass.io/court-record-verification-api/) | No price on the page ("affordable rates"), quote-based through a contact form; inputs and outputs not listed; "authorized and accurate databases of concerned courts" and "extracted from courts' online platforms in real time"; the page notes that online court documents are not officially court records. | No public price. Not used. |
| **Karza (now Perfios) and IDfy** | No public price page found by search; comparison sites call both quote-based. Perfios promotes a Court Check API (coverage figures conflict between sources: 1000+ and 3,500+ courts and tribunals) with the first 20 verifications free (a promotion seen only in search results). IDfy sells court checks as part of background verification, quote or demo based. The vendors' own pages were not opened. | No price stated by any public vendor page read. Not used. |

Nothing above changes what is built. The open datasets are free, licensed for reuse with attribution, and do not touch the portals; the paid routes would add pending cases, district courts, consumer commissions and tribunals (the gaps in "Coverage"), and each has an unknown that the owner must ask the vendor: the exact price, whether party-name search exists, and where the data comes from.

## Evidence kept

Real records: `backend/test/fixtures/ecourts/hc-27_1-hcaurdb-2024.metadata.tar.gz` (19 web-scraped rows), `hc-27_1-hcaurdb-2024.part-mobile.tar` (5 mobile rows, advocate names removed), `sc-2024.metadata.tar` (12 rows). In every file the order text is cut (`[text of the order truncated in this fixture]`); captions, CNRs, dates and disposal are as published. Re-fetch any of them from the URLs above to compare.
