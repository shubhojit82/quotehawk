import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../lib/core.mjs';
import { memoryStore } from '../lib/store.mjs';
import { priceQuote, keywordDraft } from '../lib/pricing.mjs';
import { draftItems } from '../lib/ai.mjs';

const env = { ADMIN_PASSWORD: 'a-long-test-password' };
function app() {
  const store = memoryStore();
  return async (path, { body, method, headers, now = 1e12, ip = '1.1.1.1' } = {}) => {
    const req = new Request(`http://x/api/${path}`, { method: method || (body ? 'POST' : 'GET'), headers, body: body && JSON.stringify(body) });
    const res = await handle(req, { store, env, now, ip });
    return { status: res.status, data: await res.json() };
  };
}
const person = { name: 'Asha', phone: '5551234567', job: 'Kitchen sink leak, replace the valve', region: 'US' };
const login = async (call) => ({ authorization: `Bearer ${(await call('admin/login', { body: { password: env.ADMIN_PASSWORD } })).data.token}` });

test('prices come from code and tax is exact', () => {
  const q = priceQuote([{ code: 'valve', qty: 2, unit: 1 }, { code: 'nope' }], 'US');
  assert.deepEqual([q.subtotal, q.tax, q.total, q.items.length], [230, 18.98, 248.98, 1]);
  assert.equal(priceQuote([], '__proto__').region, 'US');
  assert.deepEqual(keywordDraft('replace brass valve').map((i) => i.code), ['valve']);
});

test('lead, then submit goes to delivery, then approval and pipeline', async () => {
  const call = app();
  const q = (await call('quotes', { body: person })).data;
  const admin = await login(call);
  let [rec] = (await call('admin/records', { headers: admin })).data;
  assert.deepEqual([rec.queue, rec.status, Boolean(rec.next)], ['lead', 'new', true]);
  assert.equal((await call(`quotes/${q.id}/approve`, { body: { token: q.token, signer: 'Asha' } })).status, 409);
  await call(`quotes/${q.id}/submit`, { now: 1e12 + 20000, body: { token: q.token, items: [{ code: 'valve', qty: 2, unit: 0 }, { code: 'panel', qty: 9 }] } });
  [rec] = (await call('admin/records', { headers: admin })).data;
  assert.deepEqual([rec.queue, rec.quote.items.length, rec.quote.items[0].unit], ['delivery', 1, 115]);
  assert.equal((await call(`quotes/${q.id}/approve`, { body: { token: q.token, signer: 'Asha' } })).data.approved, true);
  rec = (await call(`admin/records/${q.id}`, { headers: admin, body: { status: 'scheduled', log: { channel: 'call', text: 'Booked Tuesday' } } })).data;
  assert.equal(rec.next.action, 'Send visit reminder');
  assert.ok(rec.timeline.some((e) => e.text === 'Booked Tuesday'));
});

test('risky submissions go to exceptions', async () => {
  const cases = [[{ ...person, job: 'Smell of gas and a pipe leak' }, 'Urgent'], [{ ...person, job: 'something odd in the attic' }, 'site visit'], [{ ...person, phone: '', email: 'a@b.co' }, 'No phone']];
  for (const [p, why] of cases) {
    const call = app();
    const q = (await call('quotes', { body: p })).data;
    await call(`quotes/${q.id}/submit`, { now: 1e12 + 20000, body: { token: q.token } });
    const [rec] = (await call('admin/records', { headers: await login(call) })).data;
    assert.equal(rec.queue, 'exception');
    assert.match(rec.reasons.join(), new RegExp(why));
  }
});

test('security: auth, tokens, validation and limits', async () => {
  const call = app();
  assert.equal((await call('admin/records')).status, 401);
  assert.equal((await call('admin/records', { headers: { authorization: 'Bearer 9999999999999.abc' } })).status, 401);
  const admin = await login(call);
  assert.equal((await call('admin/records', { headers: admin, now: 1e12 + 9 * 3600000 })).status, 401);
  const q = (await call('quotes', { body: person })).data;
  assert.equal((await call(`quotes/${q.id}`, { headers: { 'x-quote-token': 'wrong' } })).status, 404);
  assert.equal((await call('quotes', { body: { name: 'x', job: 'leak' } })).status, 400);
  let last;
  for (let i = 0; i < 9; i++) last = await call('admin/login', { body: { password: 'bad' }, ip: '2.2.2.2' });
  assert.equal(last.status, 429);
  for (let i = 0; i < 16; i++) last = await call('quotes', { body: person, ip: '3.3.3.3' });
  assert.equal(last.status, 429);
});

test('AI answer is filtered to the catalog and failures fall back', async () => {
  const reply = (text) => async () => new Response(JSON.stringify({ content: [{ text }] }));
  const e = { ANTHROPIC_API_KEY: 'k' };
  const good = await draftItems('x', e, reply('{"items":[{"code":"valve","qty":1},{"code":"free_money"}]}'));
  assert.deepEqual([good.source, good.items.length], ['ai', 1]);
  assert.equal((await draftItems('leak', e, reply('not json'))).source, 'keywords');
});

