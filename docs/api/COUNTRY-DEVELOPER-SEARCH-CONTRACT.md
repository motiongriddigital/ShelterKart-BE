# Front end contract: country, location and "which one?"

For `SEARCH_COUNTRY_STRICT=on` and `SEARCH_DEVELOPER_CHECK=on`. Routes are the existing investigate routes (the front end already proxies `/api/*`). Reasoning and root cause: `docs/search/COUNTRY-STRICT.md`.

## Start a search: `POST /api/investigate`

| Field | Type | Notes |
| --- | --- | --- |
| `query` | string, 3 to 120 | the project or developer name |
| `country` | string | **required.** The country picked on the map: an ISO code (`GB`) or the market code (`uk`) or a name. `UK` is read as `GB` |
| `location` | string, optional | a city or area the buyer typed. **Send nothing when the buyer chose none**: never a default city. A city that belongs to another country is refused |
| `searchFor` | `"project"` or `"developer"`, optional | say it when the buyer chose; otherwise the server decides from the name |
| `market` | string, optional | the country's display name (kept for compatibility) |

Answers (the field `state` tells which):

```jsonc
// 202: the search started; poll GET /api/report/:ref
{ "ok": true, "ref": "SK-8F2C1A9D3B7E" }

// 200: several companies share the name; nothing is researched until the buyer chooses
{ "ok": true, "ref": "SK-1A2B3C4D5E6F", "state": "needs_confirmation",
  "confirm": { "kind": "developer", "message": "More than one company has this name. Which one are you looking for?", "query": "DGS Developers", "location": "",
    "country": { "iso": "IN", "name": "India" },
    "candidates": [ /* cards, below */ ] } }

// 200: nothing in the selected country, and the developer exists elsewhere
{ "ok": true, "ref": "SK-...", "state": "not_found_in_country", "notFound": { /* below */ } }

// 400 { "ok": false, "code": "country_required", "error": "Choose the country the property is in." }
// 422 { "ok": false, "code": "location_country_mismatch", "error": "Mumbai is not in United Kingdom. Change the country or the location.",
//       "country": "GB", "location": "Mumbai", "locationCountries": [ { "iso": "IN", "name": "India" } ] }
// 422 { "ok": false, "code": "out_of_scope", ... }   (the scope guard: not a property or developer search)
// 401 { "ok": false, "code": "auth_required", "reason": "free_limit" | "pdf_signup" }   (docs/accounts/FRONTEND-CONTRACT.md)
```

## Poll: `GET /api/report/:ref`

```jsonc
// 202 working
{ "ok": true, "ready": false, "state": "working", "ref": "SK-...", "phase": "starting" }

// 200 found: a report exists, a PDF may be made
{ "ok": true, "ready": true, "report": { /* ... */ }, "pdf": { "kind": "preview", "ready": true, "url": "/r/SK-.../preview.pdf" } }

// 200 not found in the selected country
{ "ok": true, "ready": false, "state": "not_found_in_country", "ref": "SK-...", "phase": "not_found",
  "notFound": {
    "country": { "iso": "GB", "name": "United Kingdom" },
    "query": "Hubtown Celeste", "location": "",
    "reason": "other_country",
    "message": "We found \"Hubtown Celeste\" in India, not in United Kingdom.",
    "suggestions": [
      { "id": "sg_39c2d02900f6", "kind": "project", "name": "Hubtown Celeste", "developer": "Hubtown Limited", "city": "Worli, Mumbai", "state": "",
        "country": "IN", "countryName": "India", "registrationId": "P51900008925", "projects": null,
        "source": { "label": "maharera.maharashtra.gov.in", "url": "https://maharera.maharashtra.gov.in/..." },
        "confidence": "high", "reason": "Matches the name you typed" } ] } }

// 200 which one?
{ "ok": true, "ready": false, "state": "needs_confirmation", "ref": "SK-...", "phase": "needs_confirmation", "confirm": { /* as above */ } }
```

`notFound.reason` is one of `other_country` (found, but elsewhere), `unverified` (nothing could place a project in the country, or nothing was found: `suggestions` may be empty), `wrong_name`, `wrong_location` (a project with that name, in another city), `not_a_developer` (a developer search whose name no source confirms; carries `confidence`; no suggestions). `state` is also `unavailable` as before (an engine outage). **Show the message, and the cards when there are any. No report and no PDF exist for a `not_found_in_country` or `needs_confirmation` reference** (`/r/:ref/preview.pdf` answers 404).

Server-sent events (`GET /api/investigate/:ref/events`) also carry `not_found` (with `notFound`) and `needs_confirmation` (with `confirm`).

## The card (one shape for projects and companies)

| Field | Meaning |
| --- | --- |
| `id` | stable; send it back to confirm |
| `kind` | `project` or `developer` |
| `name` | the project name, or the company's legal name |
| `developer` | the developer of a project card (empty for a company card) |
| `city`, `state`, `country` (ISO), `countryName` | where it is |
| `registrationId` | the RERA or register number when known, else empty |
| `projects` | number of registered projects, or `null` when unknown |
| `source` | `{ label, url }`: where we saw it (url may be empty) |
| `confidence` | `high`, `medium` or `low`: how well it matches what was typed |
| `reason` | a short plain sentence for the card |

Example developer card (four of these come back for four "DGS" companies):

```json
{ "id": "dv_0c1d2e3f4a5b", "kind": "developer", "name": "DGS Developers Private Limited", "developer": "", "city": "Gurugram", "state": "Haryana",
  "country": "IN", "countryName": "India", "registrationId": "HRERA-PKL-1", "projects": 3,
  "source": { "label": "haryanarera.gov.in", "url": "https://haryanarera.gov.in/..." }, "confidence": "high", "reason": "Registered with a state RERA" }
```

## Confirm: `POST /api/investigate/:ref/confirm`

Body `{ "choiceId": "sg_39c2d02900f6" }` (the `id` of a card of that reference). It starts a **new** search for that card, in the card's own country (a project card searches the project; a company card searches that legal entity only), and answers like a start:

```jsonc
{ "ok": true, "ref": "SK-NEW...", "confirmedFrom": "SK-OLD..." }   // 202: poll the new ref
// 404 { "ok": false, "code": "nothing_to_confirm" }   the reference is not waiting for a choice
// 400 { "ok": false, "code": "unknown_choice" }       the id is not one of its cards
// 401 auth_required / 429 as for any search: a confirmed search is a search and spends the same allowance
```

The PDF exists only for the confirmed (new) reference once it is `ready`.

## What the front end does

1. Send `country` from the market the buyer picked (map) and `location` only when the buyer chose one (not "All ...", never a default).
2. Start. On `202` poll; on `200` with `state` show the cards at once.
3. `ready`: open the report and offer the PDF as before. `not_found_in_country` or `needs_confirmation`: show `message`, then the cards ("Is this what you were looking for?" / "Which one are you looking for?"); a click posts `choiceId` to confirm and polls the new `ref`.
4. `reason: "not_a_developer"`: show the message and let the buyer search again; there are no cards.
