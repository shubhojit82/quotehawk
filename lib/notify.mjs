// Outbound email, SMS and calls. With no provider keys they are "simulated", so local testing is safe.
// Email: Brevo (BREVO_API_KEY: free, sends to anyone from one verified sender address, no domain needed) or Resend (RESEND_API_KEY; without a verified domain it only reaches its owner). Both use MAIL_FROM and REPLY_TO. SMS and calls: Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM). WhatsApp instead of SMS: TWILIO_WHATSAPP_FROM.
const TIMEOUT = 6000;
export const phoneDigits = (p) => String(p || '').replace(/[^\d+]/g, '');

async function post(f, url, init) {
  try {
    const res = await f(url, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT), ...init });
    return res.ok ? { status: 'sent' } : { status: 'failed', error: `Provider answered ${res.status}` };
  } catch {
    return { status: 'failed', error: 'Provider unreachable' };
  }
}

export async function sendEmail(env, { to, subject, text, html }, f = fetch) {
  if (!to) return { status: 'skipped', error: 'No email address' };
  if (env.BREVO_API_KEY) {
    const from = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(env.MAIL_FROM || '') || [, '', String(env.MAIL_FROM || '').trim()];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from[2])) return { status: 'failed', error: 'Set MAIL_FROM to your verified Brevo sender, e.g. QuoteHawk <you@example.com>' };
    return post(f, 'https://api.brevo.com/v3/smtp/email', {
      headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: from[1] || 'QuoteHawk', email: from[2] }, to: [{ email: to }], subject, textContent: text, ...(html && { htmlContent: html }), ...(env.REPLY_TO && { replyTo: { email: env.REPLY_TO } }) })
    });
  }
  if (!env.RESEND_API_KEY) return { status: 'simulated' };
  return post(f, 'https://api.resend.com/emails', {
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM || 'QuoteHawk <onboarding@resend.dev>', to: [to], subject, text, ...(html && { html }), ...(env.REPLY_TO && { reply_to: env.REPLY_TO }) })
  });
}

const twilio = (env) => Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM);
const twilioInit = (env, form) => ({
  headers: { authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(form).toString()
});

// With TWILIO_WHATSAPP_FROM set (the free Twilio WhatsApp sandbox number, or your approved sender), texts go out on WhatsApp instead of SMS.
export async function sendSms(env, { to, text }, f = fetch) {
  const number = phoneDigits(to), wa = env.TWILIO_WHATSAPP_FROM;
  if (!number) return { status: 'skipped', error: 'No phone number' };
  if (!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (wa || env.TWILIO_FROM))) return { status: 'simulated' };
  const form = wa ? { To: `whatsapp:${e164(number, env.DEFAULT_CALLING_CODE)}`, From: `whatsapp:${e164(wa)}`, Body: text } : { To: number, From: env.TWILIO_FROM, Body: text };
  return post(f, `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, twilioInit(env, form));
}

// Rings the agent first; when they answer, the call is bridged to the customer.
export async function startCall(env, { agentPhone, customerPhone }, f = fetch) {
  const agent = phoneDigits(agentPhone), customer = phoneDigits(customerPhone);
  if (!agent || !customer) return { status: 'skipped', error: 'Both the agent and the customer need a phone number' };
  if (!twilio(env)) return { status: 'simulated' };
  const twiml = `<Response><Say>Connecting you to the customer.</Say><Dial>${customer}</Dial></Response>`;
  return post(f, `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`, twilioInit(env, { To: agent, From: env.TWILIO_FROM, Twiml: twiml }));
}
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

const e164 = (p, cc = '1') => { const d = phoneDigits(p); return d.startsWith('+') ? d : d.length === 10 ? `+${cc}${d}` : `+${d}`; };

// Rings the customer and connects them to the phone agent: Twilio fetches the agent's script from `url`.
export async function callCustomer(env, { to, url, statusUrl }, f = fetch) {
  if (!phoneDigits(to)) return { status: 'skipped', error: 'No phone number' };
  if (!twilio(env)) return { status: 'simulated' };
  return post(f, `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`, twilioInit(env, { To: e164(to, env.DEFAULT_CALLING_CODE), From: env.TWILIO_FROM, Url: url, Method: 'POST', StatusCallback: statusUrl, StatusCallbackMethod: 'POST' }));
}

// Calls a person and reads them a message (used to tell a field worker about a new job).
export async function announceCall(env, { to, message }, f = fetch) {
  const number = phoneDigits(to);
  if (!number) return { status: 'skipped', error: 'No phone number' };
  if (!twilio(env)) return { status: 'simulated' };
  const twiml = `<Response><Pause length="1"/><Say>${xml(message)}</Say><Pause length="1"/><Say>${xml(message)}</Say></Response>`;
  return post(f, `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`, twilioInit(env, { To: number, From: env.TWILIO_FROM, Twiml: twiml }));
}

