# Switching the new features on in staging

Everything below is off by default. Each block is the exact set to add to the staging environment; the numbers in brackets are the defaults. Test them together locally with `tools/e2e_flags.js` (below). Production: also set `NODE_ENV=production`, `ALLOWED_ORIGINS`, a real mail provider and `TRUST_PROXY`; none of the development stubs work there.

## Prerequisites (accounts and a database)

| Variable | Value |
| --- | --- |
| `ACCOUNTS_ENABLED` | `on` |
| `AUTH_PEPPER` | a random secret of at least 32 characters |
| `DATABASE_URL` | the staging Postgres (run `node tools/migrate.js`; the new tables come from `anon_access.sql`) |
| `TRUST_PROXY` | the number of proxies in front of the API (for example `1`). Without it every visitor behind the host's proxy looks like one network and shares one bucket |
| `ALLOWED_ORIGINS` | the staging website address |
| a mail provider | `RESEND_API_KEY` or `POSTMARK_SERVER_TOKEN` or `BREVO_API_KEY`, with `DELIVERY_FROM`. Not chosen yet (docs/mail/PROVIDERS.md) |
| an AI key | `ANTHROPIC_API_KEY` (and the others in `.env.example` you use) for any real research |

## 1. Signed-out access and the hidden token bucket (PR 102)

```
ACCOUNTS_ANON_ACCESS=on
ANON_TOKENS_PER_HOUR=4            # per device
ANON_NETWORK_TOKENS_PER_HOUR=12   # per network (IPv4 or IPv6 /64)
ANON_PDF=signup                   # signup = the PDF always asks a signed-out visitor to sign up; metered = it costs a token
```
Front end (Meet): handle `401 auth_required` with `reason` = `free_limit` or `pdf_signup`, and send cookies (`docs/accounts/FRONTEND-CONTRACT.md`).

## 2. Search scope guard (PR 104)

```
SEARCH_SCOPE=on
SCOPE_CLASSIFIER=on               # off = rules only, ambiguous queries pass
# SCOPE_CLASSIFIER_TIMEOUT_MS=4000  SCOPE_CLASSIFIER_MAX_TOKENS=200  SCOPE_CLASSIFIER_HOURLY_PER_IP=30
```
Needs an AI key for the classifier (a free-tier engine may serve it: `AI_PREVIEW_ENGINES`). Watch `GET /api/admin/search/scope`.

## 3. Source ladder (PR 103)

```
SOURCE_LADDER=on
# SOURCE_LADDER_BROKERS=off       # the broker rung is on hold: leave off until the listing sites' terms are cleared
# SOURCE_LADDER_ANALYSIS_TOKENS=6000  SOURCE_LADDER_ANALYSIS_PANEL=1
```
Needs AI keys (premium stages `deep` and `analysis` use paid engines only; the preview uses the free side).

Optional, India only: `ECOURTS_SOURCE=on` (with `SOURCE_LADDER=on`) adds court cases that name the developer, read from a local store that `node tools/ecourts_ingest.js --years 2024-2026 --dry-run` fills (drop `--dry-run` to read; cap with `--max-bytes`). Off (the default) changes nothing. It reads no network at report time. What it covers and does not: `docs/connectors/ecourts-open-data.md`.

## 4. PDF by e-mail (PR 105)

```
PDF_DELIVERY=email
# PDF_EMAIL_PER_RECIPIENT_DAY=3  PDF_EMAIL_PER_USER_DAY=10  PDF_EMAIL_OTHER_PER_USER_DAY=3  PDF_EMAIL_PER_IP_HOUR=20  PDF_EMAIL_MAX_BYTES=8000000
```
Needs a mail provider with a verified sending domain. The server refuses to start in production with `PDF_DELIVERY=email` and no provider. A staging with no provider yet can use `DELIVERY_EMAIL_PROVIDER=console` (with `NODE_ENV` not `production`): it sends nothing and prints one line per message; `MAIL_OUTBOX_DIR=/some/dir` keeps the PDFs as files.

## Test them all together

```
docker run -d --name sk-e2e-pg -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=sk -p 55432:5432 postgres:16
DATABASE_URL=postgres://postgres:pw@localhost:55432/sk node tools/e2e_flags.js
```
It wipes that database (and refuses any that is not on this machine), runs the migrations, starts the real server with the four blocks above, the console mail stub and a stubbed AI engine (`tools/e2e/ai-stub.js`), and walks a signed-out visitor through: an off-topic query refused without spending a token, a real search, the results, the sign-up prompt for the PDF, the token wall after three searches (cookie clearing does not reset it), sign-in with the e-mailed code, and the PDF arriving as an attachment. 20 checks. In staging itself, do the same by hand with real keys, and watch `anon_limit` in the analytics events and `GET /api/admin/search/scope`.

What this does not prove: real AI cost and quality (the AI is stubbed), real mail delivery (the console stub), real traffic behind the host's proxy (`TRUST_PROXY`).
