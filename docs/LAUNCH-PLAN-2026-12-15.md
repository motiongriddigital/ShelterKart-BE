# Launch plan: end to end by Fri 11 Dec, go-live and handover Tue 15 Dec 2026

Re-planned Thu 3 Dec 2026 on the owner's word: the client has a meeting on **Fri 11 Dec**, so everything must work end to end by then; **Tue 15 Dec** is go-live and handover. The day-by-day below replaces the 30 Nov one.

"End to end on the 11th" means: on the real server and domain, a visitor signs in by code, searches in a chosen country, gets a free result, pays (test mode is acceptable on the 11th), receives the report by e-mail and opens the PDF; the admin panel shows that visit and purchase from the live database.

Owner of the back end: Kaustubh. Written Mon 30 Nov 2026. Check this file every day: tick what is done, write the date next to it, and move anything that slipped to a named later day. A blocker that is not cleared by its "needed by" date moves the launch date; say so the same day.

"Up and running" here means: the API is live on the Hostinger VPS over HTTPS on the client's domain, the website talks to it, a visitor can sign in by code, run a free search, pay, and receive the report by e-mail and as a PDF. Single instance only (rate limits, AI spend ceilings and caps are counted per instance; `docs/JOB-STORE.md`).

Reference: `docs/RUNBOOK.md` (host setup, deploy, rollback, restore), `docs/DEPLOYMENT.md` (settings, one or two addresses), `docs/mail-setup.md`, `backend/.env.example` (every setting), `docker-compose.prod.yml` + `ops/Caddyfile` + `ops/deploy.sh` + `.github/workflows/deploy.yml` (the stack). None of the deploy files has run against a real host yet.

## Blockers and decisions

Status as of 3 Dec. "No news" means nothing in the repositories or notes shows it was done: confirm it.

