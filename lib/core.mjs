import { randomBytes, createHmac, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { priceQuote, customQuote, REGIONS } from './pricing.mjs';
import { draftItems } from './ai.mjs';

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
}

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

async function limited(store, bucket, max, windowMs, now) {
  const key = `rate/${bucket}/${Math.floor(now / windowMs)}`;
  const hit = (await store.get(key)) || { n: 0 };
  hit.n += 1;
  await store.set(key, hit);
  return hit.n > max;
}

async function notify(env, event, rec) {
  if (!env.NOTIFY_WEBHOOK_URL) return;
  try {
    await fetch(env.NOTIFY_WEBHOOK_URL, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: `${event}: ${rec.id} ${rec.customer.name} (${rec.quote.total} ${rec.quote.currency}) - ${rec.queue}` }),
      signal: AbortSignal.timeout(3000)
    });
  } catch { /* a failed alert must never lose a lead */ }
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

export async function handle(req, { store, env, ip = 'local', now = Date.now() }) {
  const path = new URL(req.url).pathname.replace(/^\/api\//, '');
  const method = req.method;
  let body = {};
  if (method === 'POST') {
    const raw = await req.text();
    if (raw.length > 20000) return fail(413, 'Request too large');
    try { body = JSON.parse(raw || '{}') || {}; } catch { return fail(400, 'Invalid JSON'); }
  }
  const who = sha(ip).toString('hex').slice(0, 16);

  // 1. Customer prices a job: captured as a LEAD
  if (path === 'quotes' && method === 'POST') {
    const customer = { name: clip(body.name, 80), phone: clip(body.phone, 30), email: clip(body.email, 120) };
    const job = clip(body.job, 800);
    if (!customer.name || !(customer.phone || customer.email)) return fail(400, 'Add your name and a phone number or email.');
    if (job.length < 5) return fail(400, 'Describe the job in a few words.');
    if (await limited(store, `quote-${who}`, 15, 3600000, now)) return fail(429, 'Too many quotes. Try again later.');
    const draft = await draftItems(job, env);
    const rec = {
      id: `QH-${randomBytes(4).toString('hex').toUpperCase()}`, token: randomBytes(18).toString('hex'),
      customer, job, source: draft.source, quote: priceQuote(draft.items, body.region),
      createdAt: new Date(now).toISOString(), startedAt: now, submittedAt: null, approvedAt: null, reasons: [], timeline: []
    };
    setStage(rec, 'lead', 'new', 'Quote created by customer (not submitted)', now);
    await addReferral(store, rec, body.ref);
    await store.set(`rec/${rec.id}`, rec);
    await notify(env, 'New lead', rec);
    return json(publicView(rec), 201);
  }

  // 1b. Quotes and requests from the main website
  if (path === 'intake' && method === 'POST') {
    const customer = { name: clip(body.name, 80), phone: clip(body.phone, 30), email: clip(body.email, 120) };
    const job = clip(body.job, 800) || 'Website quote';
    if (!customer.name || !(customer.phone || customer.email)) return fail(400, 'Add your name and a phone number or email.');
    if (await limited(store, `quote-${who}`, 15, 3600000, now)) return fail(429, 'Too many quotes. Try again later.');
    const quote = customQuote(body.items, body.region, body.taxRate);
    if (!quote.items.length) return fail(400, 'Add at least one service.');
    const rec = {
      id: `QH-${randomBytes(4).toString('hex').toUpperCase()}`, token: randomBytes(18).toString('hex'),
      customer, job, source: 'website', quote, createdAt: new Date(now).toISOString(), startedAt: now,
      submittedAt: null, approvedAt: null, reasons: [], timeline: []
    };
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
    await store.set(`rec/${rec.id}`, rec);
    await notify(env, body.submit ? 'Quote submitted' : 'New lead', rec);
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
        rec.updatedAt = new Date(now).toISOString();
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
      rec.updatedAt = new Date(now).toISOString();
      rec.timeline.push({ at: rec.updatedAt, type: 'review', text: `${rating}/5: ${text}` });
      await store.set(`rec/${rec.id}`, rec);
      await notify(env, 'New review', rec);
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
      rec.preferred = clip(body.preferred, 100);
      rec.address = clip(body.address, 200);
      rec.submittedAt = new Date(now).toISOString();
      rec.reasons = exceptionReasons(rec, { fillSeconds: (now - rec.startedAt) / 1000, honeypot: clip(body.website, 100) });
      if (rec.reasons.length) setStage(rec, 'exception', 'review', `Submitted, held for review: ${rec.reasons.join('; ')}`, now);
      else setStage(rec, 'delivery', 'new', 'Submitted, sent to delivery', now);
      await store.set(`rec/${rec.id}`, rec);
      await notify(env, 'Quote submitted', rec);
      return json(publicView(rec));
    }
    if (method === 'POST' && pub[2] === 'approve') {
      const signer = clip(body.signer, 80);
      if (!signer) return fail(400, 'Type your name to approve.');
      if (rec.queue !== 'delivery') return fail(409, 'This quote is not ready for approval yet.');
      if (!rec.approvedAt) {
        rec.approvedAt = rec.updatedAt = new Date(now).toISOString();
        rec.timeline.push({ at: rec.approvedAt, type: 'approval', text: `Approved online by ${signer} for ${rec.quote.total} ${rec.quote.currency}` });
        await store.set(`rec/${rec.id}`, rec);
        await notify(env, 'Quote approved', rec);
      }
      return json(publicView(rec));
    }
    return fail(405, 'Method not allowed');
  }

  if (path === 'reviews' && method === 'GET') {
    const list = (await allRecords(store)).filter((r) => r.review?.published && r.review.consent).slice(0, 12);
    return json(list.map((r) => ({ name: r.review.name, rating: r.review.rating, text: r.review.text })));
  }

  // 3. Admin
  if (path === 'admin/login' && method === 'POST') {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return fail(503, 'Set ADMIN_PASSWORD (12+ characters) in Netlify, then redeploy.');
    if (await limited(store, `login-${who}`, 8, 900000, now)) return fail(429, 'Too many attempts. Wait 15 minutes.');
    if (!same(body.password || '', env.ADMIN_PASSWORD)) return fail(401, 'Wrong password');
    const exp = now + 8 * 3600000;
    return json({ token: `${exp}.${sign(exp, env)}` });
  }
  if (!path.startsWith('admin/')) return fail(404, 'Not found');
  if (!isAdmin(req, env, now)) return fail(401, 'Please sign in');
  if (path === 'admin/records' && method === 'GET') return json(await allRecords(store));

  const adm = /^admin\/records\/([^/]+)$/.exec(path);
  if (adm) {
    const rec = await load(store, adm[1]);
    if (!rec) return fail(404, 'Not found');
    if (method === 'DELETE') { await store.delete(`rec/${rec.id}`); return json({ ok: true }); }
    if (method !== 'POST') return fail(405, 'Method not allowed');
    if (body.queue || body.status) {
      const queue = body.queue || rec.queue;
      const status = body.status || rec.status;
      if (!STATUSES[queue]?.includes(status)) return fail(400, 'Unknown stage');
      setStage(rec, queue, status, `Moved to ${queue} / ${status.replace('_', ' ')}`, now);
    }
    if (typeof body.publishReview === 'boolean') {
      if (!rec.review?.consent) return fail(400, 'The customer did not agree to publishing.');
      rec.review.published = body.publishReview;
      rec.updatedAt = new Date(now).toISOString();
      rec.timeline.push({ at: rec.updatedAt, type: 'review', text: body.publishReview ? 'Published on website' : 'Removed from website' });
    }
    if (body.log) {
      const channel = ['call', 'whatsapp', 'email', 'sms', 'note'].includes(body.log.channel) ? body.log.channel : 'note';
      const text = clip(body.log.text, 600);
      if (!text) return fail(400, 'Write what was said.');
      rec.updatedAt = new Date(now).toISOString();
      rec.timeline.push({ at: rec.updatedAt, type: channel, text });
    }
    if (body.next && rec.next) {
      if (body.next.due && !/^\d{4}-\d{2}-\d{2}$/.test(body.next.due)) return fail(400, 'Bad date');
      rec.next = { ...rec.next, action: clip(body.next.action, 120) || rec.next.action, due: body.next.due || rec.next.due };
    }
    await store.set(`rec/${rec.id}`, rec);
    return json(rec);
  }
  return fail(404, 'Not found');
}