test('website drafts become leads and submissions are queued', async () => {
  const call = app();
  const body = { name: 'Sam', phone: '5550000000', job: 'Panel check', region: 'DE', items: [{ description: 'Inspection', qty: 2, unit: 50 }] };
  assert.equal((await call('intake', { body })).data.quote.total, 119);
  await call('intake', { body: { ...body, submit: true } });
  const recs = (await call('admin/records', { headers: await login(call) })).data;
  assert.deepEqual(recs.map((r) => r.queue).sort(), ['delivery', 'lead']);
});

test('review needs a finished job, consent and admin approval; referrals are tracked', async () => {
  const call = app();
  const q = (await call('quotes', { body: person })).data;
  const review = { token: q.token, rating: 5, text: 'Great work', consent: true };
  assert.equal((await call(`quotes/${q.id}/review`, { body: review })).status, 409);
  const admin = await login(call);
  await call(`admin/records/${q.id}`, { headers: admin, body: { queue: 'delivery', status: 'paid' } });
  assert.equal((await call(`quotes/${q.id}/review`, { body: review })).status, 200);
  assert.deepEqual((await call('reviews')).data, []);
  await call(`admin/records/${q.id}`, { headers: admin, body: { publishReview: true } });
  assert.deepEqual((await call('reviews')).data, [{ name: 'Asha', rating: 5, text: 'Great work' }]);
  const friend = (await call('quotes', { body: { ...person, name: 'Friend', ref: q.id } })).data;
  const rec = (await call('admin/records', { headers: admin })).data.find((r) => r.id === friend.id);
  assert.equal(rec.referredBy, q.id);
});

test('callback requests and maintenance reminders reach the CRM', async () => {
  const call = app();
  const cb = (await call('intake', { body: { name: 'Jo', phone: '5551110000', callback: true, items: [{ description: 'Callback request', qty: 1, unit: 0 }] } })).data;
  const admin = await login(call);
  assert.equal((await call('admin/records', { headers: admin })).data[0].next.action, 'Call the customer back');
  assert.equal((await call(`quotes/${cb.id}/remind`, { body: { token: cb.token } })).status, 409);
  await call(`admin/records/${cb.id}`, { headers: admin, body: { queue: 'delivery', status: 'completed' } });
  assert.ok((await call(`quotes/${cb.id}/remind`, { body: { token: cb.token } })).data.reminder);
});

const crm = { ADMIN_PASSWORD: 'a-long-test-password', INBOUND_SECRET: 'inbound-secret' };
function app2(extraEnv = {}, fetchImpl) {
  const store = memoryStore();
  return async (path, { body, method, headers, now = 1e12, ip = '1.1.1.1' } = {}) => {
    const req = new Request(`http://x/api/${path}`, { method: method || (body ? 'POST' : 'GET'), headers, body: body && JSON.stringify(body) });
    const res = await handle(req, { store, env: { ...crm, ...extraEnv }, now, ip, fetch: fetchImpl });
    return { status: res.status, data: await res.json() };
  };
}
const adminOf = async (call) => ({ authorization: `Bearer ${(await call('admin/login', { body: { password: crm.ADMIN_PASSWORD } })).data.token}` });

test('customer accounts see only their own requests, with tracker and invoice', async () => {
  const call = app2();
  const reg = await call('account/register', { body: { name: 'Asha', email: 'Asha@Example.com', password: 'longenough1' } });
  assert.equal(reg.status, 201);
  assert.equal((await call('account/register', { body: { name: 'A', email: 'asha@example.com', password: 'longenough1' } })).status, 409);
  assert.equal((await call('account/login', { body: { email: 'asha@example.com', password: 'wrong-password' } })).status, 401);
  const mine = { authorization: `Bearer ${reg.data.token}` };
  const other = { authorization: `Bearer ${(await call('account/register', { body: { name: 'Bo', email: 'bo@example.com', password: 'longenough2' } })).data.token}` };
  const q = (await call('quotes', { body: { ...person, email: 'asha@example.com' }, headers: mine })).data;
  await call('quotes', { body: { ...person, name: 'Stranger' } });
  assert.equal((await call('account/requests')).status, 401);
  let list = (await call('account/requests', { headers: mine })).data;
  assert.deepEqual([list.length, list[0].progress.phase, list[0].invoice], [1, 'draft', null]);
  assert.deepEqual((await call('account/requests', { headers: other })).data, []);
  assert.equal((await call('account/claim', { headers: other, body: { id: q.id, token: q.token } })).status, 409);
  const admin = await adminOf(call);
  await call(`admin/records/${q.id}`, { headers: admin, body: { status: 'invoiced', queue: 'delivery' } });
  list = (await call('account/requests', { headers: mine })).data;
  assert.deepEqual([list[0].progress.phase, list[0].invoice.status, list[0].invoice.balance], ['payment_due', 'due', list[0].quote.total]);
  const amount = list[0].quote.total;
  await call(`admin/records/${q.id}`, { headers: admin, body: { payment: { amount: amount / 2, method: 'cash' } } });
  assert.equal((await call('account/requests', { headers: mine })).data[0].invoice.balance, Math.round((amount - Math.round(amount / 2 * 100) / 100) * 100) / 100);
  await call(`admin/records/${q.id}`, { headers: admin, body: { payment: { amount: 9999 } } });
  list = (await call('account/requests', { headers: mine })).data;
  assert.deepEqual([list[0].progress.phase, list[0].invoice.status, list[0].invoice.balance], ['paid', 'paid', 0]);
  const claimed = (await call('account/claim', { headers: other, body: { id: (await call('quotes', { body: person })).data.id, token: 'nope' } }));
  assert.equal(claimed.status, 404);
  assert.ok(!JSON.stringify(list).includes('timeline'));
});

