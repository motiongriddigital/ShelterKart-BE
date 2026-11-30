# Back-end launch plan: live by Tue 15 Dec 2026

Owner of the back end: Kaustubh. Written Mon 30 Nov 2026. Check this file every day: tick what is done, write the date next to it, and move anything that slipped to a named later day. A blocker that is not cleared by its "needed by" date moves the launch date; say so the same day.

"Up and running" here means: the API is live on the Hostinger VPS over HTTPS on the client's domain, the website talks to it, a visitor can sign in by code, run a free search, pay, and receive the report by e-mail and as a PDF. Single instance only (rate limits, AI spend ceilings and caps are counted per instance; `docs/JOB-STORE.md`).

Reference: `docs/RUNBOOK.md` (host setup, deploy, rollback, restore), `docs/DEPLOYMENT.md` (settings, one or two addresses), `docs/mail-setup.md`, `backend/.env.example` (every setting), `docker-compose.prod.yml` + `ops/Caddyfile` + `ops/deploy.sh` + `.github/workflows/deploy.yml` (the stack). None of the deploy files has run against a real host yet.

## Blockers and decisions

| # | What | Who | Needed by | Status 30 Nov |
|---|---|---|---|---|
| B1 | Hostinger KVM 2 bought, Ubuntu 24.04 chosen, Kaustubh's SSH public key added in hPanel, server IP shared | client / Meet | Tue 1 Dec | client paid Meet on 30 Nov for 24 months; purchase not confirmed |
| B2 | The real domain name, and who logs in to its DNS | client | Wed 2 Dec | unknown (docs use `shelterkart.com` as the example) |
| B3 | Database: Postgres in Docker on the VPS (in `docker-compose.prod.yml`, already tested) or Supabase. Recommended: on the VPS, one less account, backups already built | owner | Tue 1 Dec | open |
| B4 | AI keys (`ANTHROPIC_API_KEY`, optional `GEMINI_API_KEY`) in the company's name, with about 20 USD for the engine tests. Without a key no report can be made: hard blocker | owner / client | Sat 5 Dec | "sooner or later" |
| B5 | Mail: provider account (Resend recommended: Brevo is stub-tested only) and DNS records on `mail.<domain>`; mailboxes `support@`, `research@`, `grievance@`, `corrections@`, `legal@` | client + Kaustubh | Fri 4 Dec | not set |
| B6 | Payments live: Dodo live keys (company documents); for India, Razorpay keys and the `GSTIN`. Without live keys the site can show the free preview but cannot sell | client | Thu 10 Dec | test keys only, no GSTIN |
| B7 | Website deployed and pointing at the API, plus the front end's answers: `termsAccepted` on every request-code (B6 in the test report), `/signin` or `/login`, the click-through for request validation | Meet (Amío) | Tue 8 Dec | note sent 25 Nov, no answer recorded |
| B8 | Where the website runs. Recommended: same VPS, Caddy serves the built site on `<domain>` and the API on `api.<domain>` (one extra block in `ops/Caddyfile`) | Meet + owner | Tue 8 Dec | open |
| B9 | Off-site backup target (a bucket for `ops/offsite-backup.sh`) and who holds the backup key, not on the server | owner | Thu 3 Dec | open |
| B10 | Counsel on Gemini's terms. If no answer by Thu 10 Dec: run on Anthropic only (`AI_ENGINES=anthropic`), no code change | owner | Thu 10 Dec | open (`COUNSEL-BRIEF-2026-11-07.md`, outside the repo) |
| B12 | Admin panel on the real API: review and merge FE PRs 29 and 30 (and BE PR 100), page views to `/api/track`, demo button hidden in production | Meet (Amío) | Fri 11 Dec | PRs 29, 30, 100 open 30 Nov; /api/track and demo button not started |
| B11 | PR 98 merged (main CI has been red since PR 96 on one stale smoke-test line) | owner's word | Mon 30 Nov | open, local CI green |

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

## Day by day

### Mon 30 Nov
- [ ] PR 98 merged; main CI green again
- [ ] This plan merged
- [ ] Ask the client for B1, B2; ask the owner for B3, B9

### Tue 1 Dec: the server (needs B1, B3)
- [ ] Log in by SSH key; create a `deploy` user in the `docker` group; turn off password and root login
- [ ] Firewall: only 22, 80, 443 open (the host's `ufw` and Hostinger's own firewall in hPanel); the database port never published
- [ ] Unattended security updates on; 2 GB swap file (Chromium spikes)
- [ ] Docker Engine and the compose plugin installed; `docker run hello-world` works as `deploy`
- [ ] `/srv/shelterkart` owned by `deploy`
- [ ] Back end, no server needed: `tools/smoke_admin.js` signs in as admin and calls every GET `/api/admin/*` against a server with a real database; fails on any non-200; added to the CI real-run job (PR)
- [ ] Send Meet the admin wiring list (B12)

### Wed 2 Dec: first deploy (needs B2)
- [ ] DNS: A record `api.<domain>` to the server IP (TTL 300)
- [ ] `/srv/shelterkart/.env` (mode 600): `POSTGRES_PASSWORD`, `API_DOMAIN`, `AUTH_PEPPER`, `ACCESS_TOKEN_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ALLOWED_ORIGINS`, `ACCOUNTS_ENABLED=on`, `ACCOUNTS_SEARCH_GATE=start`, `INVESTIGATE_PREVIEW_MODE=lean`, `JOB_STORE=postgres`, `API_VALIDATION=report`, `DODO_MODE=test` with test keys. Secrets made on the server with `openssl rand -hex 32`, never sent in chat
- [ ] GitHub: environments `staging` and `production` (reviewer on production); `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PATH`, `DEPLOY_SSH_KEY` (a key made only for this), `DEPLOY_KNOWN_HOSTS`; a read-only GHCR token on the host if the image is private
- [ ] Run the deploy workflow with the latest `sha-<commit>`; `https://api.<domain>/api/health` answers over HTTPS (Caddy certificate)

