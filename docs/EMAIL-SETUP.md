# Email setup: website → owner → customer → technician, and replies back

QuoteHawk sends every email through [Resend](https://resend.com) (free: 3,000 emails a month, 100 a day) and receives replies through Resend too. With no keys set, everything is **simulated**: the message is logged in the CRM as "simulated" and nothing leaves your machine.

## Setup for `quotehawk.netlify.app` with no custom domain

You can run the whole loop with one address, `shubhojit.chowdhury@icloud.com`:

1. **Sign up to Resend with that same iCloud address.** Without a verified domain Resend only delivers to the address on the account, so this is what makes mail arrive.
2. In Netlify (Functions scope) set:
   - `RESEND_API_KEY` = your `re_...` key
   - `NOTIFY_EMAIL` = `shubhojit.chowdhury@icloud.com`
   - `INBOUND_SECRET` = a long random string
   - `REPLY_TO` = `support@<id>.resend.app` (Resend → Emails → Receiving → three dots → Receiving address). This needs no domain.
   - Leave `MAIL_FROM` unset (it defaults to `onboarding@resend.dev`).
3. Add the Resend webhook (part 3d) at `https://quotehawk.netlify.app/api/inbound/email?key=<INBOUND_SECRET>`, then redeploy.
4. **Test as the customer yourself:** submit a quote on the site using `shubhojit.chowdhury@icloud.com` as the customer email. You get the owner alert and the customer confirmation, both at that address. Reply to the confirmation: the reply appears in the CRM thread as unread.

What will not work until you own a domain: emails to real customers and to technicians with other addresses (Resend refuses them, the CRM logs `failed`). Their SMS and the CRM itself still work, and the app never loses the lead. Netlify's `netlify.app` address cannot be verified in Resend, because you do not control its DNS.

Some mail providers file `onboarding@resend.dev` mail in Junk the first time. Check there if nothing arrives.

## Who gets which email

| Moment | Goes to | Needs |
|---|---|---|
| Customer asks for a quote or sends an enquiry | Customer: "We received your request" (with tracking link) | `RESEND_API_KEY` |
| Same moment | Owner: "new lead" / "hot lead" alert | `NOTIFY_EMAIL` |
| Visit booked, stage changes (scheduled, in progress, completed, invoiced, paid) | Customer | `RESEND_API_KEY` |
| Visit booked or technician reassigned | Customer: "Your visit is booked" / "Your technician", with the technician's photo | `RESEND_API_KEY` |
| Job assigned, visit booked, changed or cancelled | Technician (email and SMS) | team member has an email |
| Request confirmed; visit cancelled | Customer | an email service |
| Customer creates an account | Customer: "Welcome to QuoteHawk" | an email service |
| Phone call ends in a booking or a callback | Customer: confirmation or "We will call you back" (when the agent got an email) | an email service |
| **Day before or day of a visit** | Customer: "Reminder: your visit" (sent by the daily job) | an email service |
| **Invoice unpaid for 7 days** | Customer: payment reminder, weekly, up to 3 times | same |
| **Paid, a day later** | Customer: "How did we do?" with the review link | same |
| **Maintenance reminder date reached** | Customer: "Time for your maintenance check" | same |
| **Quote left unsent for a day** | Customer: "Your quote is waiting" (once, within 14 days) | same |
| Owner types a message in the CRM and picks Email | Customer | `RESEND_API_KEY` |
| CRM user invited, access changed, password reset | That user | `RESEND_API_KEY` |
| **Customer replies to any email** | The CRM thread, plus a "Customer replied" alert to the owner | `REPLY_TO`, `INBOUND_SECRET`, webhook (part 3) |
| **Technician replies** | The CRM thread, **staff only** (never shown to the customer) | same as above |

The time-based emails run once a day at 13:00 UTC from the scheduled function `netlify/functions/daily-followups.mjs`; each is sent once (the payment reminder weekly) and noted in the request's timeline. Links in them use `PUBLIC_URL` (default `https://quotehawk.netlify.app`, or Netlify's `URL`). Where this guide says `RESEND_API_KEY`, `BREVO_API_KEY` works the same (section 1b).

All emails use the branded layout in `lib/email-template.mjs` and also carry a plain-text copy.

## 1. Send email (Resend account and API key)

1. Sign up at https://resend.com (free).
2. **API Keys → Create API Key** → permission "Sending access" → copy the `re_...` key.
3. In Netlify: **Site configuration → Environment variables → Add a variable**, tick the **Functions** scope, and add:
   - `RESEND_API_KEY` = the `re_...` key
   - `NOTIFY_EMAIL` = your own address (comma-separate several)
4. Redeploy (Deploys → Trigger deploy).

**Important limit.** Until you verify a domain, the default sender `onboarding@resend.dev` can only deliver to the address you signed up to Resend with. Mail to customers and other staff is refused and the CRM logs it as `failed`. That is enough to test owner alerts. To email customers you need part 2.

## 1b. Send to anyone for free, with no domain (Brevo)

Resend's free sandbox only delivers to the email you registered with, so a new CRM user, a customer or a judge with another address never gets the mail. Brevo's free plan (300 emails a day) sends to anyone from one address you verify, with no domain.