test('team assignment notifies the worker; email, SMS and calls are logged and sent through providers', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => { calls.push({ url: String(url), body: String(init?.body) }); return new Response('{}'); };
  const call = app2({ RESEND_API_KEY: 'r', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM: '+15550001111' }, fakeFetch);
  const admin = await adminOf(call);
  const worker = (await call('admin/team', { headers: admin, body: { name: 'Raj', role: 'worker', phone: '+15552223333', email: 'raj@x.co' } })).data;
  const finance = (await call('admin/team', { headers: admin, body: { name: 'Fin', role: 'finance' } })).data;
  assert.equal((await call('admin/team', { headers: admin, body: { name: 'X', role: 'boss' } })).status, 400);
  const created = (await call('admin/records', { headers: admin, body: { name: 'Cy', phone: '5557778888', email: 'cy@x.co', job: 'Fix tap', region: 'US', stage: 'delivery', items: [{ description: 'Tap', qty: 2, unit: 50 }] } })).data;
  assert.deepEqual([created.queue, created.quote.total], ['delivery', 108.25]);
  assert.equal((await call(`admin/records/${created.id}`, { headers: admin, body: { assign: { worker: finance.id } } })).status, 400);
  let rec = (await call(`admin/records/${created.id}`, { headers: admin, body: { assign: { worker: worker.id, finance: finance.id } } })).data;
  assert.deepEqual(rec.assignees, { worker: worker.id, finance: finance.id });
  assert.ok(calls.some((c) => c.url.includes('Messages.json') && c.body.includes('assigned')));
  rec = (await call(`admin/records/${created.id}`, { headers: admin, body: { contact: { channel: 'email', subject: 'Hello', text: 'We can come Tuesday' } } })).data;
  assert.ok(calls.some((c) => c.url.includes('resend') && c.body.includes('We can come Tuesday') && c.body.includes(created.id)));
  assert.equal(rec.messages.at(-1).dir, 'out');
  await call(`admin/records/${created.id}`, { headers: admin, body: { contact: { channel: 'call', agent: worker.id } } });
  assert.ok(calls.some((c) => c.url.includes('Calls.json') && c.body.includes('Twiml')));
  assert.equal((await call(`admin/records/${created.id}`, { headers: admin, body: { contact: { channel: 'call', agent: finance.id } } })).status, 400);
  rec = (await call(`admin/records/${created.id}`, { headers: admin, body: { status: 'scheduled' } })).data;
  assert.equal(rec.messages.at(-1).subject, 'Your visit is scheduled');
  rec = (await call(`admin/records/${created.id}`, { headers: admin, body: { items: [{ description: 'Tap', qty: 1, unit: 100 }] } })).data;
  assert.equal(rec.quote.subtotal, 100);
});

test('inbound email threads into the CRM and unknown senders become leads; providers are simulated without keys', async () => {
  const call = app2();
  const admin = await adminOf(call);
  assert.equal((await call('inbound/email?key=wrong', { body: { from: 'a@b.co', text: 'hi' } })).status, 401);
  const rec = (await call('admin/records', { headers: admin, body: { name: 'Cy', email: 'cy@x.co', job: 'Fix tap', items: [{ description: 'Tap', qty: 1, unit: 50 }] } })).data;
  const hit = await call('inbound/email?key=inbound-secret', { body: { From: 'Cy <CY@x.co>', Subject: `Re: [${rec.id}] question`, TextBody: 'Can you come at 9?' } });
  assert.equal(hit.data.id, rec.id);
  const stranger = await call('inbound/email?key=inbound-secret', { body: { from: 'New Person <new@x.co>', subject: 'Need help', text: 'My boiler is broken' } });
  const all = (await call('admin/records', { headers: admin })).data;
  assert.equal(all.length, 2);
  const lead = all.find((r) => r.id === stranger.data.id);
  assert.deepEqual([lead.queue, lead.source, lead.customer.name, lead.unread], ['lead', 'email', 'New Person', true]);
  assert.equal(all.find((r) => r.id === rec.id).messages[0].text, 'Can you come at 9?');
  const sent = (await call(`admin/records/${rec.id}`, { headers: admin, body: { contact: { channel: 'email', text: 'Yes' } } })).data;
  assert.equal(sent.messages.at(-1).status, 'simulated');
  assert.equal((await call(`admin/records/${rec.id}`, { headers: admin, body: { markRead: true } })).data.unread, false);
});

