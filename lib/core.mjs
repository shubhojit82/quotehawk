import { randomBytes, createHmac, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { priceQuote, customQuote, REGIONS } from './pricing.mjs';
import { draftItems } from './ai.mjs';
import { brandedEmail, h } from './email-template.mjs';
import { sendEmail, sendSms, startCall, announceCall, callCustomer } from './notify.mjs';
import { emailKey, hashPassword, checkPassword, DUMMY_HASH, customerView, paidSum, progress } from './accounts.mjs';
import { analytics, workload } from './analytics.mjs';
import { settings, slotList, annotate, workerConflict, workerStatus, workersOf, rankWorkers, suggest, describeSlot, localNow, addHours, toUtc, ics, SLOT_RE } from './schedule.mjs';
import { triage, aiConfig } from './triage.mjs';
import { createBooking, cancelBooking } from './cal.mjs';
import { handleVoice, configured as voiceConfigured } from './voice.mjs';
import { DEMO_TEAM } from './demo-team.mjs';
import { access, handleUsers, noteAction } from './users.mjs';
import { handleBusiness, handleAdminBusiness } from './business.mjs';
import { storageInfo } from './store.mjs';
import { ttsOn, ttsSigOk, synthesize } from './tts.mjs';

export const ROLES = ['worker', 'manager', 'finance'];
const roleName = (r) => (r === 'worker' ? 'field technician' : r); // the stored role id stays 'worker'
const STAGE_EMAIL = {
  confirmed: ['Your request is confirmed', 'Your request is confirmed. We will arrange the visit with you.'],
  scheduled: ['Your visit is scheduled', 'Your visit for this job is now scheduled. We will confirm the time with you.'],
  in_progress: ['Work has started', 'Our team has started work on your job.'],
  completed: ['Your job is complete', 'Your job is complete. Thank you for choosing us.'],
  invoiced: ['Your invoice is ready', 'Your invoice is ready. You can view and print it in your account.'],
  paid: ['Payment received', 'We have received your payment. Thank you! Please consider leaving us a review.']
};

export const STATUSES = {
  lead: ['new', 'contacted', 'qualified', 'lost'],
  delivery: ['new', 'confirmed', 'scheduled', 'in_progress', 'completed', 'invoiced', 'paid'],
  exception: ['review', 'awaiting_customer', 'rejected']
};

// status -> [next action, due in days, suggested message]
const PLAYBOOK = {
  'lead:new': ['Follow up on unsubmitted quote', 1, 'Hi {name}, you priced a job with us ({total}). Any questions before you send it over?'],
  'lead:contacted': ['Check back with customer', 2, 'Hi {name}, just checking whether you would like to go ahead with quote {id}.'],
  'lead:qualified': ['Ask customer to submit or approve', 1, 'Hi {name}, your quote {id} is ready to approve here: {link}'],
  'delivery:new': ['Confirm request with customer', 0, 'Hi {name}, we received your request {id}. When is a good time to visit?'],
  'delivery:confirmed': ['Book a visit date', 1, 'Hi {name}, please confirm a date for job {id}.'],
  'delivery:scheduled': ['Send visit reminder', 1, 'Hi {name}, a reminder about your upcoming visit for job {id}.'],
  'delivery:in_progress': ['Complete the job', 1, 'Hi {name}, we are working on job {id} and will update you shortly.'],
  'delivery:completed': ['Send invoice', 0, 'Hi {name}, job {id} is complete. Your total is {total}.'],
  'delivery:invoiced': ['Chase payment', 7, 'Hi {name}, a friendly reminder that {total} is due for job {id}.'],
  'delivery:paid': ['Ask for a review and referral', 1, 'Thank you {name}! Tell us how we did and share us with a friend: {link}'],
  'exception:review': ['Review this request', 0, 'Hi {name}, we are reviewing request {id} and will call you shortly.'],
  'exception:awaiting_customer': ['Chase missing information', 1, 'Hi {name}, we need a few more details for request {id}.']
};

const HIGH_VALUE_USD = 1000;
const day = 86400000;

export function exceptionReasons(rec, { fillSeconds, honeypot }) {
  const text = `${rec.customer.name} ${rec.customer.email} ${rec.job}`;
  const reasons = [];
  if (honeypot || fillSeconds < 3 || /backlinks?|casino|viagra|crypto|seo rank|https?:\/\//i.test(text)) reasons.push('Possible spam');
  if (/\b(gas leak|smell(s|ing)? (of )?gas|spark(s|ing)?|smoke|burning|fire|flood(ed|ing)?|burst|electric shock)\b/i.test(rec.job)) reasons.push('Urgent safety: call now');
  if (rec.quote.items.some((i) => i.code === 'diagnostic')) reasons.push('Needs a site visit to price');
  const usdTax = rec.quote.items.reduce((s, i) => s + i.total, 0) / REGIONS[rec.quote.region].scale;
  if (usdTax > HIGH_VALUE_USD) reasons.push('High value: check price');
  if (!rec.customer.phone) reasons.push('No phone number');
  return reasons;
}

function setStage(rec, queue, status, note, now) {
  rec.queue = queue;
  rec.status = status;
  const play = PLAYBOOK[`${queue}:${status}`];
  rec.next = play ? { action: play[0], due: new Date(now + play[1] * day).toISOString().slice(0, 10), message: play[2] } : null;
  rec.updatedAt = new Date(now).toISOString();
  rec.timeline.push({ at: rec.updatedAt, type: 'stage', text: note });
  if (queue === 'delivery' && (status === 'invoiced' || status === 'paid')) {
    rec.invoice ||= { number: `INV-${rec.id.slice(3)}`, issuedAt: rec.updatedAt, dueAt: new Date(now + 14 * day).toISOString() };
  }
  if (queue === 'delivery' && status === 'paid') {
    const owed = Math.round((rec.quote.total - paidSum(rec)) * 100) / 100;
    if (owed > 0) (rec.payments ||= []).push({ amount: owed, method: 'recorded', at: rec.updatedAt });
  }
}
const newId = () => `QH-${randomBytes(4).toString('hex').toUpperCase()}`;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const sha = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));

let cachedKey;
function signingKey(env) {
  const src = env.SESSION_SECRET || env.ADMIN_PASSWORD;
  if (cachedKey?.src !== src) cachedKey = { src, key: scryptSync(src, 'quotehawk-session', 32) };
  return cachedKey.key;
}
const sign = (exp, env) => createHmac('sha256', signingKey(env)).update(String(exp)).digest('hex');
function isAdmin(req, env, now) {
  const [exp, mac] = (req.headers.get('authorization') || '').replace(/^Bearer /, '').split('.');
  return Boolean(env.ADMIN_PASSWORD && mac && Number(exp) > now && same(mac, sign(exp, env)));
}
// CRM users sign in with email and password: "staff.<id>.<expiry>.<version>.<signature>". Turning someone off or resetting them bumps the version, which ends their sessions.
const staffSign = (id, exp, tv, env) => createHmac('sha256', signingKey(env)).update(`staff|${id}|${exp}|${tv}`).digest('hex');
const staffToken = (u, now, env) => { const exp = now + 8 * 3600000; return `staff.${u.id}.${exp}.${u.tv || 0}.${staffSign(u.id, exp, u.tv || 0, env)}`; };
// Who is calling the admin API: the owner (superadmin, the ADMIN_PASSWORD login) or a CRM user.
async function actorOf(req, store, env, now) {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (tok.startsWith('staff.')) {
    const [, id, exp, tv, mac] = tok.split('.');
    const u = mac && Number(exp) > now ? await store.get(`user/${id}`) : null;
    if (!u || !u.active || String(u.tv || 0) !== tv || !same(mac, staffSign(id, exp, tv, env))) return null;
    return { id: u.id, name: u.name, email: u.email, level: u.level, mustChange: Boolean(u.mustChange), user: u };
  }
  return isAdmin(req, env, now) ? { id: 'owner', name: 'Owner', level: 'superadmin' } : null;
}

async function limited(store, bucket, max, windowMs, now) {
  const key = `rate/${bucket}/${Math.floor(now / windowMs)}`;
  const hit = (await store.get(key)) || { n: 0 };
  hit.n += 1;
  await store.set(key, hit);
  return hit.n > max;
}

// Alerts to the team (webhook and/or email). A failed alert must never lose a lead.
async function notify(ctx, event, rec) {
  const { env, fetch: f } = ctx;
  const text = `${event}: ${rec.id} ${rec.customer.name} (${rec.quote.total} ${rec.quote.currency}) - ${rec.queue}`;
  if (env.NOTIFY_WEBHOOK_URL) {
    try { await f(env.NOTIFY_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(3000) }); } catch { /* ignore */ }
  }
  for (const to of String(env.NOTIFY_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const c = rec.customer, title = event[0].toUpperCase() + event.slice(1);
    await sendEmail(env, { to, subject: `[QuoteHawk] ${event} ${rec.id}`, text: `${text}\n\nOpen the CRM: ${ctx.origin}/admin/`,
      html: brandedEmail(env, { title, preheader: text, facts: [['Customer', c.name], ['Phone', c.phone], ['Email', c.email], ['Quote', `${rec.quote.total} ${rec.quote.currency}`], ['Queue', rec.queue], ['Reference', rec.id]], cta: { label: 'Open the CRM', url: `${ctx.origin}/admin/` }, reply: false }) }, f);
  }
}

