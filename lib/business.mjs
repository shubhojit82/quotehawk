// What QuoteHawk costs a business, and the sign-up that follows (the commercial side of the product).
// Prices are in USD and live here only: the pricing page, the sign-up and the CRM all read this file.
// Stripe Checkout is used for subscriptions when STRIPE_SECRET_KEY is set; without it the request is recorded and the owner follows up.
import { randomBytes } from 'node:crypto';
import { sendEmail } from './notify.mjs';
import { brandedEmail } from './email-template.mjs';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

export const TRIAL_DAYS = 14;
export const MODELS = {
  subscription: { name: 'Monthly subscription', about: 'We host QuoteHawk for your business. You pay monthly or yearly and never think about servers.' },
  usage: { name: 'Pay as you go', about: 'No monthly fee. You pay a small amount only when a customer sends you a quote request.' },
  whitelabel: { name: 'Your brand, your servers', about: 'We build QuoteHawk in your brand and hand it over to run on your own accounts. You pay once.' }
};
const CORE = ['Instant estimates and the Maya voice assistant', 'Customer accounts with a progress tracker', 'Email confirmations to every customer'];
export const PLANS = [
  { id: 'solo', model: 'subscription', name: 'Solo', who: 'One person running their own jobs', month: 29, year: 290, trial: true,
    limits: ['1 user', '50 quote requests a month'],
    features: [...CORE, 'Invoices and payment tracking', 'Reviews and referral links'] },
  { id: 'crew', model: 'subscription', name: 'Crew', who: 'A small team with a calendar to fill', month: 79, year: 790, trial: true, popular: true,
    limits: ['Up to 5 team members', 'Unlimited quote requests'],
    features: [...CORE, 'Calendar that never double books a technician', 'Text and WhatsApp updates (your Twilio account)', 'CRM with access levels for each person', 'Reports and workload'] },
  { id: 'business', model: 'subscription', name: 'Business', who: 'A company with several crews', month: 199, year: 1990, trial: true,
    limits: ['Up to 20 team members', 'Unlimited quote requests'],
    features: ['Everything in Crew', 'Phone agent that answers and books visits (your Twilio account)', 'AI lead triage that parks spam and flags hot leads', 'Your business name and phone number on every email', 'Technician profiles with photos', 'Priority support, answered within one business day'] },
  { id: 'payg', model: 'usage', name: 'Pay as you go', who: 'Trying it out, or a quiet season', month: 0, perQuote: 2, trial: false,
    limits: ['Up to 3 team members', '$2 for each submitted quote request'],
    features: [...CORE, 'Calendar, CRM and invoices', 'Billed monthly for what you used; drafts that are never submitted are free'] },
  { id: 'brand', model: 'whitelabel', name: 'Your brand', who: 'You want it to be yours, on your own accounts', oneTime: 1500, trial: false,
    limits: ['Pay once, no monthly fee to us'],
    features: ['Your name, logo, colours, services and prices', 'Runs on your own free-tier accounts: hosting, email and database', 'Handover guide and a one hour walkthrough', '30 days of support', 'Optional care plan: $49 a month for updates, monitoring and support'] },
  { id: 'custom', model: 'whitelabel', name: 'Custom build', who: 'Your trade, your rules, your systems', oneTime: 4500, trial: false,
    limits: ['Pay once, no monthly fee to us'],
    features: ['Everything in Your brand', 'A services catalogue and pricing rules built for your trade', 'Your countries, taxes and languages', 'Your calendar, phone and payment accounts connected', 'Import of your existing customers and jobs', '90 days of support'] }
];
export const planOf = (id) => PLANS.find((p) => p.id === id);
export const plansView = (env) => ({ currency: 'USD', trialDays: TRIAL_DAYS, models: MODELS, plans: PLANS, checkout: Boolean(env.STRIPE_SECRET_KEY) });
const priceLine = (p, interval) => (p.oneTime ? `$${p.oneTime} once` : p.perQuote ? `$${p.perQuote} per quote request` : interval === 'year' ? `$${p.year} a year` : `$${p.month} a month`);