test('analytics report revenue, outstanding, funnel and workload in USD', async () => {
  const call = app2();
  const admin = await adminOf(call);
  const worker = (await call('admin/team', { headers: admin, body: { name: 'Raj', role: 'worker' } })).data;
  const mk = async (stage, extra) => (await call('admin/records', { headers: admin, body: { name: 'C', phone: '5550001111', job: 'Job', region: 'US', stage, items: [{ description: 'Work', qty: 1, unit: 100 }], ...extra } })).data;
  const lead = await mk('lead');
  const paid = await mk('delivery');
  const owing = await mk('delivery');
  await call(`admin/records/${paid.id}`, { headers: admin, body: { status: 'paid', assign: { worker: worker.id } } });
  await call(`admin/records/${owing.id}`, { headers: admin, body: { status: 'invoiced' } });
  const a = (await call('admin/analytics', { headers: admin })).data;
  assert.deepEqual([a.kpis.requests, a.kpis.openLeads, a.kpis.revenue, a.kpis.outstanding, a.kpis.avgJobValue], [3, 1, 108.25, 108.25, 108.25]);
  assert.deepEqual([a.team[0].name, a.team[0].done, a.team[0].revenue], ['Raj', 1, 108.25]);
  assert.equal(a.funnel.find(([k]) => k === 'Paid')[1], 1);
  assert.equal((await call('admin/analytics')).status, 401);
  assert.equal(lead.queue, 'lead');
});

// Calendar, phone agent, triage. BUSINESS_TZ=UTC and now=1e12 (Sunday 2001-09-09 01:46) make the first openings Monday 2001-09-10 at 09:00, 11:00, 13:00, 15:00.
function app3(extraEnv = {}, fetchImpl) {
  const store = memoryStore();
  const raw = (path, { body, form, method, headers, now = 1e12, ip = '1.1.1.1' } = {}) => handle(new Request(`http://x/api/${path}`, {
    method: method || (body || form ? 'POST' : 'GET'),
    headers: form ? { ...headers, 'content-type': 'application/x-www-form-urlencoded' } : headers,
    body: form ? new URLSearchParams(form).toString() : body && JSON.stringify(body)
  }), { store, env: { ...crm, BUSINESS_TZ: 'UTC', ...extraEnv }, now, ip, fetch: fetchImpl });
  const call = async (p, o) => { const res = await raw(p, o); return { status: res.status, data: await res.json() }; };
  return { raw, call };
}
const MON = '2001-09-10';

test('a field person is never double booked: the system assigns a free person, or proposes similar people and the next openings', async () => {
  const { raw, call } = app3();
  const admin = await adminOf(call);
  const hire = async (name, skills) => (await call('admin/team', { headers: admin, body: { name, role: 'worker', skills, phone: '+1555000' + name.length } })).data;
  const [ana, ben, cy] = [await hire('Ana', 'plumbing'), await hire('Benny', 'plumbing, hvac'), await hire('Cyrus', 'electrical')];
  const job = async (text) => (await call('admin/records', { headers: admin, body: { name: 'Cust', phone: '5551234567', email: 'c@x.co', job: text, stage: 'delivery', items: [{ description: 'Work', qty: 1, unit: 100 }] } })).data;
  const book = (id, body) => call(`admin/records/${id}`, { headers: admin, body });
  const [r1, r2, r3, r4] = [await job('kitchen sink leak'), await job('drain leak'), await job('replace pipe'), await job('fix a tap')];

  assert.equal((await book(r1.id, { assign: { worker: ana.id } })).status, 200);
  const first = await book(r1.id, { visit: { start: `${MON}T09:00` } });
  assert.deepEqual([first.status, first.data.visit.workerId, first.data.status], [200, ana.id, 'scheduled']);
  assert.ok(first.data.messages.some((m) => m.channel === 'email' && m.text.includes('/api/visit/')));

  // the same person at the same time: refused, with similar-skill people and the next openings
  await book(r2.id, { assign: { worker: ana.id } });
  const clash = await book(r2.id, { visit: { start: `${MON}T09:00` } });
  assert.equal(clash.status, 409);
  assert.match(clash.data.error, /Ana is already booked/);
  assert.deepEqual(clash.data.suggestions.workers.map((w) => w.name), ['Benny', 'Cyrus']);
  assert.deepEqual(clash.data.suggestions.slots.map((s) => s.start), [`${MON}T11:00`, `${MON}T13:00`, `${MON}T15:00`]);

  // assigning the busy person to an already booked visit is refused the same way
  await book(r3.id, { visit: { start: `${MON}T09:00` } });
  const r3rec = (await call('admin/records', { headers: admin })).data.find((r) => r.id === r3.id);
  assert.equal(r3rec.visit.workerId, ben.id); // auto-assigned: free, and the best skills match for "pipe"
  assert.equal((await book(r3.id, { assign: { worker: ana.id } })).status, 409);

  // the proposed person works
  assert.equal((await book(r2.id, { assign: { worker: cy.id } })).status, 200);
  assert.equal((await book(r2.id, { visit: { start: `${MON}T09:00` } })).status, 200);

  // everyone busy: no auto-assignment, the next openings are proposed
  const full = await book(r4.id, { visit: { start: `${MON}T09:00` } });
  assert.equal(full.status, 409);
  assert.equal(full.data.suggestions.slots[0].start, `${MON}T11:00`);
  assert.equal((await book(r4.id, { visit: { start: `${MON}T11:00` } })).status, 200);

  // invalid or out-of-hours times
  assert.equal((await book(r4.id, { visit: { start: `${MON}T03:00` } })).status, 409);
  assert.equal((await book(r4.id, { visit: { start: 'tomorrow' } })).status, 409);

  // cancelling frees the person
  await book(r1.id, { visit: null });
  const moved = await book(r4.id, { visit: { start: `${MON}T09:00` } }); // Cyrus and Benny still hold 09:00, Ana is free again
  assert.deepEqual([moved.status, moved.data.visit.workerId], [200, ana.id]);
  const av = (await call(`admin/availability?id=${r4.id}`, { headers: admin })).data;
  assert.equal(av.slots.find((s) => s.start === `${MON}T09:00`).freeWorkers.join(), ana.id);
  assert.equal(av.visits.length, 3);
});