// A message to or from the customer, saved on the request so the whole conversation lives in the CRM.
function logMessage(rec, { dir, channel, subject = '', text, status = 'sent', auto = false, internal = false }, now) {
  const at = new Date(now).toISOString();
  (rec.messages ||= []).push({ id: randomBytes(4).toString('hex'), at, dir, channel, subject, text, status, auto, ...(internal && { internal: true }) }); // internal: staff only, never shown to the customer
  rec.updatedAt = at;
  const note = status === 'simulated' ? ' (simulated: provider keys not set)' : status === 'failed' ? ' (failed to send)' : '';
  rec.timeline.push({ at, type: channel, text: `${dir === 'in' ? 'Received' : 'Sent'} ${channel}${auto ? ' (automatic)' : ''}: ${(subject ? `${subject} - ` : '') + text}`.slice(0, 600) + note });
}
async function toCustomer(ctx, rec, { channel, subject, text, html, auto = false }) {
  const link = `${ctx.origin}/account/#claim=${rec.id}.${rec.token}`;
  const sent = channel === 'sms'
    ? await sendSms(ctx.env, { to: rec.customer.phone, text }, ctx.fetch)
    : await sendEmail(ctx.env, { to: rec.customer.email, subject: `${subject} [${rec.id}]`, text: `${text}\n\nTrack your request: ${link}\n\nReply to this email to reach us. Reference ${rec.id}.`,
      html: brandedEmail(ctx.env, { title: subject, preheader: text.split('\n')[0], text: html ? text.split('\n\n')[0] : text, extra: html, cta: { label: 'Track your request', url: link }, ref: rec.id }) }, ctx.fetch);
  logMessage(rec, { dir: 'out', channel, subject, text, status: sent.status, auto }, ctx.now);
  return sent;
}
async function toMember(ctx, rec, member, text) {
  const results = [];
  if (member.phone) results.push(await sendSms(ctx.env, { to: member.phone, text }, ctx.fetch));
  if (member.email) results.push(await sendEmail(ctx.env, { to: member.email, subject: `Job ${rec.id}`, text, html: brandedEmail(ctx.env, { title: `Job ${rec.id}`, preheader: text, text, ref: rec.id }) }, ctx.fetch));
  const status = results.some((r) => r.status === 'sent') ? 'sent' : results.some((r) => r.status === 'simulated') ? 'simulated' : results.length ? 'failed' : 'skipped';
  rec.timeline.push({ at: new Date(ctx.now).toISOString(), type: 'notify', text: `Notified ${member.name} (${roleName(member.role)}): ${text} [${status}]`.slice(0, 600) });
  return status;
}
const icsUrl = (rec, ctx) => `${ctx.origin}/api/visit/${rec.id}.ics?token=${rec.token}`;
const visitLine = (rec, ctx) => (rec.visit?.status === 'booked' ? ` Visit: ${describeSlot(rec.visit.start)}. Add to calendar: ${icsUrl(rec, ctx)}` : '');
const jobBrief = (rec, ctx) => `${rec.id}: ${rec.job.slice(0, 120)}. Customer ${rec.customer.name} ${rec.customer.phone}${rec.address ? `, ${rec.address}` : ''}${rec.preferred ? `, prefers ${rec.preferred}` : ''}.${visitLine(rec, ctx)} ${ctx.origin}/admin/`;