| # | What | Who | Needed by | Status 3 Dec |
|---|---|---|---|---|
| B1 | Hostinger KVM 2, Ubuntu 24.04, Kaustubh's SSH public key in hPanel, server IP shared | client / Meet | **Fri 4** (was 1 Dec) | no news; overdue |
| B2 | Domain name and DNS login | client | **Fri 4** (was 2 Dec) | no news; overdue |
| B3 | Database: Postgres in Docker on the VPS (recommended) or Supabase | owner | Fri 4 | open |
| B4 | AI keys in the company's name, about 20 USD for tests | client | **Sat 5** | purchase message drafted, not sent |
| B5 | Mail provider account (Resend recommended) and DNS records | client + Kaustubh | **Sun 6** | open |
| B7 | Website deployed on the server and pointing at the API, `NEXT_PUBLIC_DEMO_MODE=false` | Meet + Kaustubh | **Mon 7** | a test copy is live: shelterkart.netlify.app, with its API on Render. Nothing is on the client's server or domain yet |
| B8 | Where the website runs (recommended: same VPS) | Meet + owner | Fri 4 | open |
| B9 | Off-site backup bucket and who holds the key | owner | Thu 10 | open |
| B6 | Live payment keys (Dodo; India: Razorpay and GSTIN). Test mode is enough for the 11th | client | **Mon 14** | test keys only, no GSTIN |
| B10 | Counsel on Gemini terms; without it run `AI_ENGINES=anthropic` | owner | Thu 10 | open |
| B12 | Admin panel on the real API (ours, front and back, since 3 Dec; Meet merges the front-end PRs) | Kaustubh; merge: Meet | Wed 9 | open: FE PR 35 (screens that never reached master: PR 30 had been merged into PR 29's branch) and FE PR 36 (crash, demo button, leftovers); search counting merged (BE PR 115). Users' countries: awaiting the owner's choice |
| B13 | Which new switches are on for the 11th (see below) | owner | Mon 7 | open |
| B14 | The test API on Render refuses every new search (`code: paused`): set `RESEARCH_PAUSED=false` and `RESEARCH_DAILY_CAP` above 0, check `ALLOWED_ORIGINS` includes the Netlify address, and check the AI spend ceiling before unpausing | owner | **Fri 4** | reported by Amio 3 Dec; blocks his testing |

Amio (front end) is away from the evening of 3 Dec until Sunday night, so no front-end item moves before Mon 7.

## The new switches on the 11th

All are off by default (`docs/STAGING-FLAGS.md`).

| Switch | For the 11th | Why |
|---|---|---|
| `SEARCH_COUNTRY_STRICT`, `SEARCH_DEVELOPER_CHECK`, `SEARCH_SCOPE`, `SOURCE_LADDER` | on, after a live-key check on Tue 8 | the website handles the country answers (FE PR 32 merged); none has run with a real AI key yet |
| `SOURCE_LADDER_BROKERS`, `ECOURTS_SOURCE` | off | listing-site terms not cleared; eCourts needs a data ingest and a lawyer's look |
| `PDF_DELIVERY=email`, `ACCOUNTS_ANON_ACCESS` | off until the website has the screens | the website has no "e-mail me the PDF" form and does not read `free_limit` / `pdf_signup`. Both are client requirements: Meet needs them by Wed 9 to be in the 11th |

## Day by day

### Thu 3 Dec
- [x] PRs 98 to 101 merged; main CI green
- [x] Front end: country search, /signin forward, page views merged (FE PRs 32 to 34)
- [x] Front-end issues reported on 3 Dec checked and answered

### Fri 4: unblock (B1, B2, B3, B8)
- [ ] Test API on Render takes new searches again (B14)
- [ ] Server reachable by SSH key; domain and DNS login in hand
- [ ] AI and mail purchase message sent to the client (B4, B5)
- [x] Back end: `tools/smoke_admin.js` (every admin GET against a real database) added to CI (3 Dec). Run after a deploy: `ADMIN_USERNAME=... ADMIN_PASSWORD=... node tools/smoke_admin.js https://api.<domain>`
- [x] Back end: require `termsAccepted` on every request-code (3 Dec)
- [ ] Ask Meet for: "e-mail me the PDF" form, free-limit sign-up prompt; and to merge FE PRs 35 and 36

### Sat 5: server and first deploy
- [ ] `deploy` user, firewall (22, 80, 443), security updates, swap, Docker
- [ ] DNS A records; `/srv/shelterkart/.env` with secrets made on the server; `DODO_MODE=test`
- [ ] Deploy workflow run; `https://api.<domain>/api/health` answers; both smoke scripts pass against it

### Sun 6: mail and backups
- [ ] SPF, DKIM, DMARC; a real sign-in code arrives in an inbox
- [ ] One backup written and restored into a scratch database; alert webhook tested

### Mon 7: AI and website
- [ ] AI keys in; `AI_DAILY_MAX_USD=5`; one free search and one full report on the server; its cost written down
- [ ] Website deployed against the API; `ALLOWED_ORIGINS`, `PUBLIC_BASE_URL`, `API_PUBLIC_URL`, `TRUST_PROXY`
- [ ] Owner picks the switches (B13)

### Tue 8: first end-to-end pass
- [ ] Sign in, search (India, UK, UAE), pay in test mode, report e-mail, PDF with watermark, admin shows it
- [ ] Switches turned on one at a time and checked with real keys
- [ ] Every failure listed with an owner

### Wed 9: fix
- [ ] Back-end failures fixed the same day; front-end list sent to Meet early
- [ ] Memory and run time with two reports and two PDFs at once; set `INVESTIGATE_CONCURRENCY`

### Thu 10: rehearsal and freeze for the meeting
- [ ] The full meeting walk-through on a fresh account and a phone, twice
- [ ] Rollback drill; backup restore from the off-site copy
- [ ] Freeze at 18:00; a recorded walk-through and the sample PDF kept as the fallback if the live demo fails

### Fri 11: client meeting
- [ ] Smoke scripts in the morning; no deploys
- [ ] Write down what the client asks to change

### Sat 12 and Sun 13: fixes from the meeting
- [ ] Only what the meeting turned up and launch needs; security pass on the live address

### Mon 14: go-live preparation
- [ ] Live payment keys and webhooks, `DODO_MODE=live`; one real payment and refund (B6)
- [ ] Uptime check and alerts; tag `v1.0.0`, deploy, no features after this

### Tue 15: go-live and handover
- [ ] Open to the public; watch logs, mail bounces and AI spend
- [ ] Handover: repository access, server and DNS logins, key list and where each is kept, backup key, `docs/RUNBOOK.md` walked through, open decisions and known limits listed, who supports what afterwards

## If something does not arrive
- No server or domain by **Mon 7**: show the 11th on the test copy (Netlify with the API on Render) and say it is a test address. Not checked yet: whether that API has a database, an AI key and mail. If it cannot do it, the whole stack in Docker on Kaustubh's Mac.
- No AI key by **Mon 7**: no real report can be shown; only the sample reports.
- No mail by **Tue 8**: visitors cannot sign in, so there is no live end to end at all.

## Admin panel on real data

Checked 30 Nov against `main` of both repos. The back end's 66 admin endpoints read the real database once `DATABASE_URL` is set (sales, funnel, users, sessions, bans, map, errors, audit, backups, engine history). None reads seed or mock data. The seed data is in the front end's admin panel (`ShelterKart-FE`, Meet's code; we do not edit it). Every row below is front-end work against an endpoint that already exists, unless marked.

| Admin screen (front end) | Today | Back-end endpoint to use | Launch |
|---|---|---|---|
| Health: overview, official registers, error log, failed jobs, e-mail and WhatsApp | always seed (`SEED_REGISTERS`, `SEED_ERRORS`, `SEED_FAILED_JOBS`, `SEED_DELIVERY`), no API call; wired in FE PR 29 | `/api/admin/source-health`, `/health/registers/history`, `/errors/summary`, `/errors`, `/errors/:id`, `/jobs/failed`, `/jobs/:id/retry`, `/delivery` | must |
| Insights card in the sidebar | always seed (`SEED_INSIGHTS`); wired in FE PR 29 | `/api/admin/insights` | must |
| Users list in the side panel | live when signed in, but filled only after the screen beside it loaded, and every user shown as "free"; fixed in FE PR 29 | `/api/admin/users` | must |
| Countries list beside the map | live when signed in, filled only after the map loaded; fixed in FE PR 29 | `/api/admin/geo/users` | must |
| Users detail, sessions, bans, world map | real data when signed in (demo mode shows seed) | already wired | done |
| Dashboard (tiles, trend, queues) | real data when signed in (demo mode shows `public/admin/demo-data.json`) | already wired | done |
| Sales: overview, orders, refunds, tax, reports sold | built in FE PR 30 | `/api/admin/sales/summary`, `/sales/series`, `/sales/orders`, `/sales/refunds`, `/tax`, `/reports` | must (overview, orders, refunds) |
| Free vs premium | built in FE PR 30 (Roadmap stays planned) | `/api/admin/funnel/users` | after launch |
| Website traffic: pages, sources, devices, languages | built in FE PR 30 (Pages needs BE PR 100); still, the website never calls `/api/track`, so page views are not recorded at all (only server events: searches, report opens, purchases) | `/api/admin/analytics`; the website must post page views to `/api/track` | page views must, screens after launch |
| AI engine | built in FE PR 30 | `/api/admin/engines`, `/engines/history`, `/engines/costs`, `/costs` | after launch |
| Settings: backups | built in FE PR 30 | `/api/admin/backups`, `/backups/keys`, `/backups/notice`, `/backups/run` | after launch |
| Settings: account, notifications, admin sign-in | not built | no endpoint yet (back end) | after launch |
| "Open the demo dashboard" on the admin login | always offered | none | hide in production |

Back-end limits the screens should say out loud: register state now, request timing, the contract counter, failed jobs and per-report engine costs are kept in memory and start again from zero after a restart or deploy (history and money figures are in the database).

## Not in this launch
- PR 97 (Meet's custom report with Tavily, Groq and Gemini): the repo owner asked for it not to be merged.
- SHEL-83 (registry results in the digest, ships off) and more than one instance.

## Log
- 30 Nov: plan written. PR 98 open.
- 30 Nov, later: admin audit added (seed data is in the front end only; B12).
- 30 Nov, evening: on the owner's word, admin wiring and the missing screens built as FE PRs 29 (wiring) and 30 (new screens, stacked on 29) for Meet's review, plus BE PR 100 (analytics pages). Left for the front end: page views to /api/track, hiding the demo button in production.
- 3 Dec: re-planned around the 11 Dec client meeting. PRs 98 to 101 merged.
- 3 Dec, later: front-end issues checked; found the Netlify test copy and its Render API, added B14.
