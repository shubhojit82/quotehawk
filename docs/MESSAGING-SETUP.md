# Free SMS, WhatsApp and phone alerts

Email is covered in [EMAIL-SETUP.md](EMAIL-SETUP.md). This page is for text messages. Nothing here needs a custom domain. With no keys everything stays simulated.

| Who | What | Free option | Cost |
|---|---|---|---|
| **You (owner)**: new lead, hot lead, quote approved, customer replied, daily follow-up digest | Phone notification | **Telegram bot** (below) | Free, no limits that matter |
| **Technicians and customers**: visit booked, technician assigned, status updates | Text message | **WhatsApp via the Twilio sandbox** (below) | Free, but every person must opt in first |
| Same, as a real SMS | SMS | Twilio **trial** account | Free trial credit, can only text numbers you verify; real SMS to the public needs a paid account |

There is no truly free SMS to the public anywhere. For your own phone use Telegram; for testing the customer and technician texts use the WhatsApp sandbox.

## A. Owner alerts on your phone (Telegram, free)

1. In Telegram search **@BotFather** → send `/newbot` → pick a name → copy the **token** (looks like `123456:ABC...`).
2. Open your new bot and press **Start**, then send it any message ("hi").
3. In a browser open `https://api.telegram.org/bot<TOKEN>/getUpdates` and find `"chat":{"id":123456789`. That number is your chat id.
4. In Netlify (Functions scope) add one variable, marked **Secret** because the URL contains the token:

   `NOTIFY_WEBHOOK_URL` = `https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>`

5. Redeploy. Every owner alert is now pushed to Telegram, plus the daily follow-up digest.

Test it before deploying: `curl -X POST 'https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>' -H 'content-type: application/json' -d '{"text":"QuoteHawk test"}'`.

Slack works the same way: create an Incoming Webhook and paste its URL as `NOTIFY_WEBHOOK_URL`. You can only use one URL.

## B. WhatsApp to technicians and customers (Twilio sandbox, free)

1. Sign up at https://twilio.com (free trial, no card needed for the sandbox).
2. Console → **Messaging → Try it out → Send a WhatsApp message**. Note the sandbox number (normally `+1 415 523 8886`) and your join phrase (`join two-words`).
3. **Each person who should receive texts** (you, each technician, each test customer) sends `join two-words` from their own WhatsApp to the sandbox number. The sandbox link lasts 72 hours, then they send it again. The sandbox only delivers to people who joined.
4. In Netlify (Functions scope) add:
   - `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` from the Twilio console front page (mark the token Secret)
   - `TWILIO_WHATSAPP_FROM` = `+14155238886` (the sandbox number, digits with `+`)
   - optional `DEFAULT_CALLING_CODE` = your country code without `+` if numbers are saved without one (default `1`)
5. Redeploy. While `TWILIO_WHATSAPP_FROM` is set, every text the CRM would send as SMS goes out on WhatsApp instead.

Also: you can only send free-form text within 24 hours of the person's last message to the sandbox. Outside that window WhatsApp needs a pre-approved template, which needs a paid, approved WhatsApp sender. So the sandbox is for testing and for a small crew who keep chatting; for real customers you would need Twilio's approved WhatsApp sender.

## C. Real SMS (only if you want it)

Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` (your Twilio number, e.g. `+15550001111`) and leave `TWILIO_WHATSAPP_FROM` unset. A trial account texts only numbers you verify in the Twilio console and prefixes each message with a trial notice. Phone calls (Maya, click-to-call) also use `TWILIO_FROM`.

## Check it worked

CRM → open a request → message/timeline. Each text shows `sent`, `simulated` (no keys), or `failed`. Common `failed` causes: the person has not joined the sandbox (or 72 hours passed), the number has no country code, or a trial account texting an unverified number.