test('the phone agent books a visit from the calendar, updates the CRM, confirms, and counts the call', async () => {
  const { raw, call } = app3();
  const admin = await adminOf(call);
  const ana = (await call('admin/team', { headers: admin, body: { name: 'Ana', role: 'worker', skills: 'plumbing', phone: '+15550001' } })).data;
  const say = async (path, form) => (await raw(`voice/${path}?key=inbound-secret`, { form: { CallSid: 'CA1', From: '+15551230000', ...form } })).text();
  assert.equal((await raw('voice/incoming', { form: { CallSid: 'CA1' } })).status, 403);
  assert.match(await say('incoming', {}), /your name/);
  assert.match(await say('step', { SpeechResult: 'my name is john smith' }), /What do you need help with/);
  assert.match(await say('step', { SpeechResult: 'my kitchen sink is leaking' }), /address/);
  const offer = await say('step', { SpeechResult: '12 Oak Street' });
  assert.match(offer, /first, Monday, September 10 at 9:00 AM/);
  assert.match(await say('step', { SpeechResult: 'first' }), /email/);
  assert.match(await say('step', { SpeechResult: 'john at example dot com' }), /booked for Monday, September 10 at 9:00 AM.*text message and by email/);
  await say('status', { CallDuration: '75' });

  const [rec] = (await call('admin/records', { headers: admin })).data;
  assert.deepEqual([rec.source, rec.customer.name, rec.customer.email, rec.address, rec.status, rec.visit.start, rec.visit.workerId], ['phone', 'John Smith', 'john@example.com', '12 Oak Street', 'scheduled', `${MON}T09:00`, ana.id]);
  assert.ok(rec.messages.some((m) => m.channel === 'sms' && m.text.includes('/api/visit/')));
  assert.ok(rec.messages.some((m) => m.channel === 'email'));
  assert.ok(rec.messages.some((m) => m.channel === 'call' && m.text.includes('Caller: my kitchen sink is leaking')));
  assert.ok(rec.timeline.some((e) => e.text.startsWith('Notified Ana')));

  // the confirmation's calendar link
  assert.equal((await raw(`visit/${rec.id}.ics?token=wrong`)).status, 404);
  const file = await raw(`visit/${rec.id}.ics?token=${rec.token}`);
  assert.match(file.headers.get('content-type'), /text\/calendar/);
  assert.match(await file.text(), /DTSTART;TZID=UTC:20010910T090000/);

  // the slot is gone for the next caller; a hang-up leaves a callback lead
  const next = await (await raw('voice/step?key=inbound-secret', { form: { CallSid: 'CA2', From: '+15559990000' } })).text();
  assert.match(next, /your name/);
  await raw('voice/step?key=inbound-secret', { form: { CallSid: 'CA2', From: '+15559990000', SpeechResult: 'Maria Lopez' } });
  assert.match(await (await raw('voice/step?key=inbound-secret', { form: { CallSid: 'CA2', From: '+15559990000', SpeechResult: 'no heating at all' } })).text(), /address/);
  assert.match(await (await raw('voice/step?key=inbound-secret', { form: { CallSid: 'CA2', From: '+15559990000', SpeechResult: '5 Elm Road' } })).text(), /first, Monday, September 10 at 11:00 AM/);
  await raw('voice/status?key=inbound-secret', { form: { CallSid: 'CA2', CallDuration: '30' } });
  const cb = (await call('admin/records', { headers: admin })).data.find((r) => r.customer.name === 'Maria Lopez');
  assert.deepEqual([cb.queue, cb.next.action], ['lead', 'Call the customer back']);

  const log = (await call('admin/calls', { headers: admin })).data;
  assert.deepEqual(log.calls.map((c) => c.outcome).sort(), ['booked', 'callback']);
  assert.equal(log.setup.voiceReady, true);
  const a = (await call('admin/analytics', { headers: admin })).data;
  assert.deepEqual([a.kpis.callsIn, a.kpis.callsBooked, a.kpis.callBookingRate, a.kpis.avgCallSeconds, a.kpis.visitsBooked], [2, 1, 50, 53, 1]);
  assert.deepEqual([a.calls.byAgent[0].name, a.calls.byAgent[0].inbound, a.team[0].visits], ['Maya (voice agent)', 2, 1]);
});

