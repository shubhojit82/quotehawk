# QuoteHawk

Customers price a job; every quote lands in a private CRM at `/admin/`.

| Event | Queue |
|---|---|
| Quote generated, not submitted | Leads |
| Submitted | Delivery |
| Submitted but urgent, spam-like, high value, no phone or needs a site visit | Exceptions |

## Test locally (do this before every commit)
    npm install
    npm test
    npm run dev      # http://localhost:8888 and /admin/  (password: local-admin-password)

Local data is kept in `.data/`. AI is off locally, so keyword matching is used.

## Netlify environment variables
- `ADMIN_PASSWORD` (required, 12+ characters, mark as secret)
- `NOTIFY_WEBHOOK_URL` (optional, Slack-style webhook for alerts and a daily follow-up digest)
- `SESSION_SECRET` (optional)
- `GOOGLE_REVIEW_URL` (optional, your Google Business "ask for reviews" link)

AI drafting uses Netlify AI Gateway automatically and consumes Netlify credits.

## Ship
Commit on `main`. It pushes, runs the tests and deploys.

## Not included
Automatic email/SMS sending (the CRM opens a ready-written draft), per-user admin accounts, payments.
