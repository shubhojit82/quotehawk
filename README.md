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

**Ways to reach Maya on the website.** The "Ask Maya" popup first asks how the customer wants to talk: **Chat** (typing), **Talk** (Maya speaks every reply and listens through the browser's speech recognition; typing still works) or **Call**. A **Call us** button in the page header (next to the account button, and in the phone menu) opens the popup straight on Call. It is the customer-service line: Maya talks through the problem, the lead is triaged and ranked, a visit is booked in a free slot, a field person is assigned, and the job lands in the CRM and the field calendar. Call shows the business number (set `PUBLIC_PHONE`) and a "Have Maya call me" form. With Twilio keys, Maya rings the customer, books a visit, a free field person is assigned and the confirmation names them. Without keys, or if the call fails, the request becomes a callback lead ("Call the customer back") in the CRM. The form is limited to 3 requests per visitor and 1 per number per hour. Numbers without a country code use `DEFAULT_CALLING_CODE` (default `1`). The CRM at `/admin/` is not linked from the public site; use the direct address.

**About page.** `/about` has the company vision and mission, linked from the footer (Company column).

**Testimonials.** The home page ends with a rotating 3D glass carousel of customer reviews (three readable at once on desktop, a rotating five-sided prism on phones) (name, portrait, stars, comment; arrows and arrow keys work, it pauses on hover). It shows real reviews that customers consented to and a manager published from the request page. Until there are any, it shows six sample reviews labelled "Sample"; to remove them, delete `SAMPLES` in `public/reviews.js`. Customers do not upload photos, so the portrait is a drawn avatar.

**Lead triage.** Every new lead (website, quote, email, phone) is scored 0 to 100 and marked hot, warm, cold or spam. Rules run first. If a model is configured it gives a second opinion; it can add a spam flag but never clears a rule-based one. Spam is parked, gets no confirmation email and sends no team alert. A manager can overrule with "Mark as spam" or "Not spam"; that decision is never overwritten. Leads missed while a model was down are scored by the daily function.

**Scheduling and assignment.** The **Calendar** page shows a global field calendar for the team (customers never see it). Switch between day, week, month and year, or show one person. Pick a day to list its bookings, then pick a booking to expand its status, who it is assigned to and who assigned it, payment status, customer, address and job, with a button to open the job. The week view has one row per field person with each visit's time, customer and address (click to open the job) and the free or busy state of every day; month and year show visit counts per person (click to drill down). Below it, a table shows who picked up how many requests, how many visits they have, and how many jobs they finished in that period. Visits are booked in business-hours slots. A field person is never booked twice: if the person you pick is busy, the CRM refuses and shows the other free people (best skills match first, from the **Skills** list on the Team page) and the next openings. Booking without choosing anyone assigns the best free person automatically. If a person has a Cal.com username on the Team page, each booked visit is also created on their own Cal.com calendar (so it shows on their phone), moved when the visit moves and removed when it is cancelled or reassigned; QuoteHawk's own slots and double-booking rules still decide, and a Cal.com error never blocks a booking. The assigned person gets an SMS/email with the job and calendar link, and optionally a call (tick "Also phone the field person", or set `CALL_ASSIGNEE=1` to call on every phone booking).

**Dashboard.** Built to be read in seconds: four headline numbers (revenue, outstanding, needs attention, visits this week), the "Needs attention" list, then two sections that stay closed until clicked: **This week** (visits per day, done, still without a field person, new requests) and **More detail** (funnel, revenue by month, team workload, calls, lead quality).

**Field profiles.** The Team page shows each person's expertise, work area, years with QuoteHawk, star rating and the customer reviews of their jobs, so whoever assigns work can choose well. "Add a sample field team" creates five invented people with sample reviews (labelled Sample, no phone or email, so nothing is sent to them); remove them with one click.

**Customer requests and accounts.** Email is required on every public form (instant quote, Maya chat, callback request); phone is optional. When a request is submitted, or a callback is asked for, the customer is acknowledged at once by email and, if they gave a phone number, by text (WhatsApp when `TWILIO_WHATSAPP_FROM` is set). On the quote the customer picks a day from a calendar and a free time (from `/api/slots`, which uses the opening hours and who is booked) and types an address with suggestions from OpenStreetMap through Photon (`/api/places`, free, no key); any address typed by hand is accepted. A quote made as a guest joins a customer account automatically when the email and phone match the account's (at registration, at sign-in, and for later quotes), and an account can also find a request by its number plus the email or phone on it (every detail given must match), or by email and phone together without the number. Matches are previewed first and only linked when the customer chooses *Add to my profile*; a request already linked to another account is refused. Each added request is followed on the progress tracker (Received to Paid) and can be searched by number. Caveat: the email is not verified, so matching on email and phone is a convenience, not strong proof of identity.

**Pricing and business sign-ups.** `/pricing` shows the plans from `lib/business.mjs` (the only place prices live): three monthly subscriptions (Solo $29, Crew $79, Business $199; yearly is ten months), pay as you go ($2 per submitted quote request), and two one-time white-label packages (Your brand $1,500, Custom build $4,500, optional $49 a month care plan). A business signs up with `POST /api/business/signup`: it is stored, acknowledged by email, and you are alerted; the owner (and only the owner) sees them on the CRM *Business* page with monthly recurring revenue, and moves each through new, trial, active, cancelled or declined. Stripe webhooks are not wired yet, so mark a business *active* yourself once it pays.

**Landing page visuals.** `public/dream.js` and `public/dream.css` add the animated scenes, scroll reveals, 3D tilt, story rail and gliding hawk on top of the page without changing its content (they re-apply after every re-render and switch off under `prefers-reduced-motion`). The logo is `public/favicon.svg` (with `favicon.ico`, `apple-touch-icon.png`, `icon-512.png`) and is linked from every page. Signed-in customers get a Sign out button in the header on every page.

**Branded emails.** Every email (request received, status updates, visit booked, your technician, CRM messages, owner alerts, technician jobs, user invites) is sent as HTML in the website's look (dark panel, cyan QUOTEHAWK wordmark, button, reference in the footer) plus a plain-text copy. Step-by-step setup for sending, `REPLY_TO` and the inbound webhook: [docs/EMAIL-SETUP.md](docs/EMAIL-SETUP.md). One layout lives in `lib/email-template.mjs`; set `BUSINESS_NAME` and `PUBLIC_PHONE` to change the footer. All customer text is HTML-escaped.

**Users and access levels.** The owner (whoever has `ADMIN_PASSWORD`) is the only super admin. On the **Users** page an admin onboards people by name and email, picks an access level, and the new user is emailed a temporary password (needs `BREVO_API_KEY` or `RESEND_API_KEY`; without one the admin is shown the password once to pass on). The user signs in with their email and must choose their own password first. Levels: **Admin** (everything, plus users), **Assignment manager** (requests, calendar, calls, reports, team), **Customer service agent** (no team changes or reports), **Finance** (invoices, payments, customers, reports) and **View only**. Only the owner can create or change admins; nobody can change their own access. Admins can disable, reset or remove users (which signs them out) and see user analytics: who is active, invited, disabled, sign-ins, actions in 7 days and a recent-activity feed. Levels are enforced on the server for changes, team edits and users; the menu hides pages a level should not use, but business analytics reads are not blocked at the API.

**Analytics.** Dashboard and Reports show revenue, outstanding, pipeline, funnel, hot leads, spam blocked, visits booked, calls in and booked, calls out, and a per-person table (jobs, visits, calls). The Calls page has the call log and shows which providers are live or simulated.

## Database
Everything the CRM keeps (requests, team and photos, users, calls, customer accounts) is stored by `lib/store.mjs` in one table, `kv (k, v)`, in a SQL database.
- **Live site:** set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in Netlify and redeploy. Create a free database with `turso db create quotehawk` (a plain libSQL database: do not add `--tursodb`), then `turso db show quotehawk --http-url` (use that URL, or the `libsql://` one) and `turso db tokens create quotehawk`. The table is created on first use and talks to Turso over HTTPS, so there is no extra package. Without these two settings the live site keeps using Netlify Blobs. Switching starts with an empty database: data already in Netlify Blobs is not copied over.

  **If data seems to vanish after a deploy,** the site is switching between the two stores. Both settings need the Functions scope (Netlify, Site configuration, Environment variables, edit, tick all scopes and contexts) and must be set on every deploy. Sign in as the owner and open **Business** to see which store is live and how many requests, customers and users it holds. A warning appears there when only one of the two settings is visible.
- **Running locally (`npm run dev`):** a SQLite file, `.data/quotehawk.db`, so data survives restarts (delete the file for a clean slate). Set the same two Turso settings to run locally against Turso instead. Older Node versions without `node:sqlite` fall back to `.data/db.json`.
- The tests run on an in-memory store and a fake Turso server, so they never need a database.

## Netlify environment variables
Required: `ADMIN_PASSWORD` (12+ characters, mark as secret).

| Turns on | Variables |
|---|---|
| Database (all CRM data) | `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (free Turso database, see "Database" below). Without them the live site uses Netlify Blobs |
| Business sign-ups | `STRIPE_SECRET_KEY` (optional): subscriptions then go to Stripe Checkout with a 14 day trial; without it the sign-up is recorded and you follow up from the CRM *Business* page |
| Alerts | `NOTIFY_WEBHOOK_URL` (Slack-style, also a daily follow-up digest), `NOTIFY_EMAIL` (comma list) |
| Sessions | `SESSION_SECRET` (optional, defaults to the admin password) |
| Email | `BREVO_API_KEY` (free, any recipient, one verified sender, see docs/EMAIL-SETUP.md) or `RESEND_API_KEY` (sandbox: only reaches its owner), plus `MAIL_FROM`, `REPLY_TO` |
| SMS and calls | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`. Free alternatives: `TWILIO_WHATSAPP_FROM` (WhatsApp sandbox, sends texts on WhatsApp instead of SMS) and a Telegram bot as `NOTIFY_WEBHOOK_URL` for owner alerts, see [docs/MESSAGING-SETUP.md](docs/MESSAGING-SETUP.md) |
| Maya talks like a person on the phone | Either her own `VOICE_API_URL` + `VOICE_API_KEY` + `VOICE_MODEL` (best for a free Groq key: lead triage then stays rules-only and does not use up the daily quota), or the same AI settings as lead triage (`PERPLEXITY_API_KEY`, or `TRIAGE_API_URL` + `TRIAGE_API_KEY` + `TRIAGE_MODEL`, e.g. a free Groq or Gemini key). Maya then listens to the problem in the caller's own words, answers naturally, offers real calendar openings, books, updates the CRM and emails the customer and the technician. Without a model she asks fixed questions. Optional `VOICE_AI_TIMEOUT_MS` (default 7000) |
| One voice for Maya on the website and the phone | `TTS_API_KEY` (an OpenAI key; or any OpenAI-compatible speech service through `TTS_API_URL`), optional `TTS_MODEL` (default `gpt-4o-mini-tts`), `TTS_VOICE` (default `coral`, a warm female voice; `shimmer` and `nova` are softer or brighter) and `TTS_STYLE`. Both the site and Twilio play audio from `/api/tts`. Without it the phone uses `VOICE_NAME` and the site the best voice in the visitor's browser |
| Links in automatic emails | `PUBLIC_URL` (optional, default `https://quotehawk.netlify.app`). A daily job at 13:00 UTC emails visit reminders, payment reminders, review requests, maintenance reminders and quote follow-ups |
| Phone agent and inbound email | `INBOUND_SECRET` (and/or `TWILIO_AUTH_TOKEN`), optional `BUSINESS_NAME`, `VOICE_NAME` (default `Polly.Joanna-Neural`, a warm natural female voice; try `Polly.Salli-Neural` or `Polly.Danielle-Neural`), `VOICE_LANGUAGE` (default `en-US`), `DEFAULT_REGION` |
| Call options on the website | `PUBLIC_PHONE` (number shown to customers), `DEFAULT_CALLING_CODE` (default `1`); "Have Maya call me" also needs the Twilio keys and `INBOUND_SECRET` |
| Calendar | `BUSINESS_TZ` (default `America/New_York`), `OPEN_HOUR` 9, `CLOSE_HOUR` 17, `SLOT_HOURS` 2, `WORKING_DAYS` `1-6` (Mon=1, Sun=0), `MIN_NOTICE_HOURS` 2, `DEFAULT_CAPACITY` 1 (visits at once when the team has no field technicians) |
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
Fine-grained read permissions per page (levels control writes, team and users), online card payments, two-way SMS replies, and syncing to Google Calendar (visits are delivered as `.ics` files).