test('lead triage: spam is parked and excluded from the numbers, hot leads are flagged, managers can overrule, AI adds a second opinion', async () => {
  const { call } = app3();
  const admin = await adminOf(call);
  const items = [{ description: 'Work', qty: 1, unit: 100 }];
  const spam = (await call('intake', { body: { name: 'SEO Bot', email: 'x@mailinator.com', job: 'Buy cheap backlinks and casino traffic http://spam.example', items, submit: true, website: 'bot' } })).data;
  const hot = (await call('intake', { body: { name: 'Real Person', phone: '5551234567', job: 'Gas leak in the kitchen, smells strongly, emergency please come now', items, submit: true } })).data;
  let all = (await call('admin/records', { headers: admin })).data;
  const s = all.find((r) => r.id === spam.id), h = all.find((r) => r.id === hot.id);
  assert.deepEqual([s.spam, s.queue, s.status, s.triage.priority, s.messages.length], [true, 'exception', 'rejected', 'spam', 0]); // no confirmation to a spammer
  assert.deepEqual([h.triage.priority, h.triage.urgent, Boolean(h.spam)], ['hot', true, false]);
  let a = (await call('admin/analytics', { headers: admin })).data;
  assert.deepEqual([a.kpis.requests, a.kpis.spamBlocked, a.priority.hot, a.priority.spam], [1, 1, 1, 1]);

  // a manager's decision sticks, even after re-scoring
  const back = (await call(`admin/records/${spam.id}`, { headers: admin, body: { spam: false } })).data;
  assert.deepEqual([back.spam, back.queue, back.triage.manual], [false, 'delivery', true]);
  assert.equal((await call(`admin/records/${spam.id}`, { headers: admin, body: { triage: true } })).data.triage.priority, 'spam');
  assert.equal((await call(`admin/records/${hot.id}`, { headers: admin, body: { spam: true } })).data.queue, 'exception');
});

test('lead triage can use an AI model (Perplexity or any OpenAI-compatible endpoint) and survives it failing', async () => {
  const seen = [];
  const model = (out, ok = true) => async (url, init) => { seen.push({ url: String(url), auth: init.headers.authorization, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ choices: [{ message: { content: `Here: ${JSON.stringify(out)}` } }] }), { status: ok ? 200 : 500 }); };
  const intake = { name: 'Dana', phone: '5551234567', job: 'Please paint my living room walls', items: [{ description: 'Paint', qty: 1, unit: 300 }], submit: true };
  const verdict = { spam: true, spam_confidence: 95, score: 10, urgency: 'flexible', summary: 'Looks like a competitor probing prices', reasons: ['asks for prices only'] };

  const flagged = app3({ PERPLEXITY_API_KEY: 'pk' }, model(verdict));
  const id = (await flagged.call('intake', { body: intake })).data.id;
  const rec = (await flagged.call('admin/records', { headers: await adminOf(flagged.call) })).data.find((r) => r.id === id);
  assert.deepEqual([seen[0].url, seen[0].auth, seen[0].body.model, rec.triage.source, rec.spam], ['https://api.perplexity.ai/chat/completions', 'Bearer pk', 'sonar', 'ai', true]);
  assert.ok(!JSON.stringify(seen[0].body).includes('5551234567')); // the phone number is not sent to the model

  const custom = app3({ TRIAGE_API_URL: 'https://llm.example/v1/chat/completions', TRIAGE_MODEL: 'free-model' }, model({ ...verdict, spam: false, score: 90 }));
  await custom.call('intake', { body: intake });
  assert.deepEqual([seen[1].url, seen[1].body.model], ['https://llm.example/v1/chat/completions', 'free-model']);

  const down = app3({ PERPLEXITY_API_KEY: 'pk' }, model({}, false));
  const ok = await down.call('intake', { body: intake });
  assert.equal(ok.status, 201);
  assert.equal((await down.call('admin/records', { headers: await adminOf(down.call) })).data[0].triage.source, 'rules');
});

test('lead ranking separates hot, warm and cold leads', async () => {
  const { call } = app3();
  const admin = await adminOf(call);
  const mk = async (body) => (await call('intake', { body })).data.id;
  const warm = await mk({ name: 'Wendy', phone: '5551112222', email: 'w@x.co', job: 'Replace the bathroom tap and check the valve', items: [{ description: 'Tap', qty: 1, unit: 120 }], submit: true });
  const big = await mk({ name: 'Bigco', phone: '5553334444', email: 'b@x.co', job: 'Repaint all rooms of the office building', items: [{ description: 'Paint', qty: 1, unit: 2500 }], submit: true });
  const cold = await mk({ name: 'Col', email: 'c@x.co', job: 'maybe later', items: [{ description: 'Look', qty: 1, unit: 50 }] });
  const by = Object.fromEntries((await call('admin/records', { headers: admin })).data.map((r) => [r.id, r.triage.priority]));
  assert.deepEqual([by[warm], by[big], by[cold]], ['warm', 'hot', 'cold']);
});