// Phone calls (both ways) are kept so the CRM can count them. Key: call/<sid>
const saveCall = (store, call) => store.set(`call/${call.sid}`, call);
export async function allCalls(store) {
  const keys = await store.list('call/');
  return (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
}
const logOutCall = (ctx, store, { to, agentId, recId, purpose, status }) =>
  saveCall(store, { sid: `out-${randomBytes(5).toString('hex')}`, dir: 'out', at: new Date(ctx.now).toISOString(), to, agentId, recId, purpose, outcome: status });
const getTeam = async (store) => (await store.get('team')) || [];
// A field person's profile: expertise, work area, time with QuoteHawk, and every review left on their jobs (sample people also carry sample reviews).
const profileOf = (m, records, now) => {
  const mine = records.filter((r) => !r.spam && (r.assignees?.worker === m.id || r.visit?.workerId === m.id));
  const reviews = [...mine.filter((r) => r.review).map((r) => ({ id: r.id, name: r.review.name, rating: r.review.rating, text: r.review.text, job: r.job.slice(0, 60), at: r.updatedAt, published: Boolean(r.review.published) })),
    ...(m.sample || []).map((x) => ({ ...x, sample: true }))].sort((a, b) => b.at.localeCompare(a.at));
  const { sample, ...rest } = m;
  return { ...rest, months: m.since ? Math.max(0, Math.floor((now - Date.parse(m.since)) / (30.44 * day))) : 0,
    jobs: mine.length, done: mine.filter((r) => r.queue === 'delivery' && ['completed', 'invoiced', 'paid'].includes(r.status)).length,
    rating: reviews.length ? Math.round((reviews.reduce((t, r) => t + r.rating, 0) / reviews.length) * 10) / 10 : 0, count: reviews.length,
    dist: [5, 4, 3, 2, 1].map((n) => reviews.filter((r) => r.rating === n).length), reviews };
};
const sessionOk = (env) => Boolean(env.SESSION_SECRET || env.ADMIN_PASSWORD);

// Customer account sessions: "acct.<id>.<expiry>.<signature>"
const acctSign = (id, exp, env) => createHmac('sha256', signingKey(env)).update(`acct|${id}|${exp}`).digest('hex');
const acctToken = (id, now, env) => { const exp = now + 30 * day; return `acct.${id}.${exp}.${acctSign(id, exp, env)}`; };
async function accountFrom(req, store, env, now) {
  const [kind, id, exp, mac] = (req.headers.get('authorization') || '').replace(/^Bearer /, '').split('.');
  if (kind !== 'acct' || !sessionOk(env) || !mac || Number(exp) <= now || !same(mac, acctSign(id, exp, env))) return null;
  return store.get(`acct/${id}`);
}

// A customer account and a request belong together when the email matches and, if the request has a phone number, the phone matches too.
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const sameCustomer = (acct, c) => Boolean(acct && c.email) && c.email.toLowerCase() === acct.email && (!last10(c.phone) || last10(c.phone) === last10(acct.phone));
const linkTo = async (store, rec, acct, iso, how) => {
  rec.accountId = acct.id; rec.updatedAt = iso;
  rec.timeline.push({ at: iso, type: 'account', text: `Linked to the customer account of ${acct.name} (${how})` });
  await store.set(`rec/${rec.id}`, rec);
};
// Earlier quotes made as a guest join the account that has the same email and phone.
async function adoptGuestRequests(store, acct, iso) {
  const mine = (await allRecords(store)).filter((r) => !r.accountId && !r.spam && sameCustomer(acct, r.customer));
  for (const rec of mine) await linkTo(store, rec, acct, iso, 'matching email and phone');
  return mine.length;
}
// Signed out at the time, but an account already exists for this email and phone.
async function guestAccount(store, customer) {
  const acct = customer.email ? await store.get(`acct/${emailKey(customer.email)}`) : null;
  return sameCustomer(acct, customer) ? acct : null;
}

const publicView = (r) => ({ id: r.id, token: r.token, job: r.job, name: r.customer.name, quote: r.quote, source: r.source, submitted: Boolean(r.submittedAt), approved: Boolean(r.approvedAt),
  canReview: r.queue === 'delivery' && ['completed', 'invoiced', 'paid'].includes(r.status), reviewed: Boolean(r.review), reminder: r.reminder || '' });
const googleUrl = (env) => (/^https:\/\//.test(env.GOOGLE_REVIEW_URL || '') ? env.GOOGLE_REVIEW_URL : '');
async function addReferral(store, rec, ref) {
  const source = await load(store, String(ref || ''));
  if (!source) return;
  rec.referredBy = source.id;
  rec.timeline.push({ at: rec.createdAt, type: 'referral', text: `Referred by ${source.customer.name} (${source.id})` });
}
const load = async (store, id) => (/^QH-[A-F0-9]{8}$/.test(id) ? store.get(`rec/${id}`) : null);
export async function allRecords(store) {
  const keys = await store.list('rec/');
  return (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}


const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : undefined);
const person = (body) => ({ name: clip(body.name, 80), phone: clip(body.phone, 30), email: clip(body.email, 120) });
const blankRecord = (customer, job, source, quote, now) => ({
  id: newId(), token: randomBytes(18).toString('hex'), customer, job, source, quote,
  createdAt: new Date(now).toISOString(), startedAt: now, submittedAt: null, approvedAt: null, reasons: [], timeline: [], messages: [], payments: []
});
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const CONFIRMATION = (rec, callback = false) => ({ channel: 'email', subject: 'We received your request', auto: true,
  text: `Hi ${rec.customer.name}, thank you. We received your request ${rec.id} (${rec.job.slice(0, 100)}).${rec.preferred ? ` Preferred time: ${rec.preferred}.` : ''}${rec.address ? ` Address: ${rec.address}.` : ''} ${callback ? 'We will call you back.' : 'Our team will contact you to confirm.'}` });
// Acknowledges a customer's request at once: an email, plus a text when they gave a phone (WhatsApp if TWILIO_WHATSAPP_FROM is set).
async function acknowledge(ctx, rec, callback = false) {
  if (rec.spam) return;
  const c = CONFIRMATION(rec, callback);
  if (rec.customer.email) await toCustomer(ctx, rec, c);
  if (rec.customer.phone) await toCustomer(ctx, rec, { channel: 'sms', auto: true, text: `Hi ${rec.customer.name.split(/\s+/)[0]}, QuoteHawk received your request ${rec.id}. ${callback ? 'We will call you back.' : 'We will contact you to confirm.'} Track it: ${ctx.origin}/account/#claim=${rec.id}.${rec.token}` });
}

// Emails that depend on time, sent by the daily function. Each goes out once (the payment chase weekly, up to three times) and is recorded on the request.
export async function sendDueEmails(store, env, fetchFn, now = Date.now()) {
  const origin = (env.PUBLIC_URL || env.URL || 'https://quotehawk.netlify.app').replace(/\/$/, '');
  const ctx = { env, fetch: fetchFn, now, origin }, today = new Date(now).toISOString().slice(0, 10), tomorrow = new Date(now + day).toISOString().slice(0, 10);
  const age = (iso) => (now - Date.parse(iso)) / day;
  const sent = { visit: 0, payment: 0, maintenance: 0, review: 0, quote: 0 };
  for (const rec of await allRecords(store)) {
    if (rec.spam || !validEmail(rec.customer.email)) continue;
    const m = (rec.autoMail ||= {}), first = rec.customer.name.split(/\s+/)[0], page = `${origin}/quote#${rec.id}.${rec.token}`, owed = Math.round((rec.quote.total - paidSum(rec)) * 100) / 100;
    let mail = null;
    if (rec.visit?.status === 'booked' && !m.visit && [today, tomorrow].includes(rec.visit.start.slice(0, 10))) mail = ['visit', 'Reminder: your visit', `Hi ${first}, a reminder that your visit is ${describeSlot(rec.visit.start)}${rec.address ? ` at ${rec.address}` : ''}. Add it to your calendar: ${icsUrl(rec, ctx)}`];
    else if (rec.queue === 'delivery' && rec.status === 'invoiced' && owed > 0 && (m.payment || 0) < 3 && age(m.paymentAt || rec.invoice?.issuedAt || rec.updatedAt) >= 7) mail = ['payment', 'A reminder about your invoice', `Hi ${first}, a friendly reminder that ${owed} ${rec.quote.currency} is still due for job ${rec.id}. You can view and print your invoice here: ${page}`];
    else if (rec.reminder && rec.reminder <= today && !m.maintenance) mail = ['maintenance', 'Time for your maintenance check', `Hi ${first}, you asked us to remind you about maintenance after job ${rec.id}. Get a new estimate in under a minute: ${origin}/`];
    else if (rec.queue === 'delivery' && rec.status === 'paid' && !rec.review && !m.review && age(rec.updatedAt) >= 1) mail = ['review', 'How did we do?', `Hi ${first}, thank you for choosing us. Would you tell us how job ${rec.id} went? It takes a minute: ${page}`];
    else if (rec.queue === 'lead' && !rec.submittedAt && rec.status !== 'lost' && !m.quote && age(rec.createdAt) >= 1 && age(rec.createdAt) <= 14) mail = ['quote', 'Your quote is waiting', `Hi ${first}, your quote ${rec.id} is saved. Check it, and send it to us when you are ready: ${page}`];
    if (!mail) continue;
    const [kind, subject, text] = mail;
    if (kind === 'payment') { m.payment = (m.payment || 0) + 1; m.paymentAt = new Date(now).toISOString(); } else m[kind] = new Date(now).toISOString();
    await toCustomer(ctx, rec, { channel: 'email', subject, text, auto: true });
    await store.set(`rec/${rec.id}`, rec);
    sent[kind] += 1;
  }
  return sent;
}

// Spam leads are parked in exception/rejected; un-marking restores them to the normal flow.
function settleSpam(rec, spam, note, now) {
  if (spam && !rec.spam) { rec.spam = true; setStage(rec, 'exception', 'rejected', note, now); }
  else if (!spam && rec.spam) { rec.spam = false; setStage(rec, rec.submittedAt ? 'delivery' : 'lead', 'new', note, now); }
}
// Scores a lead (rules, plus an AI model when configured). A manager's spam / not-spam decision is never overruled.
async function applyTriage(ctx, rec, meta = {}) {
  if (rec.triage?.manual) return rec.triage;
  rec.triage = await triage(rec, ctx.env, ctx.fetch, meta, ctx.now);
  settleSpam(rec, rec.triage.spam, `Marked as spam: ${rec.triage.reasons[0] || rec.triage.summary}`, ctx.now);
  return rec.triage;
}
const leadAlert = (ctx, rec, event) => (rec.spam ? null : notify(ctx, event === 'New lead' && rec.triage?.priority === 'hot' ? 'Hot lead' : event, rec));
// Triage anything that arrived before triage existed or while the model was down (called by the daily function).
export async function triageBacklog(store, env, fetchFn, now = Date.now(), max = 25) {
  const ctx = { env, fetch: fetchFn, now, origin: '' };
  const todo = (await allRecords(store)).filter((r) => !r.triage && r.queue !== 'delivery').slice(0, max);
  for (const rec of todo) { await applyTriage(ctx, rec); await store.set(`rec/${rec.id}`, rec); }
  return todo.length;
}

// A field person is never booked twice: a clash returns the other free people (best skills first) and the next openings.
async function bookVisit(ctx, store, rec, start, { by, name }) {
  const cfg = settings(ctx.env);
  if (!SLOT_RE.test(start || '')) return { error: 'Choose a valid visit time.' };
  const slot = slotList(cfg, ctx.now, 31).find((s) => s.start === start);
  if (!slot) return { error: 'That time is outside business hours, in the past, or too soon.' };
  const [records, team] = await Promise.all([allRecords(store), getTeam(store)]);
  const visit = { start: slot.start, end: slot.end };
  const opts = { exceptId: rec.id, job: rec.job };
  let worker = team.find((m) => m.id === rec.assignees?.worker && m.role === 'worker');
  if (worker) {
    const clash = workerConflict(visit, worker.id, records, rec.id);
    if (clash) return { error: `${worker.name} is already booked then (${clash.id}, ${describeSlot(clash.visit.start)}).`, suggestions: suggest(visit, worker, team, records, cfg, ctx.now, opts) };
  } else if (workersOf(team).length) {
    const best = rankWorkers(visit, team, records, rec.id, { job: rec.job })[0];
    if (!best) return { error: 'Every field person is already booked then.', suggestions: suggest(visit, null, team, records, cfg, ctx.now, opts) };
    worker = team.find((m) => m.id === best.id);
    (rec.assignees ||= {}).worker = worker.id;
    (rec.assignedAt ||= {}).worker = new Date(ctx.now).toISOString();
    (rec.assignedBy ||= {}).worker = name || (by === 'voice' ? 'Maya (automatic)' : 'Automatic');
    rec.timeline.push({ at: new Date(ctx.now).toISOString(), type: 'assign', text: `Assigned field technician: ${worker.name} (free at that time${best.fit ? ', skills match' : ''})` });
  } else if (annotate([slot], records, team, cfg, rec.id)[0].free < 1) {
    return { error: 'That time is already taken.', suggestions: suggest(visit, null, team, records, cfg, ctx.now, opts) };
  }
  const moved = rec.visit?.status === 'booked' && rec.visit.start !== visit.start;
  rec.visit = { ...visit, status: 'booked', by, ...(worker && { workerId: worker.id }) };
  rec.timeline.push({ at: new Date(ctx.now).toISOString(), type: 'visit', text: `Visit ${moved ? 'moved to' : 'booked for'} ${describeSlot(visit.start)}${worker ? ` with ${worker.name}` : ''} (by ${by})` });
  if (rec.queue === 'delivery' && STATUSES.delivery.indexOf(rec.status) < STATUSES.delivery.indexOf('scheduled')) setStage(rec, 'delivery', 'scheduled', 'Visit booked', ctx.now);
  rec.updatedAt = new Date(ctx.now).toISOString();
  if (worker) await toMember(ctx, rec, worker, `${moved ? 'Visit time changed' : 'New visit for you'}: ${jobBrief(rec, ctx)}`);
  return { worker };
}
// Tells the customer who is coming, with a photo, so they can check the person at the door (their safety).
const photoUrl = (t, ctx) => `${ctx.origin}/api/team/photo/${t.id}?v=${t.photoAt || 0}`;
const sinceText = (t) => (t.since ? new Date(`${t.since}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : '');
function techCard(ctx, t) {
  const phone = ctx.env.PUBLIC_PHONE ? ` on ${ctx.env.PUBLIC_PHONE}` : '', since = sinceText(t);
  const safety = `For your safety, check that the person who arrives matches this name${t.photo ? ' and photo' : ''}. If not, do not let them in and contact us${phone}.`;
  return {
    text: `Your technician: ${t.name}${t.skills ? `, ${t.skills}` : ''}${since ? `. With QuoteHawk since ${since}` : ''}.${t.photo ? ` Photo: ${photoUrl(t, ctx)}` : ''}\n${safety}`,
    html: `<table role="presentation" style="border:1px solid #1f3a5c;border-radius:12px;padding:12px;margin:12px 0;color:#eaf2ff"><tr>${t.photo ? `<td style="padding-right:14px"><img src="${h(photoUrl(t, ctx))}" width="96" height="96" alt="Photo of ${h(t.name)}" style="width:96px;height:96px;border-radius:50%;object-fit:cover"></td>` : ''}<td><b style="font-size:17px;color:#3ee7ff">${h(t.name)}</b><br>Field Technician${t.skills ? ` · ${h(t.skills)}` : ''}${t.area ? `<br>${h(t.area)}` : ''}${since ? `<br>With QuoteHawk since ${h(since)}` : ''}</td></tr></table><p style="margin:0;font-size:14px;line-height:1.6;color:#ffc857"><b>${h(safety)}</b></p>`
  };
}
async function confirmVisit(ctx, rec, { sms = false, tech } = {}) {
  const text = `Hi ${rec.customer.name.split(/\s+/)[0]}, your visit is booked for ${describeSlot(rec.visit.start)}${rec.address ? ` at ${rec.address}` : ''}. Add it to your calendar: ${icsUrl(rec, ctx)}`;
  const card = tech && techCard(ctx, tech);
  if (rec.customer.email) await toCustomer(ctx, rec, { channel: 'email', subject: 'Your visit is booked', text: card ? `${text}\n\n${card.text}` : text, html: card?.html, auto: true });
  if (rec.customer.phone && (sms || !rec.customer.email)) await toCustomer(ctx, rec, { channel: 'sms', text: tech ? `${text} Your technician: ${tech.name}.` : text, auto: true });
}
// Keeps the field person's Cal.com calendar in step with the visit: removes a booking that no longer matches, adds the current one.
async function syncCal(ctx, store, rec) {
  const cfg = settings(ctx.env), now = new Date(ctx.now).toISOString();
  const log = (text) => { rec.updatedAt = now; rec.timeline.push({ at: now, type: 'calendar', text }); };
  const team = await getTeam(store);
  const want = rec.visit?.status === 'booked' ? team.find((m) => m.id === rec.visit.workerId && m.calUser) : null;
  const have = rec.cal;
  if (have && !(want && have.workerId === want.id && have.start === rec.visit.start && have.status !== 'failed')) {
    const old = team.find((m) => m.id === have.workerId);
    if (have.uid) { const res = await cancelBooking(ctx.env, have.uid, ctx.fetch); log(`Cal.com: removed the visit from ${old?.name || 'the previous person'}'s calendar [${res.status}]${res.error ? ` ${res.error}` : ''}`); }
    delete rec.cal;
  }
  if (want && !rec.cal) {
    const res = await createBooking(ctx.env, { member: want, rec, startUtc: toUtc(rec.visit.start, cfg.tz), tz: cfg.tz }, ctx.fetch);
    rec.cal = { workerId: want.id, start: rec.visit.start, status: res.status, ...(res.uid && { uid: res.uid }) };
    log(`Cal.com: added the visit to ${want.name}'s calendar [${res.status}]${res.error ? ` ${res.error}` : ''}`);
  }
}
async function callWorker(ctx, store, rec, member, by = 'system') {
  const res = await announceCall(ctx.env, { to: member.phone, message: `New job for you. ${rec.job.slice(0, 120)}. ${rec.visit?.status === 'booked' ? `Visit ${describeSlot(rec.visit.start)}. ` : ''}Customer ${rec.customer.name}. Details were sent by text message.` }, ctx.fetch);
  rec.updatedAt = new Date(ctx.now).toISOString();
  rec.timeline.push({ at: rec.updatedAt, type: 'call', text: `Call to ${member.name} about this job [${res.status}]${res.error ? ` ${res.error}` : ''}` });
  await logOutCall(ctx, store, { to: member.phone, agentId: by, recId: rec.id, purpose: 'worker-alert', status: res.status });
  return res;
}

export async function handle(req, { store, env, ip = 'local', now = Date.now(), fetch: fetchFn = fetch }) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\//, '');
  const method = req.method;
  const ctx = { env, fetch: fetchFn, now, origin: url.origin };
  let body = {};
  if (method === 'POST') {
    const raw = await req.text();
    if (raw.length > (path === 'inbound/email' ? 200000 : /^admin\/team\/[^/]+\/photo$/.test(path) ? 120000 : 20000)) return fail(413, 'Request too large');
    if (path.startsWith('voice/')) body = Object.fromEntries(new URLSearchParams(raw));
    else try { body = JSON.parse(raw || '{}') || {}; } catch { return fail(400, 'Invalid JSON'); }
  }
  const who = sha(ip).toString('hex').slice(0, 16);
  const iso = new Date(now).toISOString();

  // 1. Customer prices a job: captured as a LEAD
  if (path === 'quotes' && method === 'POST') {
    const customer = person(body);
    const job = clip(body.job, 800);
    if (!customer.name || !validEmail(customer.email)) return fail(400, 'Add your name and a valid email so we can confirm your request.');
    if (job.length < 5) return fail(400, 'Describe the job in a few words.');
    if (await limited(store, `quote-${who}`, 15, 3600000, now)) return fail(429, 'Too many quotes. Try again later.');
    const draft = await draftItems(job, env, fetchFn);
    const rec = blankRecord(customer, job, draft.source, priceQuote(draft.items, body.region), now);
    const acct = (await accountFrom(req, store, env, now)) || (await guestAccount(store, customer));
    if (acct) rec.accountId = acct.id;
    setStage(rec, 'lead', 'new', 'Quote created by customer (not submitted)', now);
    await addReferral(store, rec, body.ref);
    await applyTriage(ctx, rec);
    await store.set(`rec/${rec.id}`, rec);
    await leadAlert(ctx, rec, 'New lead');
    return json(publicView(rec), 201);
  }

  // 1b. Quotes and requests from the main website
  if (path === 'intake' && method === 'POST') {
    const customer = person(body);
    const job = clip(body.job, 800) || 'Website quote';
    if (!customer.name || !validEmail(customer.email)) return fail(400, 'Add your name and a valid email so we can confirm your request.');
    if (await limited(store, `quote-${who}`, 15, 3600000, now)) return fail(429, 'Too many quotes. Try again later.');
    const quote = customQuote(body.items, body.region, body.taxRate);
    if (!quote.items.length) return fail(400, 'Add at least one service.');
    const rec = blankRecord(customer, job, 'website', quote, now);
    const acct = (await accountFrom(req, store, env, now)) || (await guestAccount(store, customer));
    if (acct) rec.accountId = acct.id;
    if (body.submit) {
      rec.submittedAt = rec.createdAt;
      rec.reasons = exceptionReasons(rec, { fillSeconds: Number(body.fillSeconds ?? 60), honeypot: clip(body.website, 100) });
      if (rec.reasons.length) setStage(rec, 'exception', 'review', `Website request held for review: ${rec.reasons.join('; ')}`, now);
      else setStage(rec, 'delivery', 'new', 'Website request sent to delivery (verify prices)', now);
    } else if (body.callback) {
      setStage(rec, 'lead', 'new', 'Customer asked for a callback', now);
      rec.next = { action: 'Call the customer back', due: rec.updatedAt.slice(0, 10), message: 'Hi {name}, you asked us to call. When suits you?' };
    } else setStage(rec, 'lead', 'new', 'Draft quote saved on website (not submitted)', now);
    await addReferral(store, rec, body.ref);
    await applyTriage(ctx, rec, { fillSeconds: Number(body.fillSeconds ?? 60), honeypot: clip(body.website, 100) });
    if (body.submit || body.callback) await acknowledge(ctx, rec, !body.submit);
    await store.set(`rec/${rec.id}`, rec);
    await leadAlert(ctx, rec, body.submit ? 'Quote submitted' : 'New lead');
    return json(publicView(rec), 201);
  }

  // 2. Customer actions, protected by the quote's secret token
  const pub = /^quotes\/([^/]+)(?:\/(submit|approve|review|remind))?$/.exec(path);
  if (pub) {
    const rec = await load(store, pub[1]);
    const token = method === 'GET' ? req.headers.get('x-quote-token') : body.token;
    if (!rec || !token || !same(token, rec.token)) return fail(404, 'Quote not found');
    if (method === 'GET' && !pub[2]) return json({ ...publicView(rec), googleUrl: googleUrl(env) });
    if (method === 'POST' && pub[2] === 'remind') {
      if (!publicView(rec).canReview) return fail(409, 'Reminders start once the job is complete.');
      if (!rec.reminder) {
        const due = new Date(now + 180 * day).toISOString().slice(0, 10);
        rec.reminder = due;
        rec.next = { action: 'Offer a maintenance visit', due, message: 'Hi {name}, it has been about 6 months since job {id}. Would you like a check-up?' };
        rec.updatedAt = iso;
        rec.timeline.push({ at: rec.updatedAt, type: 'reminder', text: `Customer asked for a maintenance reminder on ${due}` });
        await store.set(`rec/${rec.id}`, rec);
      }
      return json({ ...publicView(rec), googleUrl: googleUrl(env) });
    }
    if (method === 'POST' && pub[2] === 'review') {
      if (!publicView(rec).canReview) return fail(409, 'You can review once the job is complete.');
      if (rec.review) return fail(409, 'Thank you, we already have your review.');
      const rating = Math.round(Number(body.rating)), text = clip(body.text, 500);
      if (!(rating >= 1 && rating <= 5) || text.length < 5) return fail(400, 'Choose a rating and write a few words.');
      const [first, ...rest] = rec.customer.name.split(/\s+/);
      rec.review = { rating, text, consent: body.consent === true, published: false, name: rest.length ? `${first} ${rest.at(-1)[0]}.` : first };
      rec.updatedAt = iso;
      rec.timeline.push({ at: rec.updatedAt, type: 'review', text: `${rating}/5: ${text}` });
      await store.set(`rec/${rec.id}`, rec);
      await notify(ctx, 'New review', rec);
      return json({ ...publicView(rec), googleUrl: googleUrl(env) });
    }
    if (method === 'POST' && pub[2] === 'submit') {
      if (rec.submittedAt) return json(publicView(rec));
      if (Array.isArray(body.items)) {
        // customers may change quantities or remove lines, never add or reprice
        const allowed = new Set(rec.quote.items.map((i) => i.code));
        const quote = priceQuote(body.items.filter((i) => allowed.has(i?.code)), rec.quote.region);
        if (!quote.items.length) return fail(400, 'Keep at least one service.');
        rec.quote = quote;
      }
      const slot = SLOT_RE.test(body.slot || '') ? body.slot : ''; // a day and time picked from the calendar
      rec.preferred = slot ? describeSlot(slot) : clip(body.preferred, 100);
      if (slot) rec.preferredSlot = slot;
      rec.address = clip(body.address, 200);
      rec.submittedAt = iso;
      rec.reasons = exceptionReasons(rec, { fillSeconds: (now - rec.startedAt) / 1000, honeypot: clip(body.website, 100) });
      if (rec.reasons.length) setStage(rec, 'exception', 'review', `Submitted, held for review: ${rec.reasons.join('; ')}`, now);
      else setStage(rec, 'delivery', 'new', 'Submitted, sent to delivery', now);
      await applyTriage(ctx, rec, { fillSeconds: (now - rec.startedAt) / 1000, honeypot: clip(body.website, 100) });
      await acknowledge(ctx, rec);
      await store.set(`rec/${rec.id}`, rec);
      await leadAlert(ctx, rec, 'Quote submitted');
      return json(publicView(rec));
    }
    if (method === 'POST' && pub[2] === 'approve') {
      const signer = clip(body.signer, 80);
      if (!signer) return fail(400, 'Type your name to approve.');
      if (rec.queue !== 'delivery') return fail(409, 'This quote is not ready for approval yet.');
      if (!rec.approvedAt) {
        rec.approvedAt = rec.updatedAt = iso;
        rec.timeline.push({ at: rec.approvedAt, type: 'approval', text: `Approved online by ${signer} for ${rec.quote.total} ${rec.quote.currency}` });
        await store.set(`rec/${rec.id}`, rec);
        await notify(ctx, 'Quote approved', rec);
      }
      return json(publicView(rec));
    }
    return fail(405, 'Method not allowed');
  }

  if (path === 'reviews' && method === 'GET') {
    const list = (await allRecords(store)).filter((r) => r.review?.published && r.review.consent).slice(0, 12);
    return json(list.map((r) => ({ name: r.review.name, rating: r.review.rating, text: r.review.text })));
  }

  // Public: the pricing plans, and a business signing up for one (see lib/business.mjs)
  if (path === 'plans' || path === 'business/signup') { const res = await handleBusiness(path, method, body, ctx, store, { limited, who }); if (res) return res; }
  // Public: free visit times for the next two weeks (no personal data), for the day and time picker
  if (path === 'slots' && method === 'GET') {
    const cfg = settings(env);
    const free = annotate(slotList(cfg, now, 14), await allRecords(store), await getTeam(store), cfg).filter((s) => s.free > 0);
    return json({ slots: free.map(({ start, end }) => ({ start, end })) });
  }
  // Public: address suggestions while typing (OpenStreetMap data through Photon, free, no key). Any address can still be typed.
  if (path === 'places' && method === 'GET') {
    const q = clip(url.searchParams.get('q'), 100);
    if (q.length < 3 || (await limited(store, `places-${who}`, 120, 600000, now))) return json({ results: [] });
    try {
      const res = await fetchFn(`https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error('not ok');
      const results = [...new Set(((await res.json()).features || []).map(({ properties: p = {} }) => [p.name && p.name !== p.street ? p.name : '', [p.housenumber, p.street].filter(Boolean).join(' '), p.city || p.county, p.state, p.postcode, p.country].filter(Boolean).join(', ')).filter(Boolean))];
      return json({ results: results.slice(0, 5) });
    } catch { return json({ results: [] }); }
  }

  // Public: the number customers can dial (PUBLIC_PHONE), and "have Maya call me" (the phone agent rings the customer and books a visit)
  if (path === 'contact' && method === 'GET') return json({ phone: clip(env.PUBLIC_PHONE, 30), tts: ttsOn(env) });
  // Maya's voice as audio: the same voice on the phone (signed links) and on the website (limited per visitor)
  if (path === 'tts' && method === 'GET') {
    const text = clip(url.searchParams.get('text'), 600);
    if (!ttsOn(env) || !text) return fail(404, 'Not found');
    if (!ttsSigOk(text, url.searchParams.get('sig') || '', env) && (text.length > 400 || await limited(store, `tts-${who}`, 120, 3600000, now))) return fail(429, 'Too many voice requests. Try again later.');
    try {
      return new Response(await synthesize(text, env, fetchFn), { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=86400' } });
    } catch { return fail(502, 'The voice is not available right now.'); }
  }
  if (path === 'call-me' && method === 'POST') {
    const phone = clip(body.phone, 30), digits = phone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return fail(400, 'Enter a phone number we can call, with the area code.');
    if (body.website) return json({ status: 'queued' }); // hidden field: only bots fill it
    if (await limited(store, `callme-${who}`, 3, 3600000, now) || await limited(store, `callme-${sha(digits).toString('hex').slice(0, 16)}`, 1, 3600000, now)) return fail(429, 'We already have your request. Please wait a little before asking again.');
    const key = env.INBOUND_SECRET ? `?key=${encodeURIComponent(env.INBOUND_SECRET)}` : '';
    const res = await callCustomer(env, { to: phone, url: `${url.origin}/api/voice/incoming${key}`, statusUrl: `${url.origin}/api/voice/status${key}` }, fetchFn);
    if (res.status === 'sent') return json({ status: 'calling' });
    // not connected yet (or the call failed): keep the request so the team rings back
    const rec = blankRecord({ name: clip(body.name, 80) || 'Unknown caller', phone, email: '' }, 'Asked Maya to call them', 'phone', priceQuote([], env.DEFAULT_REGION), now);
    setStage(rec, 'lead', 'new', `Asked for a call${res.status === 'failed' ? ` (the automatic call failed: ${res.error})` : ' (the phone agent is not connected yet)'}`, now);
    rec.next = { action: 'Call the customer back', due: iso.slice(0, 10), message: 'Hi {name}, you asked us to call. When suits you for a visit?' };
    await applyTriage(ctx, rec, { fast: true });
    await store.set(`rec/${rec.id}`, rec);
    await leadAlert(ctx, rec, 'Call requested');
    return json({ status: 'queued' });
  }

  // The visit as a calendar file (the link in the confirmation message). Protected by the request's secret token.
  const ph = /^team\/photo\/(T-[0-9a-f]{6})$/.exec(path); // shown to customers in their booking email
  if (ph && method === 'GET') {
    const pic = await store.get(`photo/${ph[1]}`);
    if (!pic) return fail(404, 'Not found');
    return new Response(Buffer.from(pic.data, 'base64'), { headers: { 'content-type': pic.type, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' } });
  }
  const cal = /^visit\/([^/]+)\.ics$/.exec(path);
  if (cal && method === 'GET') {
    const rec = await load(store, cal[1]);
    if (!rec || rec.visit?.status !== 'booked' || !same(url.searchParams.get('token') || '', rec.token)) return fail(404, 'Not found');
    return new Response(ics(rec, settings(env), now), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="visit-${rec.id}.ics"`, 'cache-control': 'no-store' } });
  }

  // Phone agent: Twilio calls these with form-encoded bodies. See lib/voice.mjs
  if (path.startsWith('voice/') && method === 'POST') {
    const cfg = settings(env);
    const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
    const deps = {
      now,
      fetch: fetchFn,
      getCall: (sid) => store.get(`call/${sid}`),
      saveCall: (call) => saveCall(store, call),
      findEmail: async (phone) => (digits(phone).length >= 7 && (await allRecords(store)).find((r) => r.customer.email && digits(r.customer.phone) === digits(phone))?.customer.email) || '',
      slots: async () => annotate(slotList(cfg, now, 14), await allRecords(store), await getTeam(store), cfg).filter((s) => s.free > 0),
      book: async ({ name, phone, email, job, address, start, transcript }) => {
        const draft = await draftItems(job, {}, fetchFn); // keyword pricing: instant, so Twilio never times out
        const rec = blankRecord({ name, phone, email }, job, 'phone', priceQuote(draft.items, env.DEFAULT_REGION), now);
        rec.address = address;
        rec.submittedAt = rec.createdAt;
        setStage(rec, 'delivery', 'new', 'Booked by the phone agent', now);
        const res = await bookVisit(ctx, store, rec, start, { by: 'voice' });
        if (res.error) return { error: res.error };
        await applyTriage(ctx, rec, { fast: true });
        logMessage(rec, { dir: 'in', channel: 'call', text: `Phone call with the agent:\n${transcript}` }, now);
        await confirmVisit(ctx, rec, { sms: true, tech: res.worker });
        await syncCal(ctx, store, rec);
        if (res.worker && env.CALL_ASSIGNEE === '1') await callWorker(ctx, store, rec, res.worker);
        await store.set(`rec/${rec.id}`, rec);
        await notify(ctx, 'Visit booked by phone', rec);
        return { rec, worker: res.worker?.name || '' };
      },
      callback: async (call, why) => {
        const d = call.data;
        const rec = blankRecord({ name: d.name || 'Unknown caller', phone: call.from, email: (d.email && d.email !== 'none' ? d.email : call.known) || '' }, d.job || 'Phone enquiry', 'phone', priceQuote([], env.DEFAULT_REGION), now);
        rec.address = d.address || '';
        setStage(rec, 'lead', 'new', `Phone call: ${why}`, now);
        rec.next = { action: 'Call the customer back', due: iso.slice(0, 10), message: 'Hi {name}, sorry we could not finish your booking by phone. When suits you for a visit?' };
        logMessage(rec, { dir: 'in', channel: 'call', text: `Phone call with the agent:\n${call.transcript.join('\n')}` }, now);
        await applyTriage(ctx, rec, { fast: true });
        await acknowledge(ctx, rec, true);
        await store.set(`rec/${rec.id}`, rec);
        await notify(ctx, 'Phone callback needed', rec);
        return rec;
      }
    };
    return handleVoice(path, { req, url, params: body, env, deps });
  }

  // 2b. Customer accounts: each customer sees only their own requests
  if (path.startsWith('account/')) {
    if (!sessionOk(env)) return fail(503, 'Accounts are not set up yet.');
    if (path === 'account/register' && method === 'POST') {
      if (await limited(store, `register-${who}`, 10, 3600000, now)) return fail(429, 'Too many attempts. Try again later.');
      const name = clip(body.name, 80), email = clip(body.email, 120).toLowerCase(), phone = clip(body.phone, 30), password = String(body.password || '');
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter your name and a valid email.');
      if (password.length < 8 || password.length > 100) return fail(400, 'Choose a password of at least 8 characters.');
      const id = emailKey(email);
      if (await store.get(`acct/${id}`)) return fail(409, 'An account with this email already exists. Please sign in.');
      const acct = { id, name, email, phone, pass: hashPassword(password), createdAt: iso };
      await store.set(`acct/${id}`, acct);
      const hello = `Hi ${name.split(/\s+/)[0]}, your QuoteHawk account is ready. Sign in any time to see your requests, track each job, view invoices and leave a review.`;
      await sendEmail(env, { to: email, subject: 'Welcome to QuoteHawk', text: `${hello}\n\n${url.origin}/account/`, html: brandedEmail(env, { title: `Welcome, ${name.split(/\s+/)[0]}`, preheader: hello, text: hello, cta: { label: 'Open your account', url: `${url.origin}/account/` } }) }, fetchFn);
      return json({ token: acctToken(id, now, env), name, email, phone, linked: await adoptGuestRequests(store, acct, iso) }, 201);
    }
    if (path === 'account/login' && method === 'POST') {
      if (await limited(store, `customer-login-${who}`, 10, 900000, now)) return fail(429, 'Too many attempts. Wait 15 minutes.');
      const acct = await store.get(`acct/${emailKey(clip(body.email, 120))}`);
      const ok = checkPassword(body.password || '', acct?.pass || DUMMY_HASH) && acct;
      if (!ok) return fail(401, 'Wrong email or password');
      return json({ token: acctToken(acct.id, now, env), name: acct.name, email: acct.email, phone: acct.phone, linked: await adoptGuestRequests(store, acct, iso) });
    }
    const acct = await accountFrom(req, store, env, now);
    if (!acct) return fail(401, 'Please sign in');
    if (path === 'account/me' && method === 'GET') return json({ name: acct.name, email: acct.email, phone: acct.phone });
    if (path === 'account/requests' && method === 'GET') {
      const mine = (await allRecords(store)).filter((r) => r.accountId === acct.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return json(mine.map(customerView));
    }
    // Find requests by number, email and phone. Every contact detail given must match the request and at least one is needed;
    // without a number both email and phone are needed. This only previews the matches: `add: true` links them to this account.
    if (path === 'account/lookup' && method === 'POST') {
      if (await limited(store, `lookup-${who}`, 20, 3600000, now)) return fail(429, 'Too many attempts. Try again later.');
      const m = /QH[\s-]?([A-F0-9]{8})/i.exec(String(body.id || '')), email = clip(body.email, 120).toLowerCase(), phone = last10(clip(body.phone, 30));
      if (m ? !email && !phone : !email || !phone) return fail(400, m ? 'Add the email or phone number you gave us on that quote.' : 'Enter the quote number, or both the email and the phone number you gave us.');
      const fits = (r) => !r.spam && (!email || r.customer.email?.toLowerCase() === email) && (!phone || last10(r.customer.phone) === phone);
      const one = m ? await load(store, `QH-${m[1].toUpperCase()}`) : null;
      if (one && fits(one) && one.accountId && one.accountId !== acct.id) return fail(409, 'That request is already linked to another account.');
      const found = (m ? [one].filter((r) => r && fits(r)) : (await allRecords(store)).filter(fits)).filter((r) => !r.accountId || r.accountId === acct.id);
      if (!found.length) return fail(404, 'We could not match that with a request. Check the quote number, and the email and phone you gave us.');
      if (!body.add) return json({ matches: found.map((r) => ({ id: r.id, job: r.job, createdAt: r.createdAt, label: progress(r).label, total: r.quote.total, locale: r.quote.locale, currency: r.quote.currency, mine: r.accountId === acct.id })) });
      const fresh = found.filter((r) => !r.accountId);
      for (const r of fresh) await linkTo(store, r, acct, iso, 'found by quote number, email and phone');
      if (!acct.phone && body.phone) await store.set(`acct/${acct.id}`, { ...acct, phone: clip(body.phone, 30) });
      return json({ added: fresh.length });
    }
    if (path === 'account/claim' && method === 'POST') {
      const rec = await load(store, String(body.id || ''));
      if (!rec || !body.token || !same(body.token, rec.token)) return fail(404, 'We could not find that quote. Check the link.');
      if (rec.accountId && rec.accountId !== acct.id) return fail(409, 'This quote already belongs to another account.');
      if (!rec.accountId) {
        rec.accountId = acct.id;
        rec.updatedAt = iso;
        rec.timeline.push({ at: iso, type: 'account', text: `Linked to the customer account of ${acct.name}` });
        await store.set(`rec/${rec.id}`, rec);
      }
      return json(customerView(rec));
    }
    const msg = /^account\/requests\/([^/]+)\/message$/.exec(path);
    if (msg && method === 'POST') {
      const rec = await load(store, msg[1]);
      if (!rec || rec.accountId !== acct.id) return fail(404, 'Request not found');
      const text = clip(body.text, 1000);
      if (!text) return fail(400, 'Write your message.');
      logMessage(rec, { dir: 'in', channel: 'portal', text }, now);
      rec.unread = true;
      await store.set(`rec/${rec.id}`, rec);
      await notify(ctx, 'Customer message', rec);
      return json(customerView(rec));
    }
    return fail(404, 'Not found');
  }

  // 2c. Customer replies by email arrive here (point your email provider's inbound webhook at /api/inbound/email?key=INBOUND_SECRET)
  if (path === 'inbound/email' && method === 'POST') {
    if (!env.INBOUND_SECRET || !same(url.searchParams.get('key') || '', env.INBOUND_SECRET)) return fail(401, 'Unauthorized');
    let mail = body;
    if (body.type === 'email.received' && body.data?.email_id) { // Resend only sends details of the email: fetch its text
      try {
        const res = await fetchFn(`https://api.resend.com/emails/receiving/${encodeURIComponent(body.data.email_id)}`, { headers: { authorization: `Bearer ${env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(6000) });
        if (!res.ok) throw new Error('not ok');
        mail = await res.json();
        mail.text ||= String(mail.html || '').replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      } catch { return fail(502, 'Could not read the received email.'); }
    }
    const from = String(mail.from ?? mail.From ?? '');
    const addr = (/<([^>]+)>/.exec(from)?.[1] || from).trim().toLowerCase();
    const subject = clip(mail.subject ?? mail.Subject, 200), text = clip(mail.text ?? mail.TextBody, 2000);
    if (!/^[^\s@]+@[^\s@]+$/.test(addr) || !text) return fail(400, 'Missing sender or text');
    const ref = /QH-[A-F0-9]{8}/i.exec(subject)?.[0].toUpperCase();
    let rec = ref ? await load(store, ref) : null;
    rec ||= (await allRecords(store)).find((r) => r.customer.email.toLowerCase() === addr) || null;
    if (!rec) {
      const name = clip(/^"?([^"<]+?)"?\s*</.exec(from)?.[1] || addr, 80);
      rec = blankRecord({ name, phone: '', email: addr }, subject || 'Email enquiry', 'email', priceQuote([], 'US'), now);
      setStage(rec, 'lead', 'new', 'Email received from a new contact', now);
      await applyTriage(ctx, rec);
    }
    const tech = (await getTeam(store)).find((m) => m.email && m.email.toLowerCase() === addr); // a technician replying about a job: staff only
    logMessage(rec, { dir: 'in', channel: 'email', subject, text: tech ? `(from ${tech.name}, ${roleName(tech.role)}) ${text}` : addr === rec.customer.email.toLowerCase() ? text : `(from ${addr}) ${text}`, internal: Boolean(tech) }, now);
    rec.unread = !rec.spam;
    await store.set(`rec/${rec.id}`, rec);
    await leadAlert(ctx, rec, 'Customer replied');
    return json({ ok: true, id: rec.id }, 202);
  }

  // 3. Admin
  if (path === 'admin/login' && method === 'POST') {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return fail(503, 'Set ADMIN_PASSWORD (12+ characters) in Netlify, then redeploy.');
    if (await limited(store, `login-${who}`, 8, 900000, now)) return fail(429, 'Too many attempts. Wait 15 minutes.');
    if (body.email) { // a CRM user
      const u = await store.get(`user/${emailKey(clip(body.email, 120))}`);
      if (!(checkPassword(body.password || '', u?.pass || DUMMY_HASH) && u?.active)) return fail(401, 'Wrong email or password');
      u.lastLogin = iso; u.logins = (u.logins || 0) + 1;
      await store.set(`user/${u.id}`, u);
      return json({ token: staffToken(u, now, env), name: u.name, level: u.level, mustChange: Boolean(u.mustChange) });
    }
    if (!same(body.password || '', env.ADMIN_PASSWORD)) return fail(401, 'Wrong password');
    const exp = now + 8 * 3600000;
    return json({ token: `${exp}.${sign(exp, env)}`, name: 'Owner', level: 'superadmin' });
  }
  if (!path.startsWith('admin/')) return fail(404, 'Not found');
  const actor = await actorOf(req, store, env, now);
  if (!actor) return fail(401, 'Please sign in');
  // Access levels: what this person's level lets them change
  const acc = access(actor);
  if (actor.mustChange && path !== 'admin/me' && path !== 'admin/password') return json({ error: 'Choose your own password first.', mustChange: true }, 403);
  if (method !== 'GET' && !acc.write && path !== 'admin/password') return fail(403, 'Your access is view only.');
  if (/^admin\/team(\/|$)/.test(path) && method !== 'GET' && !acc.team) return fail(403, 'Your access level cannot change the team.');
  if (path.startsWith('admin/users') && !acc.users) return fail(403, 'Only admins can manage users.');
  if (path.startsWith('admin/business') && !acc.business) return fail(403, 'Only the owner can see business sign-ups.');
  if (path === 'admin/storage' && method === 'GET') {
    if (!acc.business) return fail(403, 'Only the owner can see this.');
    const count = async (p) => (await store.list(p)).length;
    return json({ ...storageInfo(env), requests: await count('rec/'), customers: await count('acct/'), staff: await count('user/'), businesses: await count('biz/') });
  }
  if (actor.user && method !== 'GET' && path !== 'admin/password') await noteAction(store, actor.user, `${method === 'DELETE' ? 'Removed' : 'Changed'} ${path.slice(6)}`, iso);
  if (path === 'admin/me') return json({ id: actor.id, name: actor.name, email: actor.email || '', level: actor.level, mustChange: actor.mustChange || false, write: acc.write, team: acc.team, users: acc.users, nav: acc.nav });
  if (path === 'admin/password' && method === 'POST') {
    if (!actor.user) return fail(400, 'The owner password is the ADMIN_PASSWORD setting in Netlify.');
    if (await limited(store, `pw-${actor.id}`, 10, 900000, now)) return fail(429, 'Too many attempts. Wait 15 minutes.');
    const next = String(body.password || '');
    if (!checkPassword(body.current || '', actor.user.pass)) return fail(401, 'Your current password is wrong.');
    if (next.length < 10 || next.length > 100) return fail(400, 'Choose a password of at least 10 characters.');
    Object.assign(actor.user, { pass: hashPassword(next), mustChange: false, tv: (actor.user.tv || 0) + 1 });
    await store.set(`user/${actor.id}`, actor.user);
    return json({ token: staffToken(actor.user, now, env) });
  }
  if (path.startsWith('admin/business')) { const res = await handleAdminBusiness(path, method, body, ctx, store); if (res) return res; }
  if (path.startsWith('admin/users')) return handleUsers(path, method, body, ctx, actor, store);
  if (path === 'admin/records' && method === 'GET') return json(await allRecords(store));

  if (path === 'admin/analytics' && method === 'GET') {
    const q = url.searchParams;
    return json(analytics(await allRecords(store), { from: isoDate(q.get('from')), to: isoDate(q.get('to')), team: await getTeam(store), today: iso.slice(0, 10), calls: await allCalls(store) }));
  }

  // Calendar data for the CRM: bookable slots with who is free, every booked visit, and (for one request) who is free for its visit.
  if (path === 'admin/availability' && method === 'GET') {
    const cfg = settings(env);
    const [records, team] = await Promise.all([allRecords(store), getTeam(store)]);
    const rec = await load(store, url.searchParams.get('id') || '');
    const days = Math.min(31, Math.max(1, Number(url.searchParams.get('days')) || 14));
    const today = localNow(now, cfg.tz).slice(0, 10);
    return json({
      tz: cfg.tz, today,
      slots: annotate(slotList(cfg, now, days), records, team, cfg, rec?.id),
      workers: workersOf(team).map((w) => ({ id: w.id, name: w.name, skills: w.skills || '' })),
      visitWorkers: rec?.visit?.status === 'booked' ? workerStatus(rec.visit, team, records, rec.id) : [],
      visits: records.filter((r) => r.visit?.status === 'booked' && r.visit.start.slice(0, 10) >= today)
        .map((r) => ({ id: r.id, customer: r.customer.name, job: r.job.slice(0, 80), address: r.address || '', start: r.visit.start, end: r.visit.end, workerId: r.visit.workerId || '', status: r.status }))
        .sort((a, b) => a.start.localeCompare(b.start))
    });
  }

  // Who picked up and worked how much in a week, month or year, with every visit in that period.
  if (path === 'admin/workload' && method === 'GET') {
    const q = url.searchParams;
    const range = ['week', 'month', 'year'].includes(q.get('range')) ? q.get('range') : 'week';
    const [records, team] = await Promise.all([allRecords(store), getTeam(store)]);
    const today = localNow(now, settings(env).tz).slice(0, 10);
    return json(workload(records, team, { range, date: isoDate(q.get('date')) || today, today }));
  }

  // Call log (both directions) and which providers are live or simulated.
  if (path === 'admin/calls' && method === 'GET') {
    const ai = aiConfig(env);
    const twilioKeys = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM);
    return json({
      calls: (await allCalls(store)).slice(0, 200),
      setup: { voiceReady: voiceConfigured(env), conversation: Boolean(aiConfig(env)), sharedVoice: ttsOn(env), incomingUrl: `${url.origin}/api/voice/incoming`, statusUrl: `${url.origin}/api/voice/status`, twilio: twilioKeys, email: Boolean(env.RESEND_API_KEY || env.BREVO_API_KEY), cal: Boolean(env.CAL_API_KEY),
        triage: ai ? { provider: env.TRIAGE_API_URL ? 'custom endpoint' : 'Perplexity', model: ai.model } : null, tz: settings(env).tz }
    });
  }

  // Quote Studio, now inside the CRM: suggest lines from a job description, then create the quote
  if (path === 'admin/suggest' && method === 'POST') {
    const draft = await draftItems(clip(body.job, 800), env, fetchFn);
    const priced = priceQuote(draft.items, body.region);
    return json({ source: draft.source, items: priced.items.map((i) => ({ description: i.description, qty: i.qty, unit: i.unit })) });
  }
  if (path === 'admin/records' && method === 'POST') {
    const customer = person(body);
    if (!customer.name || !(customer.phone || customer.email)) return fail(400, 'Add the customer name and a phone number or email.');
    const quote = customQuote(body.items, body.region, body.taxRate);
    if (!quote.items.length) return fail(400, 'Add at least one line.');
    const rec = blankRecord(customer, clip(body.job, 800) || 'Quote from the team', 'crm', quote, now);
    rec.address = clip(body.address, 200);
    const acct = customer.email ? await store.get(`acct/${emailKey(customer.email)}`) : null;
    if (acct) rec.accountId = acct.id;
    if (body.stage === 'delivery') { rec.submittedAt = rec.createdAt; setStage(rec, 'delivery', 'new', 'Quote created by the team', now); }
    else setStage(rec, 'lead', 'new', 'Quote created by the team (not sent yet)', now);
    await applyTriage(ctx, rec, { fast: true });
    await store.set(`rec/${rec.id}`, rec);
    return json(rec, 201);
  }

  // Profiles with ratings and reviews, and sample people to try the CRM with (removed again with one click)
  if (path === 'admin/team/profiles' && method === 'GET') { const [team, records] = await Promise.all([getTeam(store), allRecords(store)]); return json(team.map((m) => profileOf(m, records, now))); }
  if (path === 'admin/team/demo' && method === 'POST') {
    const team = await getTeam(store);
    if (team.some((m) => m.demo)) return json({ added: 0 });
    const added = DEMO_TEAM.map((d) => ({ id: `T-${randomBytes(3).toString('hex')}`, name: d.name, role: 'worker', phone: '', email: '', skills: d.skills, calUser: '', calEvent: '', area: d.area, bio: d.bio, demo: true,
      since: new Date(now - d.months * 30.44 * day).toISOString().slice(0, 10),
      sample: d.reviews.map(([rating, name, text, job, ago]) => ({ rating, name, text, job, at: new Date(now - ago * day).toISOString() })) }));
    await store.set('team', [...team, ...added].slice(0, 50));
    return json({ added: added.length }, 201);
  }
  if (path === 'admin/team/demo' && method === 'DELETE') { await store.set('team', (await getTeam(store)).filter((m) => !m.demo)); return json({ ok: true }); }
  if (path === 'admin/team') {
    if (method === 'GET') return json(await getTeam(store));
    if (method === 'POST') {
      const name = clip(body.name, 80);
      if (!name || !ROLES.includes(body.role)) return fail(400, 'Enter a name and choose a role.');
      const member = { id: `T-${randomBytes(3).toString('hex')}`, name, role: body.role, phone: clip(body.phone, 30), email: clip(body.email, 120), skills: clip(body.skills, 120), calUser: clip(body.calUser, 60), calEvent: clip(body.calEvent, 60), area: clip(body.area, 120), bio: clip(body.bio, 300), since: /^\d{4}-\d{2}-\d{2}$/.test(body.since || '') && !Number.isNaN(Date.parse(body.since)) ? body.since : iso.slice(0, 10) };
      await store.set('team', [...(await getTeam(store)), member].slice(0, 50));
      return json(member, 201);
    }
  }
  const tp = /^admin\/team\/([^/]+)\/photo$/.exec(path);
  if (tp && (method === 'POST' || method === 'DELETE')) {
    const team = await getTeam(store), member = team.find((m) => m.id === tp[1]);
    if (!member) return fail(404, 'Person not found');
    if (method === 'DELETE') { await store.delete(`photo/${member.id}`); delete member.photo; delete member.photoAt; await store.set('team', team); return json({ ok: true }); }
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
    const bytes = m ? Buffer.from(m[2], 'base64') : null;
    const magic = bytes && (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) || bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) || (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'));
    if (!magic) return fail(400, 'Upload a JPEG, PNG or WebP photo.');
    if (bytes.length > 90000) return fail(413, 'That photo is too large. Choose a smaller one.');
    await store.set(`photo/${member.id}`, { type: m[1], data: m[2] });
    Object.assign(member, { photo: true, photoAt: now });
    await store.set('team', team);
    return json({ ok: true, photoAt: now });
  }
  const tm = /^admin\/team\/([^/]+)$/.exec(path);
  if (tm && method === 'DELETE') {
    await store.set('team', (await getTeam(store)).filter((m) => m.id !== tm[1]));
    await store.delete(`photo/${tm[1]}`);
    return json({ ok: true });
  }

  const adm = /^admin\/records\/([^/]+)$/.exec(path);
  if (adm) {
    const rec = await load(store, adm[1]);
    if (!rec) return fail(404, 'Not found');
    if (method === 'DELETE') { await store.delete(`rec/${rec.id}`); return json({ ok: true }); }
    if (method !== 'POST') return fail(405, 'Method not allowed');
    const stamp = (type, text) => { rec.updatedAt = iso; rec.timeline.push({ at: iso, type, text }); };
    const mailStage = async () => {
      const mail = rec.queue === 'delivery' && STAGE_EMAIL[rec.status];
      if (mail && body.notifyCustomer !== false && rec.customer.email) await toCustomer(ctx, rec, { channel: 'email', subject: mail[0], text: mail[1], auto: true });
    };
    if (body.queue || body.status) {
      const queue = body.queue || rec.queue;
      const status = body.status || rec.status;
      if (!STATUSES[queue]?.includes(status)) return fail(400, 'Unknown stage');
      const changed = queue !== rec.queue || status !== rec.status;
      setStage(rec, queue, status, `Moved to ${queue} / ${status.replace('_', ' ')}`, now);
      if (changed) await mailStage();
    }
    if (typeof body.publishReview === 'boolean') {
      if (!rec.review?.consent) return fail(400, 'The customer did not agree to publishing.');
      rec.review.published = body.publishReview;
      stamp('review', body.publishReview ? 'Published on website' : 'Removed from website');
    }
    if (body.log) {
      const channel = ['call', 'whatsapp', 'email', 'sms', 'note'].includes(body.log.channel) ? body.log.channel : 'note';
      const text = clip(body.log.text, 600);
      if (!text) return fail(400, 'Write what was said.');
      stamp(channel, text);
    }
    if (body.next && rec.next) {
      if (body.next.due && !/^\d{4}-\d{2}-\d{2}$/.test(body.next.due)) return fail(400, 'Bad date');
      rec.next = { ...rec.next, action: clip(body.next.action, 120) || rec.next.action, due: body.next.due || rec.next.due };
    }
    if (Array.isArray(body.items)) {
      const quote = customQuote(body.items, rec.quote.region, rec.quote.taxRate);
      if (!quote.items.length) return fail(400, 'Keep at least one line.');
      rec.quote = quote;
      stamp('quote', `Quote edited by the team. New total ${quote.total} ${quote.currency}`);
    }
    if (typeof body.spam === 'boolean') {
      const t = await triage(rec, env, fetchFn, { fast: true }, now);
      if (!body.spam && t.spam) { t.score = 50; t.priority = t.urgent ? 'hot' : 'warm'; }
      rec.triage = { ...t, spam: body.spam, priority: body.spam ? 'spam' : t.priority, manual: true, summary: body.spam ? 'Marked as spam by the team' : 'Confirmed as a real lead by the team' };
      settleSpam(rec, body.spam, body.spam ? 'Marked as spam by the team' : 'Marked as not spam by the team', now);
    }
    if (body.triage === true) {
      delete rec.triage;
      await applyTriage(ctx, rec);
      stamp('triage', `Lead re-scored: ${rec.triage.priority} (${rec.triage.score}/100)`);
    }
    if (body.visit !== undefined) {
      if (body.visit === null) {
        if (rec.visit?.status === 'booked') {
          const member = (await getTeam(store)).find((m) => m.id === rec.visit.workerId);
          rec.visit.status = 'cancelled';
          stamp('visit', 'Visit cancelled');
          if (member) await toMember(ctx, rec, member, `Visit cancelled for ${rec.id} (${rec.customer.name}).`);
          if (rec.customer.email && body.notifyCustomer !== false) await toCustomer(ctx, rec, { channel: 'email', subject: 'Your visit was cancelled', text: `Hi ${rec.customer.name.split(/\s+/)[0]}, your visit on ${describeSlot(rec.visit.start)} was cancelled. We will contact you to arrange a new time, or just reply to this email.`, auto: true });
        }
      } else {
        const res = await bookVisit(ctx, store, rec, clip(body.visit?.start, 16), { by: 'crm', name: actor.name });
        if (res.error) return json({ error: res.error, suggestions: res.suggestions }, 409);
        await confirmVisit(ctx, rec, { tech: res.worker });
      }
    }
    if (body.assign && typeof body.assign === 'object') {
      const team = await getTeam(store);
      rec.assignees ||= {};
      for (const role of ROLES) {
        if (!(role in body.assign)) continue;
        const id = String(body.assign[role] || '');
        const member = id ? team.find((m) => m.id === id && m.role === role) : null;
        if (id && !member) return fail(400, `Unknown ${roleName(role)}`);
        if ((rec.assignees[role] || '') === id) continue;
        if (role === 'worker' && rec.visit?.status === 'booked') {
          const records = await allRecords(store);
          const clash = member && workerConflict(rec.visit, member.id, records, rec.id);
          if (clash) return json({ error: `${member.name} is already booked then (${clash.id}, ${describeSlot(clash.visit.start)}).`, suggestions: suggest(rec.visit, member, team, records, settings(env), now, { exceptId: rec.id, job: rec.job }) }, 409);
          if (member) rec.visit.workerId = member.id; else delete rec.visit.workerId;
        }
        if (member) { rec.assignees[role] = id; (rec.assignedAt ||= {})[role] = iso; (rec.assignedBy ||= {})[role] = actor.name; } else { delete rec.assignees[role]; delete rec.assignedAt?.[role]; delete rec.assignedBy?.[role]; }
        stamp('assign', member ? `Assigned ${roleName(role)}: ${member.name}` : `Removed the ${roleName(role)}`);
        if (member && body.notifyAssignees !== false) await toMember(ctx, rec, member, `You were assigned as ${roleName(role)} on ${jobBrief(rec, ctx)}`);
        if (role === 'worker' && member && !body.visit && rec.visit?.status === 'booked' && rec.customer.email && body.notifyCustomer !== false) { // the person coming changed: tell the customer who
          const card = techCard(ctx, member);
          await toCustomer(ctx, rec, { channel: 'email', subject: 'Your technician', text: `Hi ${rec.customer.name.split(/\s+/)[0]}, ${member.name} will visit you on ${describeSlot(rec.visit.start)}.\n\n${card.text}`, html: card.html, auto: true });
        }
      }
    }
    if (body.callAssignee) {
      const role = ROLES.includes(body.callAssignee) ? body.callAssignee : 'worker';
      const member = (await getTeam(store)).find((m) => m.id === rec.assignees?.[role]);
      if (!member) return fail(400, `Assign a ${roleName(role)} first.`);
      if (!member.phone) return fail(400, `${member.name} has no phone number.`);
      await callWorker(ctx, store, rec, member, 'crm');
    }
    if (body.notify) {
      const member = (await getTeam(store)).find((m) => m.id === rec.assignees?.[body.notify.role]);
      if (!member) return fail(400, `Assign a ${clip(body.notify.role, 20)} first.`);
      await toMember(ctx, rec, member, clip(body.notify.text, 300) || `Update on ${jobBrief(rec, ctx)}`);
      rec.updatedAt = iso;
    }
    if (body.contact) {
      const { channel } = body.contact, text = clip(body.contact.text, 1000);
      if (channel === 'call') {
        const agent = (await getTeam(store)).find((m) => m.id === body.contact.agent);
        if (!agent) return fail(400, 'Choose the agent who will make the call.');
        const res = await startCall(env, { agentPhone: agent.phone, customerPhone: rec.customer.phone }, fetchFn);
        if (res.status === 'skipped') return fail(400, res.error);
        stamp('call', `Call started: ${agent.name} is calling ${rec.customer.name} [${res.status}]${res.error ? ` ${res.error}` : ''}`);
        await logOutCall(ctx, store, { to: rec.customer.phone, agentId: agent.id, recId: rec.id, purpose: 'customer', status: res.status });
      } else if (channel === 'email' || channel === 'sms') {
        if (!text) return fail(400, 'Write your message.');
        if (channel === 'email' && !rec.customer.email) return fail(400, 'This customer has no email address.');
        if (channel === 'sms' && !rec.customer.phone) return fail(400, 'This customer has no phone number.');
        await toCustomer(ctx, rec, { channel, subject: clip(body.contact.subject, 120) || `Your request ${rec.id}`, text });
      } else return fail(400, 'Unknown channel');
    }
    if (body.payment) {
      const amount = Math.round(Number(body.payment.amount) * 100) / 100;
      if (!(amount > 0 && amount < 1e8)) return fail(400, 'Enter a payment amount.');
      if (rec.queue !== 'delivery') return fail(409, 'Record payments once the request is in delivery.');
      (rec.payments ||= []).push({ amount, method: clip(body.payment.method, 30) || 'recorded', at: iso });
      stamp('payment', `Payment of ${amount} ${rec.quote.currency} recorded`);
      if (paidSum(rec) >= rec.quote.total - 0.005) { setStage(rec, 'delivery', 'paid', 'Paid in full', now); await mailStage(); }
      else if (rec.status !== 'invoiced') { setStage(rec, 'delivery', 'invoiced', 'Part paid, invoice issued', now); await mailStage(); }
    }
    if (body.markRead) rec.unread = false;
    if (rec.visit || rec.cal) await syncCal(ctx, store, rec);
    await store.set(`rec/${rec.id}`, rec);
    return json(rec);
  }
  return fail(404, 'Not found');
}
