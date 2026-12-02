# The report PDF by e-mail

Client requirement (2 Dec 2026): the PDF must no longer be downloadable from the website. It is e-mailed to the address the reader gives, as an attachment, so it lands in their inbox.

Switch: `PDF_DELIVERY=email` (default `download`: nothing changes).

## What changes with the switch on

| Before | With `PDF_DELIVERY=email` |
| --- | --- |
| `GET /r/:ref/preview.pdf`, `GET /r/:ref/pdf` return the file | 410 `pdf_by_email` (a browser is sent back to the report) |
| The report call's `pdf` block has `url` and `filename` | `{ kind, ready, delivery: "email", emailUrl }`; same in `/api/me/reports` |
| The report page has a "Download the PDF" link | an "E-mail me the PDF" form |
| The purchase e-mail carries a link to the PDF as well as the attachment | the attachment only (no link to a PDF) |
| | `POST /api/report/:ref/email-pdf` `{ email }` mails the PDF: the full report to a reader who has paid, the free preview otherwise |

Not changed: the public sample reports (`/samples/:id/pdf`) and the home-buying guide (`/guide/pdf`) are marketing downloads that are not a reader's report; say if they should go too.

## The route

`POST /api/report/:ref/email-pdf`: guard order is the token or sign-in guard for the PDF (`ACCOUNTS.meterPdf`: a signed-out visitor is asked to sign up with `ACCOUNTS_ANON_ACCESS=on` and `ANON_PDF=signup`, see `../accounts/ANON-ACCESS.md`), a per-connection limiter, then the handler. It checks the address, finds the report, picks the kind, makes (or fetches the stored) PDF, attaches it and sends. The reply is `{ ok, sent, kind, to }` with the address masked and never carries the PDF. A failed send (provider down, too large) gives its slot back and answers 502, so a reader is not penalised.

A route that mails a file to any address is a spam relay if left open. So: the words of the e-mail are fixed (the project name and the report address, nothing a user types); per address 3 a day whoever asks (`PDF_EMAIL_PER_RECIPIENT_DAY`); per signed-in person 10 a day to their own address and 3 to other addresses; per connection 20 an hour. Counters hold a hash of the address, in memory, one process (a restart forgets them; a database counter is the next step if volume warrants it).

## The mail interface (provider-agnostic)

`backend/engine/delivery.js` already had one interface with providers as entries (`configured(env)` and `send({ to, msg, attachment })`): Resend, Postmark, Brevo. This work adds attachments to the generic `sendEmail` and a development stub, `DELIVERY_EMAIL_PROVIDER=console`: it sends nothing, prints one line per message with the address masked, keeps the last 50 in memory (`OUTBOX`), and with `MAIL_OUTBOX_DIR` writes the message and the PDF as files so the whole flow can be tried with no account. It is refused in production. A new provider is one new entry. The server refuses to start in production with `PDF_DELIVERY=email` and no provider (`engine/configCheck.js`).

## Open decision: which mail provider (nothing is signed up for)

See `PROVIDERS.md` for the options and prices as read on 2 Dec 2026. Needed from the client: the provider, the sending domain (SPF, DKIM and DMARC records on it), and the sender address for `DELIVERY_FROM`.

## Tests

`test/pdfmail.test.js` (the switch, the fixed message, the limits, the console stub, attachments through every real provider's payload), `test/harness/pdf-email.test.js` (the real routes: downloads closed, the form, a mail with a real attachment, limits, provider down, no provider, download mode unchanged).
