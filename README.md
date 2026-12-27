# QuoteHawk

Customers price a job; every quote, call and email lands in a private CRM at `/admin/`.

| Event | Queue |
|---|---|
| Quote generated, not submitted | Leads |
| Submitted | Delivery |
| Submitted but urgent, high value, no phone or needs a site visit | Exceptions |
| Scored as spam | Spam (kept out of revenue and conversion numbers) |

## Test locally (do this before every commit)
    npm install
    npm test
    npm run dev      # http://localhost:8888 and /admin/  (password: local-admin-password)

Local data is kept in `.data/`. Everything works with **no keys at all**: email, SMS and calls are saved in the CRM and marked "simulated", lead triage uses rules, and quote drafting uses keyword matching. Add keys later to make each one live.

## What it does

**Phone agent (Maya).** A customer calls, Maya asks name, job and address, offers the next three free visit times, books one, creates the request in the CRM, texts the confirmation (and emails it if the caller gives an address) with an "add to calendar" link. If the caller hangs up or nothing fits, a callback lead is created instead. Try it locally without Twilio:

    INBOUND_SECRET=local-inbound npm run dev
    curl -s -X POST "localhost:8888/api/voice/incoming?key=local-inbound" -d "CallSid=CA1&From=+15551230000"
    curl -s -X POST "localhost:8888/api/voice/step?key=local-inbound" -d "CallSid=CA1&SpeechResult=my name is Sam Lee"

To go live, point your Twilio number's "A call comes in" webhook (HTTP POST) at `https://YOUR-SITE/api/voice/incoming?key=INBOUND_SECRET` and the status callback at `/api/voice/status?key=INBOUND_SECRET`. With `TWILIO_AUTH_TOKEN` set, Twilio's signature is also accepted.

**Ways to reach Maya on the website.** The "Ask Maya" popup first asks how the customer wants to talk: **Chat** (typing), **Talk** (Maya speaks every reply and listens through the browser's speech recognition; typing still works) or **Call**. Call shows the business number (set `PUBLIC_PHONE`) and a "Have Maya call me" form. With Twilio keys, Maya rings the customer, books a visit, a free field person is assigned and the confirmation names them. Without keys, or if the call fails, the request becomes a callback lead ("Call the customer back") in the CRM. The form is limited to 3 requests per visitor and 1 per number per hour. Numbers without a country code use `DEFAULT_CALLING_CODE` (default `1`). The CRM at `/admin/` is not linked from the public site; use the direct address.

**Testimonials.** The home page ends with a rotating 3D glass pentagon of customer reviews (name, portrait, stars, comment; arrows and arrow keys work, it pauses on hover). It shows real reviews that customers consented to and a manager published from the request page. Until there are any, it shows six sample reviews labelled "Sample"; to remove them, delete `SAMPLES` in `public/reviews.js`. Customers do not upload photos, so the portrait is a drawn avatar.

**Lead triage.** Every new lead (website, quote, email, phone) is scored 0 to 100 and marked hot, warm, cold or spam. Rules run first. If a model is configured it gives a second opinion; it can add a spam flag but never clears a rule-based one. Spam is parked, gets no confirmation email and sends no team alert. A manager can overrule with "Mark as spam" or "Not spam"; that decision is never overwritten. Leads missed while a model was down are scored by the daily function.

**Scheduling and assignment.** The **Schedule** page, and a card on the dashboard, show a global field calendar for the team (customers never see it). Switch between week, month and year, or show one person. The week view has one row per field person with each visit's time, customer and address (click to open the job) and the free or busy state of every day; month and year show visit counts per person (click to drill down). Below it, a table shows who picked up how many requests, how many visits they have, and how many jobs they finished in that period. Visits are booked in business-hours slots. A field person is never booked twice: if the person you pick is busy, the CRM refuses and shows the other free people (best skills match first, from the **Skills** list on the Team page) and the next openings. Booking without choosing anyone assigns the best free person automatically. If a person has a Cal.com username on the Team page, each booked visit is also created on their own Cal.com calendar (so it shows on their phone), moved when the visit moves and removed when it is cancelled or reassigned; QuoteHawk's own slots and double-booking rules still decide, and a Cal.com error never blocks a booking. The assigned person gets an SMS/email with the job and calendar link, and optionally a call (tick "Also phone the field person", or set `CALL_ASSIGNEE=1` to call on every phone booking).

**Analytics.** Dashboard and Reports show revenue, outstanding, pipeline, funnel, hot leads, spam blocked, visits booked, calls in and booked, calls out, and a per-person table (jobs, visits, calls). The Calls page has the call log and shows which providers are live or simulated.

## Netlify environment variables
Required: `ADMIN_PASSWORD` (12+ characters, mark as secret).

| Turns on | Variables |
|---|---|
| Alerts | `NOTIFY_WEBHOOK_URL` (Slack-style, also a daily follow-up digest), `NOTIFY_EMAIL` (comma list) |
| Sessions | `SESSION_SECRET` (optional, defaults to the admin password) |
| Email | `RESEND_API_KEY`, `MAIL_FROM`, `REPLY_TO` |
| SMS and calls | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` |
| Phone agent and inbound email | `INBOUND_SECRET` (and/or `TWILIO_AUTH_TOKEN`), optional `BUSINESS_NAME`, `VOICE_NAME` (default `Polly.Joanna`), `VOICE_LANGUAGE` (default `en-US`), `DEFAULT_REGION` |
| Call options on the website | `PUBLIC_PHONE` (number shown to customers), `DEFAULT_CALLING_CODE` (default `1`); "Have Maya call me" also needs the Twilio keys and `INBOUND_SECRET` |
| Calendar | `BUSINESS_TZ` (default `America/New_York`), `OPEN_HOUR` 9, `CLOSE_HOUR` 17, `SLOT_HOURS` 2, `WORKING_DAYS` `1-6` (Mon=1, Sun=0), `MIN_NOTICE_HOURS` 2, `DEFAULT_CAPACITY` 1 (visits at once when the team has no workers) |
| AI triage | `PERPLEXITY_API_KEY` (model `TRIAGE_MODEL`, default `sonar`), or any OpenAI-compatible endpoint: `TRIAGE_API_URL`, `TRIAGE_API_KEY`, `TRIAGE_MODEL`; `TRIAGE_TIMEOUT_MS` (default 6000) |
| Calling field staff | `CALL_ASSIGNEE=1` |
| Field people's Cal.com calendars | `CAL_API_KEY` (a Cal.com API key), optional `CAL_EVENT_SLUG` (default `field-visit`; each person needs a matching event type on their Cal.com account) |
| Reviews | `GOOGLE_REVIEW_URL` |

## Free tiers
- **Triage model:** OpenRouter free models, Groq or a local Ollama all speak the OpenAI format, so set `TRIAGE_API_URL` (for example `https://openrouter.ai/api/v1/chat/completions`) and `TRIAGE_MODEL`. Or skip it: the rules alone are free.
- **Email:** Resend's free plan. **SMS and calls:** a Twilio trial only reaches verified numbers, so use it for testing.
- The phone agent prices with keyword matching (no model call) so Twilio's webhook never times out. Quote drafting with AI uses Netlify AI Gateway credits.

## Ship
Commit on `main`. It pushes, runs the tests and deploys.

## Not included
Per-user admin logins (one shared password; team members are a roster, not accounts), online card payments, two-way SMS replies, and syncing to Google Calendar (visits are delivered as `.ics` files).
