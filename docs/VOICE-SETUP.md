# Turn on Maya, the AI voice agent, for free

What you get: a customer calls, Maya answers like a person, understands the problem, checks the calendar, books a visit, updates the CRM, and the customer and technician get their emails. Everything below uses free plans only, with no card.

| # | What | Cost | Netlify variables |
|---|------|------|-------------------|
| 1 | The brain: a chat model | Free (Groq free plan) | `VOICE_API_URL`, `VOICE_API_KEY`, `VOICE_MODEL` |
| 2 | The phone number | Free (Twilio trial credit) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, `INBOUND_SECRET` |
| 3 | The voice | Free: Twilio's Amazon Polly voice on the phone, the visitor's browser voice on the website | `VOICE_NAME` (optional) |

Do not set `TTS_API_KEY` (paid). The phone and the website then sound different but both are female and friendly. A single identical voice everywhere needs a paid speech service.

## Step 1. The brain (Groq, free, no card)

1. Sign up at https://console.groq.com (Google or GitHub login).
2. Open https://console.groq.com/keys, click **Create API Key**, name it `quotehawk`, copy the `gsk_...` key (shown once).
3. Test it in a terminal (replace the key):

```
curl -s https://api.groq.com/openai/v1/chat/completions \
  -H "Authorization: Bearer gsk_YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"model":"openai/gpt-oss-20b","reasoning_effort":"low","messages":[{"role":"user","content":"Say hello in five words."}]}'
```

A reply with `"content":"..."` means it works. `invalid_api_key` is a wrong key; `model_not_found` means the model is not on your plan (the list for your key: https://console.groq.com/docs/models).

4. Netlify variables:
   - `VOICE_API_URL` = `https://api.groq.com/openai/v1/chat/completions`
   - `VOICE_API_KEY` = your `gsk_...` key (mark it Secret)
   - `VOICE_MODEL` = `openai/gpt-oss-20b` (free plan, very fast). Other free-plan options: `openai/gpt-oss-120b` (smarter, slower). Note: `llama-3.3-70b-versatile` is not on the free plan.

Free plan limits (Groq): 10 requests a minute and 100 a day for these models, shared by everything using your key. Each thing a caller says is one request, so roughly 10 to 15 whole calls a day. That is plenty for a demo: do not share the key or leave it in a loop. Use `VOICE_*` (not `TRIAGE_*`) so website lead triage stays rules-only and does not use the daily allowance.

Alternative brain: Google Gemini, key at https://aistudio.google.com/apikey, `VOICE_API_URL` = `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, `VOICE_MODEL` = `gemini-2.0-flash`. Free limits change often, check the AI Studio page.

If the model is slow (over 7 seconds), over its limit or down, Maya carries on with the fixed questions, so the call still ends with a booking or a callback request.

## Step 2. The phone number (Twilio trial, free)

1. Sign up at https://www.twilio.com/try-twilio and verify your own mobile number. No card is needed for the trial, and it comes with free credit.
2. In the console, **Phone Numbers, Manage, Buy a number**, pick one with **Voice** capability (paid from the trial credit, not your money).
3. On the console home page copy the **Account SID** (starts with `AC`) and **Auth Token**.
4. Netlify variables:
   - `TWILIO_ACCOUNT_SID` = the SID
   - `TWILIO_AUTH_TOKEN` = the token (Secret)
   - `TWILIO_FROM` = your Twilio number, for example `+15551234567`
   - `INBOUND_SECRET` is already set. Use its value below.
5. In Twilio, **Phone Numbers, Manage, Active numbers**, click the number, **Voice Configuration**:
   - **A call comes in**: Webhook, **POST**, `https://quotehawk.netlify.app/api/voice/incoming?key=YOUR_INBOUND_SECRET`
   - **Call status changes**: **POST**, `https://quotehawk.netlify.app/api/voice/status?key=YOUR_INBOUND_SECRET`
   - Save.

Trial limits to know before the demo: Twilio plays a short "trial account" message at the start of calls, outgoing calls and texts go only to numbers you verified in the console (Verified Caller IDs), and everything stops when the credit runs out (Maya's speech recognition and voice use a little credit per minute). If nothing else, call from your own verified phone and show the CRM.

## Step 3. Make the variables visible to the site

In Netlify, **Site configuration, Environment variables**. For every variable keep **all scopes** ticked (Builds, Functions, Runtime) and all deploy contexts. A variable without the Functions scope is invisible to the site. While you are there, fix `TURSO_DATABASE_URL`, `NOTIFY_EMAIL` and `REPLY_TO`, which currently show no scopes.

Then deploy (variables apply on the next deploy): push the code, or run `netlify deploy --prod --no-build`.

## Step 4. Test

1. Sign in to the CRM, open **Calls**: the phone agent should say Ready and natural conversation On.
2. Add a technician under **Team** whose skill matches your test job (plumbing, for example).
3. Call your Twilio number from your verified mobile. Say "my kitchen sink is leaking", give a name and address, pick an opening, spell your email and confirm it when she reads it back.
4. In the CRM the request is scheduled, the technician is assigned and the call transcript is in its messages. Your confirmation email arrives (email variables: `docs/EMAIL-SETUP.md`).
5. No phone handy: use Maya's popup on the website, **Call us**, **Have Maya call me**, with your verified number.

## If something is wrong

- **Calls ask fixed questions ("May I have your name, please?")**: the model is unreachable or over its free limit. Re-run the curl test, check the three `VOICE_*` variables and their Functions scope, and redeploy.
- **Twilio says "application error"**: the webhook URL or its `?key=` does not match `INBOUND_SECRET`, or the variables are not on the live deploy. Twilio console, Monitor, Logs, Errors shows the exact reply.
- **The call cannot reach your phone / calls are blocked**: on a trial, the number must be verified.
- **Data looks empty after a deploy**: see "If data seems to vanish after a deploy" in the README.

## Paid upgrade later (not needed)

`TTS_API_KEY` (an OpenAI key) makes the website and the phone use exactly the same voice. `TRIAGE_*` adds an AI second opinion on website leads.
