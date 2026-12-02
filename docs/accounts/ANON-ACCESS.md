# Signed-out access: a hidden token bucket

Client requirement (2 Dec 2026): move the sign-up wall later. A signed-out visitor may search and open some reports first and is asked to sign up only when an allowance runs out, or when they want the PDF. The allowance is a leaky (token) bucket kept in the database. It is never shown to the visitor.

Switch: `ACCOUNTS_ANON_ACCESS=on` (default off: every route behaves exactly as before). Needs `ACCOUNTS_ENABLED=on`.

## What happened before

With accounts on and `ACCOUNTS_SEARCH_GATE=view` (the default): `POST /api/investigate` was open, but the progress stream, the report page and the report call were behind sign-in, so a signed-out visitor could start a search and then saw a sign-in wall before any result. `GET /r/:ref/preview.pdf` had no guard at all (anyone holding the reference could fetch it). So the real order was search, then wall, then results: not the intended search, results, PDF.

## The flow now

| Signed-out visitor does | Costs | When the bucket is empty |
| --- | --- | --- |
| Starts a search (`POST /api/investigate`) | 1 token (given back if the request fails: bad input, out of scope, busy, paused) | 401 `auth_required`, `reason: free_limit` |
| Opens a report they searched for | nothing | n/a |
| Opens another report (page, report call, progress stream) | 1 token, once per report per device | 401 (the page redirects to `/signin?next=...`) |
| Asks for the free PDF (`/r/:ref/preview.pdf`) | `ANON_PDF=signup` (default): always asks to sign up, `reason: pdf_signup`. `ANON_PDF=metered`: 1 token, once per report | 401 / redirect |
| The full paid PDF, quotes, checkout | unchanged: sign-in guard | unchanged |

A signed-in user is never metered here (the existing per-user daily caps still apply). The visitor never sees a count: no header, no field, no number in any reply.

**Two readings of the client's words, and the choice.** "Get some PDFs first, sign up at a limit" and "asked to sign up when they want the PDF" pull apart. The PDF is the point where the visitor has the most to gain and where we most want an account, so by default the PDF is the sign-up moment (`ANON_PDF=signup`); the allowance covers searching and reading. `ANON_PDF=metered` gives the other reading (a few free PDFs, then the wall) with one setting and no code change.

## Telling one anonymous visitor from another

Options weighed, with the verdict:

| Option | Survives clearing cookies | Shared address (office, campus, mobile carrier) | Cost / privacy | Verdict |
| --- | --- | --- | --- | --- |
| IP address only | yes | one budget for everyone behind it: false walls | none | Not alone: too many false positives |
| Signed cookie only | no: one click resets | fine | none | Not alone: trivial reset |
| Local ID (localStorage) | no, same as a cookie | fine | needs front-end code | No gain over the cookie |
| Browser fingerprint (canvas, fonts, etc.) | mostly | fine | a script in the page, a consent question under DPDP and GDPR, spoofable, a vendor if hosted | Rejected for now |
| Server-side header hash (user agent, language) | yes | merges everyone with the same phone model | weak signal, many collisions | Rejected |
| Turnstile or any CAPTCHA | n/a: it proves a human, not which human | n/a | needs a Cloudflare account and keys, adds friction | Not an identity: an escalation tool (open decision) |
| Proof of work (already built: `BOT_GUARD`) | n/a | n/a | free, runs before every new research | Kept as it is |
| **Signed cookie plus the network, both buckets must pass** | **bounded** | **room for several visitors** | **none, two peppered hashes** | **Chosen** |

How the chosen design behaves:

- A request must have a token in the device bucket (signed `sk_visitor` cookie, HttpOnly, one year) and in the network bucket (client address; IPv6 cut to its /64 so a home line's rotating addresses are one network). Spending is all-or-nothing across both, under a database lock, so concurrent requests cannot overspend.
- The network bucket is larger (default 12 against 4 per device) so a few people can share an address. A person who clears cookies gets a fresh device bucket but is still held by the network bucket: at most 12 tokens an hour from one address instead of 4. A false wall on a crowded address costs the visitor one sign-up, which is the outcome we want anyway, so the network cap is set tight.
- Both keys are peppered hashes (`AUTH_PEPPER`). No cookie value and no address is stored. Buckets idle for two hours are deleted (an idle bucket is full anyway), grants after 30 days.
- Honest limit: someone who changes both cookie and address (a VPN pool, many proxies) gets a fresh allowance each time. The allowance is a conversion tool and a spend brake, not a security control: new research is still behind the proof of work, the daily research caps and the budget stop. Where abuse appears, the escalation is Turnstile on the first request of a new visitor (see open decisions).

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `ACCOUNTS_ANON_ACCESS` | off | the switch |
| `ANON_TOKENS_PER_HOUR` | 4 | per device: bucket size and refill per hour (one token back every 15 minutes) |
| `ANON_NETWORK_TOKENS_PER_HOUR` | 12 | per network, never below the device figure |
| `ANON_PDF` | signup | `signup` or `metered` |

Needs `AUTH_PEPPER` and, in production, `DATABASE_URL` (the existing account checks already require both). Tables: `anon_buckets`, `anon_grants` (`backend/anon_access.sql`).

## Where it lives

`backend/accounts/bucket.js` (the pure leaky-bucket arithmetic, shared by both stores), `backend/accounts/anon.js` (visitor identity and spending), `backend/accounts/index.js` (`metered(...)` guards: `guardStart`, `meterView`, `guardPage`, `meterPdf`), `backend/accounts/store.js` (`anonSpend`, `anonHasGrant`, `anonGrant`, cleanup in `purge`). Refusals are counted as analytics event `anon_limit` with the kind and reason only.

## Tests

`test/anon.test.js` (the arithmetic, cookie, wall, refill, cookie clearing, shared address, refund, grants, off-path), `test/anonpg.test.js` (needs `TEST_DATABASE_URL`: twenty concurrent connections spending one bucket of five let exactly five through), `test/harness/anon-flow.test.js` (the real routes).

## Not measured

Real traffic: the defaults (4 and 12 per hour) are a starting guess. Watch `anon_limit` events against searches and sign-ups and tune.
