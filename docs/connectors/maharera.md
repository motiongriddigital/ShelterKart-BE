# MahaRERA connector: not built, registered switched off

Checked 2 December 2026 (15:36 to 15:37 UTC) from the build machine with `curl` and the fetch tool. Rule applied: a connector parser is built only from a real response shape seen from the official source (header of `backend/engine/registry.js`), and a site that disallows or blocks automated access is not scraped. Nothing here bypassed a block: no certificate check was switched off, no user agent was disguised, no CAPTCHA was touched, no credentials were entered.

## What was checked

| URL | Result on 2 Dec 2026 |
| --- | --- |
| `https://maharera.maharashtra.gov.in/robots.txt` | HTTP 403 Forbidden (Apache error page), with the default `curl` agent, with a declared research agent, and through the fetch tool. robots.txt could not be read. |
| `https://maharera.maharashtra.gov.in/` and `/terms-conditions` | HTTP 403 Forbidden, same three ways. The terms could not be read. |
| `https://maharerait.maharashtra.gov.in/` (the registration portal) and its `/robots.txt` | The TLS handshake completes but the server sends an incomplete certificate chain (`openssl s_client`: "unable to verify the first certificate"; leaf issued to Maharashtra Real Estate Regulatory Authority by GlobalSign GCC R46 OV TLS CA 2025, intermediate not served). `curl` and the fetch tool refuse the connection. No page, no robots.txt, no terms were read. |
| `https://maharerait.mahaonline.gov.in/` (the older host a secondary guide names) | Connection failed on port 443 after 7 seconds. |

Re-checked later on 2 December 2026 (second pass, `docs/connectors/india-official-sources.md`): `maharerait.maharashtra.gov.in` still has the incomplete chain (`ssl_verify_result=20`); `maharera.maharashtra.gov.in` still answers 403 to `/robots.txt`; `maharerait.mahaonline.gov.in` and `maharera.mahaonline.gov.in` still refuse the connection. Nothing changed and nothing was bypassed.

## What a secondary source says (not verified)

Guides by Housing.com and Homefirst (read through a web search, not through the portal) describe a public project search by registration number that needs no login, and say that opening a project's "original application" sends the visitor to an external page where a CAPTCHA is entered. We could not confirm either statement against the portal. A CAPTCHA step would on its own rule out an automated lookup.

## Why no connector

1. No real response shape (HTML or JSON) was seen from the official source, so any parser would be a guess.
2. The main site refuses automated requests and its robots.txt and terms were unreadable, so a right to automated access was not established.
3. The registration portal could not be reached with certificate verification on, which stays on.

## What is in the code

`DISABLED_CONNECTORS.mh` in `backend/engine/registry.js`: registered, `disabled: true`, no hosts, `lookup` returns a "switched off" answer and never touches the network. It is not in `CONNECTORS`, so it adds nothing to the egress allow-list, the health canary or any lookup. A test pins this.

## What the ladder does for Mumbai meanwhile

The source ladder's official rung (`docs/search/SOURCE-LADDER.md`) reaches MahaRERA pages only through the search lane restricted to official hosts: `*.gov.in` is official in `data/source-tiers.json`, and a finding counts only when it cites an official page the search engine actually returned.

## To build it later

A person with the owner's authority asks MahaRERA in writing for permission (or an API or bulk data feed) for registration-number lookups. Then: save two real responses (a found project and an unknown number) under `backend/test/fixtures/`, write the parser against those, read only fields seen there, add the host to the egress allow-list, add a canary, and move the connector from `DISABLED_CONNECTORS` to `CONNECTORS`. Re-check robots.txt and the terms on the day.