1. Sign up at https://www.brevo.com (free, no card).
2. Open https://app.brevo.com/senders/list (Senders, Domains & Dedicated IPs, **Senders**), click **Add a sender**, enter a name and your email (a Gmail address is best, iCloud mail often lands in spam), and confirm the code Brevo emails you.
3. Open https://app.brevo.com/settings/keys/api (SMTP & API, **API Keys**), click **Generate a new API key**, copy it (starts with `xkeysib-`).
4. In Netlify add, with all scopes ticked including Functions:
   - `BREVO_API_KEY` = the key (Secret)
   - `MAIL_FROM` = `QuoteHawk <the-verified-sender@gmail.com>` (must be exactly the address you verified)
5. Redeploy (GitHub Actions, **Run workflow**). While `BREVO_API_KEY` is set it is used instead of Resend for every email. Keep `RESEND_API_KEY` if you use Resend's inbound webhook for replies.
6. Check: in the CRM add a user with an address that is not yours. They get the email; if not, the box shows the temporary password and Brevo's **Logs** (Transactional, Logs) shows why.

## 2. Send to everyone (verify a domain you own)

1. Resend → **Domains → Add Domain** (e.g. `mail.yourbusiness.com`, a subdomain is fine).
2. Add the DNS records Resend shows (SPF, DKIM) at your domain provider. Click **Verify**; it usually takes minutes.
3. In Netlify add `MAIL_FROM` = `YourBusiness <quotes@mail.yourbusiness.com>` and redeploy.

No domain? You can only demo owner alerts and simulated mode. A domain costs a few dollars a year.

## 3. Receive replies (REPLY_TO and the inbound webhook)

Every email says "Reply to this email to reach us" and carries the reference `QH-XXXXXXXX` in the subject. A reply must land in a mailbox Resend can read.

**a. Get a receiving address**
- Quick, no domain: Resend → **Emails → Receiving** tab → three dots → **Receiving address**. It looks like `anything@<id>.resend.app`. Any name before the `@` works.
- Or on your own domain: Resend → Domains → your domain → enable receiving and add the **MX** record it shows. Do this only on a subdomain that has no other mailboxes (the MX record redirects all its mail to Resend).

**b. Set the reply address.** In Netlify add `REPLY_TO` = `support@<id>.resend.app` (or `support@mail.yourbusiness.com`). Replies from customers and technicians now go there.

**c. Choose a secret.** In Netlify add `INBOUND_SECRET` = a long random string (for example the output of `openssl rand -hex 24`). Redeploy.

**d. Add the webhook.** Resend → **Webhooks → Add Webhook**:
- Endpoint URL: `https://quotehawk.netlify.app/api/inbound/email?key=<INBOUND_SECRET>`
- Event: `email.received`
- Click **Add**.

Resend's webhook only carries details of the email, not the body. QuoteHawk fetches the text itself using `RESEND_API_KEY`, so the key from part 1 must be set.

**What happens to a reply**
1. It is matched to the request by the `QH-XXXXXXXX` reference in the subject, otherwise by the sender's email address.
2. It appears in the request's message thread (unread) and the owner gets a "Customer replied" alert.
3. A reply from a team member's email address is saved as staff only.
4. An email from someone unknown becomes a new lead.
5. A wrong or missing `key` returns 401, so strangers cannot post into your CRM.

## 4. Test every leg

| Test | How | Expected |
|---|---|---|
| Keys work | Submit a quote on the site using your own email | "We received your request" arrives; owner alert arrives at `NOTIFY_EMAIL` |
| Delivery status | CRM → open the request → message thread / timeline | `sent`. `simulated` means no `RESEND_API_KEY`. `failed` usually means unverified domain (part 2) or a wrong key |
| Owner to customer | CRM → request → write a message → Email | Customer gets the branded email with a "Track your request" button |
| Customer reply | Reply to that email | Within seconds the CRM shows it as unread, and you get "Customer replied" |
| Technician | Add a team member with an email, assign them a job | They get the job email. Their reply shows as "(from name, field technician)" and is hidden from the customer's account page |
| Webhook alone | In Resend → Webhooks → your webhook → **Logs** | `200`/`202` responses. `401` = wrong `key`, `502` = `RESEND_API_KEY` missing or wrong |

Local check of the inbound path, without Resend (dev server started with `INBOUND_SECRET=local-inbound npm run dev`):

```
curl -X POST 'http://localhost:8888/api/inbound/email?key=local-inbound' \
  -H 'content-type: application/json' \
  -d '{"from":"Cy <cy@example.com>","subject":"Re: [QH-ABCDEF12] question","text":"Can you come at 9?"}'
```

## Variables used

| Variable | Purpose |
|---|---|
| `RESEND_API_KEY` | Send mail and read received mail |
| `MAIL_FROM` | Sender, on your verified domain (default `QuoteHawk <onboarding@resend.dev>`) |
| `REPLY_TO` | Where replies go (a Resend receiving address) |
| `NOTIFY_EMAIL` | Owner alerts, comma-separated |
| `INBOUND_SECRET` | The `key` in the webhook URL |
| `BUSINESS_NAME`, `PUBLIC_PHONE` | Shown in each email's footer and the technician safety note |

## Limits and cautions

- Resend free plan: 100 emails a day and 3,000 a month. Daily follow-ups count too.
- Keep `INBOUND_SECRET` private: anyone with the URL can add messages to your CRM. If it leaks, change it in Netlify and in the Resend webhook, then redeploy.
- Attachments in replies are ignored; only the text is saved.