test('workload by week, month and year: who picked up and worked how much', async () => {
  const { call } = app3();
  const admin = await adminOf(call);
  const hire = async (name) => (await call('admin/team', { headers: admin, body: { name, role: 'worker', skills: 'plumbing' } })).data;
  const [ana, ben] = [await hire('Ana'), await hire('Benny')];
  const job = async (text) => (await call('admin/records', { headers: admin, body: { name: 'Cust', phone: '5551234567', job: text, stage: 'delivery', items: [{ description: 'Work', qty: 1, unit: 100 }] } })).data;
  const act = (id, body) => call(`admin/records/${id}`, { headers: admin, body });
  const [a, b, c] = [await job('leak one'), await job('leak two'), await job('leak three')];
  await act(a.id, { assign: { worker: ana.id } }); await act(a.id, { visit: { start: `${MON}T09:00` } });
  await act(b.id, { assign: { worker: ana.id } }); await act(b.id, { visit: { start: `${MON}T11:00` } });
  await act(c.id, { assign: { worker: ben.id } }); await act(c.id, { visit: { start: `${MON}T09:00` } });
  await act(a.id, { queue: 'delivery', status: 'completed' });

  const get = async (q) => (await call(`admin/workload?${q}`, { headers: admin })).data;
  const wk = await get(`range=week&date=${MON}`);
  assert.deepEqual([wk.from, wk.to, wk.visits.length, wk.unassigned], ['2001-09-10', '2001-09-16', 3, 0]);
  const row = (w, name) => w.people.find((p) => p.name === name);
  assert.deepEqual([row(wk, 'Ana').picked, row(wk, 'Ana').visits, row(wk, 'Ana').done, row(wk, 'Benny').visits], [0, 2, 1, 1]); // picked up the week before, worked this week
  const now = await get('range=week'); // the current week (Sep 3 to 9): jobs were picked, nothing worked yet
  assert.deepEqual([now.visits.length, row(now, 'Ana').picked, row(now, 'Benny').picked, row(now, 'Ana').visits], [0, 2, 1, 0]);
  const mo = await get(`range=month&date=${MON}`), yr = await get(`range=year&date=${MON}`), next = await get('range=month&date=2001-10-15');
  assert.deepEqual([mo.from, mo.to, yr.from, yr.to, mo.visits.length, yr.visits.length, next.visits.length, row(next, 'Ana').visits], ['2001-09-01', '2001-09-30', '2001-01-01', '2001-12-31', 3, 3, 0, 0]);
  assert.equal((await get('range=bogus&date=2001-02-31')).range, 'week'); // bad input falls back
});

