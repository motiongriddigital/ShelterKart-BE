# Mail provider options for the PDF e-mail

Nothing here is signed up for or paid for: it is a list for the owner's decision. Prices were read from each provider's own pages through a web search on 2 Dec 2026 and change often; a search summary is not the price page, so confirm on the provider's pricing page before choosing. The need: transactional mail with a PDF attachment (about 0.1 to 0.5 MB each), a few hundred to a few thousand a month at first.

| Provider | In the code now | Free tier | Paid | Notes |
| --- | --- | --- | --- | --- |
| Resend | yes | 3,000 a month, 100 a day | Pro $20 a month for 50,000, extra $0.90 per 1,000 (one source also showed a $35 tier for 100,000: unconfirmed) | Simple API, attachments supported, developer-friendly. The 100 a day cap on free is the limit to watch. |
| Postmark | yes | none that was confirmed (a trial) | Basic $15 a month for 10,000, extra $1.80 per 1,000 | Strong deliverability record; separate message streams; attachments up to about 10 MB. |
| Brevo | yes | 300 a day, no time limit (sending needs account approval) | Starter about $9 a month (5,000 a month base) | Cheapest paid start; shares a platform with marketing mail; one source gave a different Starter cap, confirm. |
| Amazon SES | no (one new entry) | none outside AWS free offers | $0.10 per 1,000 plus $0.12 per GB of attachments | Cheapest at volume; needs an AWS account, domain verification and a production-access request; the API caps a message at 10 MB. |
| Zoho ZeptoMail | no (one new entry) | 10,000 free credits once | pay as you go, about $2.50 per 10,000 emails, credits valid 6 months | The official page says new pricing applies to sign-ups from 1 July 2026, so the figure needs checking. Counts per recipient. |
| Mailgun | no (one new entry) | 100 a day | Basic from $15 a month for 10,000; Foundation $35 for 50,000 | Established; more setup than the others. |

Recommendation if the owner wants one: Resend or Brevo for a first launch (already in the code, lowest effort, free tier enough for early volume), Postmark if inbox placement matters most and a $15 a month floor is fine, Amazon SES once volume is high.

Whichever is chosen, the client needs: an account in the client's name, the sending domain with SPF, DKIM and DMARC set in DNS (so the mail is not treated as spam), and a sender address (`DELIVERY_FROM`). Sign-in codes and purchase e-mails use the same provider.