### Thu 3 Dec: check the deploy, backups (needs B9)
- [ ] `node tools/smoke.js` and `node tools/smoke_accounts.js` against `https://api.<domain>`
- [ ] Admin sign-in works; `GET /api/admin/readiness` read and its missing list copied here
- [ ] From outside: only 22, 80, 443 answer; `TRUST_PROXY=1` checked (rate limits see the visitor's address, not Caddy's)
- [ ] `BACKUP_KEY_ID` and `BACKUP_KEY_<id>` set; one backup written; off-site copy by cron; restore drill into a scratch database with equal row counts
- [ ] `ALERT_WEBHOOK_URL` set and one test alert received
- [ ] `node tools/smoke_admin.js https://api.<domain>`: every admin endpoint answers from the live database

### Fri 4 Dec: mail (needs B5)
- [ ] Sending domain `mail.<domain>` added in the provider; DKIM, SPF and DMARC (`p=none`) records created at the DNS
- [ ] `DELIVERY_FROM`, provider key, `OPS_ALERT_EMAIL` in `.env`; redeploy
- [ ] A real sign-in code arrives in an inbox; headers show SPF, DKIM and DMARC pass; `/api/admin/delivery` and readiness say mail is ready

### Sat 5 Dec: AI, first real report (needs B4)
- [ ] AI key(s) in `.env`; `AI_DAILY_MAX_USD=5`
- [ ] One free search end to end on the live server, then a full report (test payment); PDF opens; report e-mail arrives
- [ ] Cost of that report written down (SHEL-60 step 1)

### Sun 6 Dec
- [ ] Buffer for anything that slipped

### Mon 7 Dec: acceptance and load on the real box (needs B4)
- [ ] SHEL-18 acceptance harness against the live keys
- [ ] SHEL-25: load, cost and failure tests; memory with two reports and two PDFs at once on 8 GB; set `INVESTIGATE_CONCURRENCY` from what was measured

### Tue 8 Dec: website joins (needs B7, B8)
- [ ] Website live on `<domain>`; `ALLOWED_ORIGINS`, `PUBLIC_BASE_URL`, `API_PUBLIC_URL` (and `REPORT_LINK_BASE` if split) set to the exact origins; redeploy
- [ ] Meet clicks through every screen with `API_VALIDATION=report` on
- [ ] Admin panel signed in to the live API (not the demo): users, sessions, bans and map show real rows; the website posts page views to `/api/track`

### Wed 9 Dec: front-end contract
- [ ] `GET /api/admin/contract` read; mismatch list sent to Meet
- [ ] B6 back-end half (require `termsAccepted` on every request-code) as a PR, if the front end now sends it
- [ ] `/signin` or `/login` settled with the front end

### Thu 10 Dec: payments (needs B6, B10)
- [ ] Dodo live keys set, webhook `https://api.<domain>/api/payments/mor/webhook` registered in the Dodo dashboard; `DODO_MODE=live` (Razorpay's is `/api/payments/razorpay/webhook`)
- [ ] If the GSTIN and Razorpay keys exist: India on; otherwise India stays closed and that is said at launch
- [ ] One real small payment and its refund, end to end
- [ ] Gemini: counsel's answer, or `AI_ENGINES=anthropic`

### Fri 11 Dec: harden
- [ ] `API_VALIDATION=enforce` with `API_VALIDATION_ENFORCE=/api/auth,/api/me` once the mismatch list is empty
- [ ] Security pass on the live address: headers, cookies (`Secure`, `HttpOnly`), CSRF from a foreign origin refused, admin login rate-limited
- [ ] Uptime check on `/api/health` from outside, alerting to the owner
- [ ] B12 done; any field a screen needs that the API lacks is added on the back end the same day

### Sat 12 Dec: full rehearsal
- [ ] Fresh account: sign in, search, pay, report e-mail, PDF, refund path
- [ ] Rollback drill: deploy the previous tag and back
- [ ] Restore drill again from the off-site copy
- [ ] The rehearsal account and purchase show up in admin Users, Sales, the map and Insights

### Sun 13 Dec
- [ ] Buffer

### Mon 14 Dec: freeze
- [ ] No new features after this; tag `v1.0.0`; deploy it to production through the workflow
- [ ] Readiness shows nothing missing that launch needs; `AI_DAILY_MAX_USD` set to the agreed launch value

### Tue 15 Dec: launch
- [ ] Open to the public; watch logs, alerts, mail bounces and AI spend through the day
- [ ] Write what happened at the end of this file

## Not in this launch
- PR 97 (Meet's custom report with Tavily, Groq and Gemini): the repo owner asked for it not to be merged.
- SHEL-83 (registry results in the digest, ships off) and more than one instance.

## Log
- 30 Nov: plan written. PR 98 open.
- 30 Nov, later: admin audit added (seed data is in the front end only; B12).
- 30 Nov, evening: on the owner's word, admin wiring and the missing screens built as FE PRs 29 (wiring) and 30 (new screens, stacked on 29) for Meet's review, plus BE PR 100 (analytics pages). Left for the front end: page views to /api/track, hiding the demo button in production.