// Stripe Checkout for a subscription, created over HTTPS (no SDK). Null when it fails, so the sign-up is never lost.
async function checkout(ctx, rec, plan) {
  const form = new URLSearchParams({
    mode: 'subscription', success_url: `${ctx.origin}/pricing?welcome=${rec.id}`, cancel_url: `${ctx.origin}/pricing`, customer_email: rec.email, client_reference_id: rec.id,
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String((rec.interval === 'year' ? plan.year : plan.month) * 100),
    'line_items[0][price_data][recurring][interval]': rec.interval, 'line_items[0][price_data][product_data][name]': `QuoteHawk ${plan.name}`,
    'subscription_data[trial_period_days]': String(TRIAL_DAYS), 'subscription_data[metadata][biz]': rec.id
  });
  try {
    const res = await ctx.fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: `Bearer ${ctx.env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form, signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    return res.ok && data.url ? data : null;
  } catch { return null; }
}

const NEXT = {
  subscription: (p) => `Your ${TRIAL_DAYS}-day free trial of the ${p.name} plan is requested. We will set up your workspace and email your sign-in details within one business day. Nothing is charged before the trial ends.`,
  usage: () => 'We will set up your pay-as-you-go workspace and email your sign-in details within one business day. You pay only for the quote requests customers send you.',
  whitelabel: (p) => `We will email you within one business day with a call time and a fixed written price for the ${p.name} package, and nothing is owed until you accept it.`
};

export async function handleBusiness(path, method, body, ctx, store, { limited, who }) {
  const { env, now } = ctx;
  if (path === 'plans' && method === 'GET') return json(plansView(env));
  if (path !== 'business/signup' || method !== 'POST') return null;
  if (clip(body.website, 50)) return json({ ok: true }, 202); // hidden field only bots fill in
  const plan = planOf(clip(body.plan, 20)), email = clip(body.email, 120), business = clip(body.business, 120), name = clip(body.name, 80);
  if (!plan) return fail(400, 'Choose a plan.');
  if (!business || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(400, 'Add your business name, your name and a valid email.');
  if (await limited(store, `biz-${who}`, 5, 3600000, now)) return fail(429, 'Too many requests. Try again later.');
  const iso = new Date(now).toISOString();
  const rec = { id: `BZ-${randomBytes(4).toString('hex').toUpperCase()}`, plan: plan.id, planName: plan.name, model: plan.model, interval: plan.model === 'subscription' && body.interval === 'year' ? 'year' : 'month',
    business, name, email, phone: clip(body.phone, 30), country: clip(body.country, 60), notes: clip(body.notes, 1000), status: 'new', createdAt: iso, updatedAt: iso, history: [{ at: iso, text: 'Sign-up received' }] };
  rec.price = priceLine(plan, rec.interval);
  let url = '';
  if (plan.model === 'subscription' && env.STRIPE_SECRET_KEY) {
    const session = await checkout(ctx, rec, plan);
    if (session) { url = session.url; rec.status = 'checkout'; rec.stripeSession = session.id; rec.history.push({ at: iso, text: 'Sent to Stripe Checkout to start the free trial' }); }
    else rec.history.push({ at: iso, text: 'Stripe Checkout could not be created, so a payment link must be sent by hand' });
  }
  await store.set(`biz/${rec.id}`, rec);
  const facts = [['Business', business], ['Contact', name], ['Email', email], ['Phone', rec.phone], ['Country', rec.country], ['Plan', `${plan.name} (${rec.price})`], ['Reference', rec.id]];
  await sendEmail(env, { to: email, subject: `We received your QuoteHawk ${plan.name} request [${rec.id}]`, text: NEXT[plan.model](plan),
    html: brandedEmail(env, { title: `Welcome, ${name.split(/\s+/)[0]}`, preheader: NEXT[plan.model](plan), text: NEXT[plan.model](plan), facts, ref: rec.id }) }, ctx.fetch);
  for (const to of String(env.NOTIFY_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    await sendEmail(env, { to, subject: `[QuoteHawk] New business sign-up ${rec.id}: ${plan.name}`, text: `${business} (${name}, ${email}) chose ${plan.name}, ${rec.price}.\n\nOpen the CRM: ${ctx.origin}/admin/`,
      html: brandedEmail(env, { title: 'New business sign-up', preheader: `${business} chose ${plan.name}`, facts: [...facts, ['Notes', rec.notes]], cta: { label: 'Open the CRM', url: `${ctx.origin}/admin/` }, reply: false }) }, ctx.fetch);
  }
  return json({ id: rec.id, status: rec.status, checkoutUrl: url, message: url ? 'Taking you to the secure checkout to start your free trial.' : NEXT[plan.model](plan) }, 201);
}

// Owner only: every sign-up, what it is worth, and moving it along (new, trial, active, cancelled, declined).
export const BIZ_STATUS = ['new', 'checkout', 'trial', 'active', 'cancelled', 'declined'];
export async function handleAdminBusiness(path, method, body, ctx, store) {
  if (path === 'admin/business' && method === 'GET') {
    const list = (await Promise.all((await store.list('biz/')).map((k) => store.get(k)))).filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const active = list.filter((b) => b.status === 'active'), plan = (b) => planOf(b.plan) || {};
    const mrr = Math.round(active.filter((b) => b.model === 'subscription').reduce((s, b) => s + (b.interval === 'year' ? plan(b).year / 12 : plan(b).month), 0));
    const oneTime = active.filter((b) => b.model === 'whitelabel').reduce((s, b) => s + (plan(b).oneTime || 0), 0);
    return json({ statuses: BIZ_STATUS, summary: { total: list.length, open: list.filter((b) => ['new', 'checkout', 'trial'].includes(b.status)).length, active: active.length, mrr, oneTime }, list });
  }
  const m = /^admin\/business\/(BZ-[A-F0-9]{8})$/.exec(path);
  if (m && method === 'POST') {
    const rec = await store.get(`biz/${m[1]}`);
    if (!rec) return fail(404, 'Not found');
    const iso = new Date(ctx.now).toISOString();
    if (body.status !== undefined) {
      if (!BIZ_STATUS.includes(body.status)) return fail(400, 'Unknown status.');
      if (body.status !== rec.status) rec.history.push({ at: iso, text: `Status changed from ${rec.status} to ${body.status}` });
      rec.status = body.status;
    }
    if (clip(body.note, 500)) rec.history.push({ at: iso, text: `Note: ${clip(body.note, 500)}` });
    rec.updatedAt = iso;
    await store.set(`biz/${rec.id}`, rec);
    return json(rec);
  }
  return null;
}