test('a booked visit is added to the field person\'s Cal.com calendar, moved, removed, and never blocks the booking', async () => {
  const seen = [];
  let fail = false;
  const cal = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url: String(url), auth: init.headers.authorization, ver: init.headers['cal-api-version'], body });
    if (fail) return new Response(JSON.stringify({ status: 'error', error: { message: 'No available users found' } }), { status: 400 });
    return new Response(JSON.stringify({ status: 'success', data: { uid: `bk${seen.length}` } }), { status: String(url).endsWith('/cancel') ? 200 : 201 });
  };
  const { call } = app3({ CAL_API_KEY: 'cal_key', BUSINESS_TZ: 'America/New_York' }, cal);
  const admin = await adminOf(call);
  const hire = async (name, extra = {}) => (await call('admin/team', { headers: admin, body: { name, role: 'worker', skills: 'plumbing', ...extra } })).data;
  const ana = await hire('Ana', { calUser: 'ana-fieldwork', calEvent: 'site-visit' }), ben = await hire('Benny');
  const rec = (await call('admin/records', { headers: admin, body: { name: 'Dana Cruz', phone: '5551234567', email: 'dana@x.co', address: '9 Pine Ave', job: 'drain leak', stage: 'delivery', items: [{ description: 'Work', qty: 1, unit: 100 }] } })).data;
  const act = async (body) => (await call(`admin/records/${rec.id}`, { headers: admin, body })).data;
  const note = (r, re) => r.timeline.filter((e) => e.type === 'calendar' && re.test(e.text)).length;

  await act({ assign: { worker: ana.id } });
  let r = await act({ visit: { start: `${MON}T09:00` } });
  assert.equal(seen.length, 1);
  assert.deepEqual([seen[0].url, seen[0].auth, seen[0].ver], ['https://api.cal.com/v2/bookings', 'Bearer cal_key', '2026-02-25']);
  assert.deepEqual([seen[0].body.start, seen[0].body.username, seen[0].body.eventTypeSlug, seen[0].body.attendee.name, seen[0].body.attendee.email, seen[0].body.attendee.timeZone, seen[0].body.metadata.quotehawk],
    [`${MON}T13:00:00.000Z`, 'ana-fieldwork', 'site-visit', 'Dana Cruz', 'dana@x.co', 'America/New_York', rec.id]); // 9:00 in New York (EDT) is 13:00 UTC
  assert.match(seen[0].body.bookingFieldsResponses.notes, /9 Pine Ave/);
  assert.deepEqual([r.cal.status, r.cal.uid, note(r, /added the visit to Ana's calendar \[synced\]/)], ['synced', 'bk1', 1]);

  r = await act({ markRead: true }); // nothing changed: no extra calls
  assert.equal(seen.length, 1);

  r = await act({ visit: { start: `${MON}T11:00` } }); // moved: old one removed, new one added
  assert.deepEqual(seen.slice(1).map((s) => s.url), ['https://api.cal.com/v2/bookings/bk1/cancel', 'https://api.cal.com/v2/bookings']);
  assert.deepEqual([seen[2].body.start, r.cal.uid], [`${MON}T15:00:00.000Z`, 'bk3']);

  r = await act({ assign: { worker: ben.id } }); // Benny has no Cal.com account: removed from Ana's, nothing added
  assert.deepEqual([seen.length, seen[3].url, r.cal], [4, 'https://api.cal.com/v2/bookings/bk3/cancel', undefined]);

  fail = true; // Cal.com refuses: the visit is still booked
  r = await act({ assign: { worker: ana.id } });
  assert.deepEqual([r.visit.status, r.visit.workerId, r.cal.status], ['booked', ana.id, 'failed']);
  assert.ok(r.timeline.some((e) => /Cal\.com answered 400: No available users found/.test(e.text)));

  fail = false;
  r = await act({ visit: null }); // cancelled: a failed sync has nothing to remove
  assert.deepEqual([r.visit.status, r.cal], ['cancelled', undefined]);

  // without a key it is simulated and nothing is sent
  const sim = app3({ BUSINESS_TZ: 'America/New_York' }, async () => { throw new Error('no network'); });
  const adm = await adminOf(sim.call);
  const a2 = (await sim.call('admin/team', { headers: adm, body: { name: 'Ana', role: 'worker', calUser: 'ana' } })).data;
  const j2 = (await sim.call('admin/records', { headers: adm, body: { name: 'Eve', phone: '5551234567', job: 'tap', stage: 'delivery', items: [{ description: 'Work', qty: 1, unit: 100 }] } })).data;
  await sim.call(`admin/records/${j2.id}`, { headers: adm, body: { assign: { worker: a2.id } } });
  const s2 = (await sim.call(`admin/records/${j2.id}`, { headers: adm, body: { visit: { start: `${MON}T09:00` } } })).data;
  assert.deepEqual([s2.cal.status, s2.timeline.some((e) => /\[simulated\]/.test(e.text) && e.type === 'calendar')], ['simulated', true]);
  assert.equal((await sim.call('admin/calls', { headers: adm })).data.setup.cal, false);
});

test('"have Maya call me": simulated it becomes a callback lead; with Twilio keys the phone agent rings the customer; abuse is limited', async () => {
  const { call } = app3({ PUBLIC_PHONE: '+1 555 000 1111', INBOUND_SECRET: 'sek' }, async () => { throw new Error('no network'); });
  assert.equal((await call('contact')).data.phone, '+1 555 000 1111');
  assert.equal((await call('call-me', { body: { phone: '12' } })).status, 400);
  assert.equal((await call('call-me', { body: { phone: '5551234567', website: 'spam.co' } })).data.status, 'queued'); // honeypot: nothing stored
  const admin = await adminOf(call);
  assert.equal((await call('admin/records', { headers: admin })).data.length, 0);
  assert.equal((await call('call-me', { body: { name: 'Zed', phone: '5551234567' } })).data.status, 'queued');
  assert.equal((await call('call-me', { body: { phone: '5551234567' }, ip: '9.9.9.9' })).status, 429); // same number again
  const lead = (await call('admin/records', { headers: admin })).data[0];
  assert.deepEqual([lead.customer.name, lead.job, lead.next.action], ['Zed', 'Asked Maya to call them', 'Call the customer back']);

  const sent = [];
  const live = app3({ INBOUND_SECRET: 'sek', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM: '+15550001111' }, async (url, init) => { sent.push({ url: String(url), body: String(init.body) }); return new Response('{"sid":"CA1"}', { status: 201 }); });
  assert.equal((await live.call('call-me', { body: { phone: '5551234567' } })).data.status, 'calling');
  assert.ok(sent[0].url.endsWith('/Calls.json'));
  const form = new URLSearchParams(sent[0].body);
  assert.deepEqual([form.get('To'), form.get('From')], ['+15551234567', '+15550001111']);
  assert.match(form.get('Url'), /\/api\/voice\/incoming\?key=sek$/);
  for (const n of [1, 2]) await live.call('call-me', { body: { phone: `555123456${n}` } });
  assert.equal((await live.call('call-me', { body: { phone: '5551234569' } })).status, 429); // 3 per IP per hour
});
