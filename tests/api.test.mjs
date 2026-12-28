import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, sendDueEmails } from '../lib/core.mjs';
import { memoryStore, tursoStore, sqliteStore, storeFor, storageInfo } from '../lib/store.mjs';
import { priceQuote, keywordDraft } from '../lib/pricing.mjs';
import { draftItems } from '../lib/ai.mjs';
import { sendSms } from '../lib/notify.mjs';

const env = { ADMIN_PASSWORD: 'a-long-test-password' };
function app() {
  const store = memoryStore();
  return async (path, { body, method, headers, now = 1e12, ip = '1.1.1.1' } = {}) => {
    const req = new Request(`http://x/api/${path}`, { method: method || (body ? 'POST' : 'GET'), headers, body: body && JSON.stringify(body) });
    const res = await handle(req, { store, env, now, ip });
    return { status: res.status, data: await res.json() };
  };
}
const person = { name: 'Asha', phone: '5551234567', email: 'asha@example.com', job: 'Kitchen sink leak, replace the valve', region: 'US' };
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
  const body = { name: 'Sam', phone: '5550000000', email: 'sam@example.com', job: 'Panel check', region: 'DE', items: [{ description: 'Inspection', qty: 2, unit: 50 }] };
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
  const cb = (await call('intake', { body: { name: 'Jo', phone: '5551110000', email: 'jo@example.com', callback: true, items: [{ description: 'Callback request', qty: 1, unit: 0 }] } })).data;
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

test('email is mandatory and the customer is acknowledged by email and by text or WhatsApp; day and time come from the calendar; addresses are suggested', async () => {
  const sent = [];
  const { call } = app3({ RESEND_API_KEY: 'rk', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_WHATSAPP_FROM: '+14155238886' }, async (url, init) => {
    if (String(url).includes('photon')) return new Response(JSON.stringify({ features: [{ properties: { housenumber: '12', street: 'Main Street', city: 'Brooklyn', state: 'New York', postcode: '11201', country: 'United States' } }, { properties: { name: 'Main Street Cafe', street: 'Main Street', city: 'Brooklyn' } }, { properties: { housenumber: '12', street: 'Main Street', city: 'Brooklyn', state: 'New York', postcode: '11201', country: 'United States' } }] }));
    sent.push({ url: String(url), body: String(init.body) }); return new Response('{}', { status: 200 });
  });
  const { email, ...noEmail } = person;
  assert.equal((await call('quotes', { body: noEmail })).status, 400);
  assert.equal((await call('quotes', { body: { ...person, email: 'not-an-email' } })).status, 400);
  assert.equal((await call('intake', { body: { name: 'Jo', phone: '5551110000', callback: true, items: [{ description: 'Callback request', qty: 1, unit: 0 }] } })).status, 400);

  const { slots } = (await call('slots')).data;
  assert.ok(slots.length > 0 && Object.keys(slots[0]).sort().join() === 'end,start');
  const q = (await call('quotes', { body: person })).data;
  sent.length = 0;
  await call(`quotes/${q.id}/submit`, { body: { token: q.token, slot: slots[0].start, address: '12 Main Street, Brooklyn' } });
  const mail = sent.find((m) => m.url.includes('resend')), text = sent.find((m) => m.url.includes('twilio'));
  assert.ok(mail && JSON.parse(mail.body).to[0] === 'asha@example.com' && JSON.parse(mail.body).text.includes('Preferred time:') && JSON.parse(mail.body).text.includes('12 Main Street'));
  const wa = new URLSearchParams(text.body);
  assert.deepEqual([wa.get('To'), wa.get('From')], ['whatsapp:+15551234567', 'whatsapp:+14155238886']);
  assert.ok(wa.get('Body').includes(q.id));
  const admin = await adminOf(call);
  const rec = (await call('admin/records', { headers: admin })).data.find((r) => r.id === q.id);
  assert.deepEqual([rec.preferredSlot, rec.preferred.includes(' at ')], [slots[0].start, true]);

  // a callback request is acknowledged too
  sent.length = 0;
  await call('intake', { body: { name: 'Jo', phone: '5551110000', email: 'jo@example.com', callback: true, items: [{ description: 'Callback request', qty: 1, unit: 0 }] } });
  assert.ok(sent.some((m) => m.url.includes('resend') && m.body.includes('We will call you back')) && sent.some((m) => m.url.includes('twilio')));

  // suggestions: de-duplicated, short queries return nothing, a broken provider returns nothing (typing by hand still works)
  const found = (await call('places?q=12%20main%20street')).data.results;
  assert.deepEqual(found, ['12 Main Street, Brooklyn, New York, 11201, United States', 'Main Street Cafe, Main Street, Brooklyn']);
  assert.deepEqual((await call('places?q=12')).data.results, []);
});

test('a quote made as a guest is found after registering: matched on email and phone, or looked up by quote number', async () => {
  const call = app2();
  const guest = (await call('quotes', { body: person })).data; // no account yet
  const other = (await call('quotes', { body: { ...person, name: 'Asha again', phone: '5559998888' } })).data; // same email, other phone
  const reg = await call('account/register', { body: { name: 'Asha', email: 'ASHA@example.com', phone: '(555) 123-4567', password: 'longenough1' } });
  assert.deepEqual([reg.status, reg.data.linked], [201, 1]);
  const mine = { authorization: `Bearer ${reg.data.token}` };
  assert.deepEqual((await call('account/requests', { headers: mine })).data.map((r) => r.id), [guest.id]);
  // the other quote has a different phone: not linked automatically. Number + contact must match; nothing is linked until it is added
  const find = (body, h = mine) => call('account/lookup', { headers: h, body });
  assert.equal((await find({ id: other.id, phone: '5550000000' })).status, 404); // wrong phone
  assert.equal((await find({ id: other.id, email: 'nobody@example.com' })).status, 404); // wrong email
  assert.equal((await find({ id: other.id, email: 'asha@example.com', phone: '5550000000' })).status, 404); // one wrong detail spoils the match
  assert.equal((await find({ id: 'QH-00000000', phone: '5559998888' })).status, 404);
  assert.equal((await find({ id: other.id })).status, 400); // a number alone proves nothing
  assert.equal((await find({ phone: '5559998888' })).status, 400); // without a number both email and phone are needed
  assert.equal((await call('account/lookup', { body: { id: other.id, phone: '5559998888' } })).status, 401);
  const preview = await find({ id: other.id.toLowerCase().replace('-', ' '), phone: '555-999-8888' }); // the phone alone is enough with the number
  assert.deepEqual([preview.status, preview.data.matches.map((x) => [x.id, x.mine])], [200, [[other.id, false]]]);
  assert.equal((await call('account/requests', { headers: mine })).data.length, 1); // previewing does not link
  const byContact = await find({ email: 'Asha@Example.com', phone: '(555) 999-8888' }); // email + phone finds it without the number
  assert.deepEqual(byContact.data.matches.map((x) => x.id), [other.id]);
  assert.deepEqual((await find({ id: other.id, email: 'asha@example.com', phone: '5559998888', add: true })).data, { added: 1 });
  assert.equal((await call('account/requests', { headers: mine })).data.length, 2);
  assert.equal((await find({ id: other.id, phone: '5559998888' })).data.matches[0].mine, true);
  // a quote made with other contact details can be added to the profile by its own number + contact
  const elsewhere = (await call('quotes', { body: { ...person, email: 'office@acme.test', phone: '5557770000' } })).data;
  assert.equal((await find({ id: elsewhere.id, email: 'office@acme.test' })).status, 200);
  assert.deepEqual((await find({ id: elsewhere.id, email: 'office@acme.test', add: true })).data, { added: 1 });
  assert.equal((await call('account/requests', { headers: mine })).data.length, 3);
  // another account cannot take a request that is already linked
  const rival = await call('account/register', { body: { name: 'Rival', email: 'rival@example.com', phone: '5551110000', password: 'longenough4' } });
  assert.equal((await find({ id: elsewhere.id, email: 'office@acme.test' }, { authorization: `Bearer ${rival.data.token}` })).status, 409);
  // a stranger with the same email but a different phone sees nothing, and an old account can sign in and adopt too
  const stranger = await call('account/register', { body: { name: 'Eve', email: 'eve@example.com', phone: '5551234567', password: 'longenough3' } });
  assert.equal(stranger.data.linked, 0);
  // new guest quotes after registering join the account straight away
  const later = (await call('quotes', { body: person })).data;
  assert.ok((await call('account/requests', { headers: mine })).data.some((r) => r.id === later.id));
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
  assert.deepEqual(Object.keys(rec.assignedBy), ['worker', 'finance']); // who made each assignment is recorded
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
  return { raw, call, store };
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

test('the phone agent can hold a natural conversation with an AI model, only books real slots, falls back to fixed questions, and speaks with the shared TTS voice', async () => {
  const seen = [], replies = [
    { say: 'Oh no, a leaking sink. May I have your name?', job: 'kitchen sink leaking' },
    { say: 'Thanks John. What is the address?', name: 'john smith' },
    { say: 'Would Monday at nine or eleven suit you?', address: '12 Oak Street' },
    { say: 'Lovely. What is your email?', slot: 99 }, // not a real opening: ignored
    { say: 'Monday at nine then. And your email?', slot: 1 },
    { say: 'I have john at example dot com. Is that right?', email: 'john@example.com' },
    { say: 'Wonderful.', ready: true }
  ];
  const f = async (url, init) => {
    const u = String(url);
    if (u === 'https://tts.example/speech') { seen.push({ tts: JSON.parse(init.body), auth: init.headers.authorization }); return new Response(Buffer.from('mp3')); }
    seen.push({ body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] }));
  };
  const { raw, call } = app3({ INBOUND_SECRET: 'inbound-secret', TRIAGE_API_URL: 'https://llm.example/v1/chat', TRIAGE_MODEL: 'm', TTS_API_KEY: 'tk', TTS_API_URL: 'https://tts.example/speech' }, f);
  const admin = await adminOf(call);
  await call('admin/team', { headers: admin, body: { name: 'Ana', role: 'worker', skills: 'plumbing', phone: '+15550001' } });
  const step = async (said) => (await raw('voice/step?key=inbound-secret', { form: { CallSid: 'CA9', From: '+15551230000', SpeechResult: said } })).text();
  const played = (xml) => decodeURIComponent(/text=([^&]+)&amp;sig/.exec(xml)[1]);

  const hello = await (await raw('voice/incoming?key=inbound-secret', { form: { CallSid: 'CA9', From: '+15551230000' } })).text();
  assert.match(played(hello), /This is Maya\. How can I help/);
  assert.match(hello, /<Play>http:\/\/x\/api\/tts\?text=/);
  assert.equal(played(await step('my kitchen sink is leaking')), 'Oh no, a leaking sink. May I have your name?');
  await step('john smith'); await step('12 Oak Street');
  await step('the first'); await step('nine');
  const sys = seen.filter((c) => c.body).at(-1).body.messages;
  assert.match(sys[0].content, /1\. Monday, September 10 at 9:00 AM/);
  assert.deepEqual(sys.filter((m) => m.role === 'user').map((m) => m.content).slice(0, 2), ['my kitchen sink is leaking', 'john smith']);
  await step('john at example dot com');
  assert.equal((await call('admin/records', { headers: admin })).data.length, 0); // nothing booked until the caller agreed
  assert.match(played(await step('yes that is right')), /booked for Monday, September 10 at 9:00 AM.*by email/);
  const [rec] = (await call('admin/records', { headers: admin })).data;
  assert.deepEqual([rec.source, rec.customer.name, rec.customer.email, rec.address, rec.visit.start], ['phone', 'John Smith', 'john@example.com', '12 Oak Street', `${MON}T09:00`]);
  assert.ok(rec.messages.some((m) => m.channel === 'email') && rec.messages.some((m) => m.channel === 'call' && m.text.includes('Maya: Oh no')));

  // the website asks for the same voice; a signed link (the phone) and a plain request both work
  const sig = /sig=(\w+)/.exec(hello)[1];
  const audio = await raw(`tts?text=${encodeURIComponent(played(hello))}&sig=${sig}`);
  assert.deepEqual([audio.status, audio.headers.get('content-type')], [200, 'audio/mpeg']);
  assert.deepEqual([seen.at(-1).tts.voice, seen.at(-1).auth], ['coral', 'Bearer tk']);
  assert.equal((await raw('tts?text=Hello%20there')).status, 200);
  assert.equal((await call('contact')).data.tts, true);
  assert.equal((await app3().raw('tts?text=Hello')).status, 404);

  // the phone agent can have its own model, separate from lead triage
  const own = []; const mine = app3({ INBOUND_SECRET: 'inbound-secret', VOICE_API_URL: 'https://voice.example/chat', VOICE_API_KEY: 'vk', VOICE_MODEL: 'openai/gpt-oss-20b' }, async (url, init) => { own.push({ url: String(url), auth: init.headers.authorization, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ choices: [{ message: { content: '{"say":"Hi there"}' } }] })); });
  await mine.raw('voice/incoming?key=inbound-secret', { form: { CallSid: 'CC1', From: '+15550000001' } });
  await mine.raw('voice/step?key=inbound-secret', { form: { CallSid: 'CC1', From: '+15550000001', SpeechResult: 'hello' } });
  assert.deepEqual([own[0].url, own[0].auth, own[0].body.model, own[0].body.reasoning_effort], ['https://voice.example/chat', 'Bearer vk', 'openai/gpt-oss-20b', 'low']);

  // the model is down: the caller is walked through the usual questions instead
  const down = app3({ INBOUND_SECRET: 'inbound-secret', TRIAGE_API_URL: 'https://llm.example/v1/chat' }, async () => { throw new Error('no network'); });
  await down.raw('voice/incoming?key=inbound-secret', { form: { CallSid: 'CB1', From: '+15550000000' } });
  assert.match(await (await down.raw('voice/step?key=inbound-secret', { form: { CallSid: 'CB1', From: '+15550000000', SpeechResult: 'hello' } })).text(), /your name/);
});

test('email can go through Brevo (any recipient, one verified sender) instead of Resend', async () => {
  const sent = [];
  const brevo = app3({ BREVO_API_KEY: 'bk', MAIL_FROM: 'QuoteHawk <owner@example.com>', REPLY_TO: 'help@example.com' }, async (url, init) => { sent.push({ url: String(url), key: init.headers['api-key'], body: JSON.parse(init.body) }); return new Response('{"messageId":"1"}', { status: 201 }); });
  const owner = await adminOf(brevo.call);
  const made = await brevo.call('admin/users', { headers: owner, body: { name: 'Demo Judge', email: 'judge@other.org', level: 'viewer' } });
  assert.deepEqual([made.status, made.data.notified, made.data.tempPassword], [201, 'sent', undefined]);
  assert.deepEqual([sent[0].url, sent[0].key, sent[0].body.sender, sent[0].body.to, sent[0].body.replyTo], ['https://api.brevo.com/v3/smtp/email', 'bk', { name: 'QuoteHawk', email: 'owner@example.com' }, [{ email: 'judge@other.org' }], { email: 'help@example.com' }]);
  assert.match(sent[0].body.htmlContent, /temporary password/);
  // without a verified sender the password is handed to the admin instead
  const bare = app3({ BREVO_API_KEY: 'bk' }, async () => new Response('{}', { status: 201 }));
  const r = (await bare.call('admin/users', { headers: await adminOf(bare.call), body: { name: 'B', email: 'b@other.org', level: 'viewer' } })).data;
  assert.deepEqual([r.notified, typeof r.tempPassword], ['failed', 'string']);
});

test('customers are emailed automatically at every step, including time-based ones sent by the daily job', async () => {
  const sent = [], day = 86400000, f = async (url, init) => { if (String(url).includes('resend')) sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  const { call, store } = app3({ RESEND_API_KEY: 'rk' }, f), env = { ...crm, BUSINESS_TZ: 'UTC', RESEND_API_KEY: 'rk' };
  const admin = await adminOf(call), at = (n) => 1e12 + n * day;
  const subjectTo = (to) => sent.filter((m) => m.to[0] === to).map((m) => m.subject.replace(/ \[QH-[A-F0-9]+\]$/, ''));
  await call('admin/team', { headers: admin, body: { name: 'Ana', role: 'worker', skills: 'plumbing', phone: '+15550001' } });
  const { slots } = (await call('slots')).data;
  const make = async (email, submit = true) => { const q = (await call('quotes', { body: { ...person, email } })).data; if (submit) await call(`quotes/${q.id}/submit`, { body: { token: q.token, slot: slots[0].start, address: '1 Main Street' } }); return q; };
  const edit = (id, body) => call(`admin/records/${id}`, { headers: admin, body });

  // a new account is welcomed
  await call('account/register', { body: { name: 'Wendy Wu', email: 'wendy@example.com', password: 'a-long-password-1' } });
  assert.deepEqual(subjectTo('wendy@example.com'), ['Welcome to QuoteHawk']);

  // a quote left unsent for a day is followed up, once
  const g = await make('g@example.com', false);
  assert.deepEqual([(await sendDueEmails(store, env, f, at(0))).quote, (await sendDueEmails(store, env, f, at(1.5))).quote, (await sendDueEmails(store, env, f, at(2))).quote], [0, 1, 0]);
  assert.equal(subjectTo('g@example.com').at(-1), 'Your quote is waiting');

  // confirmed, visit booked, visit cancelled
  const a = await make('a@example.com');
  await edit(a.id, { queue: 'delivery', status: 'confirmed' });
  await edit(a.id, { visit: { start: `${MON}T09:00` } });
  await edit(a.id, { visit: null });
  assert.deepEqual(subjectTo('a@example.com'), ['We received your request', 'Your request is confirmed', 'Your visit is booked', 'Your visit was cancelled']);

  // the day before a visit: a reminder, once
  const b = await make('b@example.com');
  await edit(b.id, { visit: { start: `${MON}T11:00` } });
  assert.deepEqual((await sendDueEmails(store, env, f, at(0))).visit, 1);
  assert.deepEqual((await sendDueEmails(store, env, f, at(0))).visit, 0);
  assert.equal(subjectTo('b@example.com').at(-1), 'Reminder: your visit');

  // an unpaid invoice: chased weekly, three times at most
  const c = await make('c@example.com');
  await edit(c.id, { queue: 'delivery', status: 'invoiced' });
  const chased = async (n) => (await sendDueEmails(store, env, f, at(n))).payment;
  assert.deepEqual([await chased(3), await chased(8), await chased(9), await chased(16), await chased(24), await chased(40)], [0, 1, 0, 1, 1, 0]);

  // paid: a review request the next day, once
  const d = await make('d@example.com');
  await edit(d.id, { queue: 'delivery', status: 'paid' });
  assert.deepEqual([(await sendDueEmails(store, env, f, at(0))).review, (await sendDueEmails(store, env, f, at(2))).review, (await sendDueEmails(store, env, f, at(3))).review], [0, 1, 0]);

  // a maintenance reminder the customer asked for after a finished job
  const e = await make('e@example.com');
  await edit(e.id, { queue: 'delivery', status: 'completed' });
  await call(`quotes/${e.id}/remind`, { body: { token: e.token } });
  assert.deepEqual([(await sendDueEmails(store, env, f, at(100))).maintenance, (await sendDueEmails(store, env, f, at(200))).maintenance, (await sendDueEmails(store, env, f, at(201))).maintenance], [0, 1, 0]);
  assert.equal(subjectTo('e@example.com').at(-1), 'Time for your maintenance check');
  assert.deepEqual(await sendDueEmails(store, env, f, at(401)), { visit: 0, payment: 0, maintenance: 0, review: 0, quote: 0 });
});

test('lead triage: spam is parked and excluded from the numbers, hot leads are flagged, managers can overrule, AI adds a second opinion', async () => {
  const { call } = app3();
  const admin = await adminOf(call);
  const items = [{ description: 'Work', qty: 1, unit: 100 }];
  const spam = (await call('intake', { body: { name: 'SEO Bot', email: 'x@mailinator.com', job: 'Buy cheap backlinks and casino traffic http://spam.example', items, submit: true, website: 'bot' } })).data;
  const hot = (await call('intake', { body: { name: 'Real Person', phone: '5551234567', email: 'real@example.com', job: 'Gas leak in the kitchen, smells strongly, emergency please come now', items, submit: true } })).data;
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
  const intake = { name: 'Dana', phone: '5551234567', email: 'dana@example.com', job: 'Please paint my living room walls', items: [{ description: 'Paint', qty: 1, unit: 300 }], submit: true };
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

test('field people have profiles: expertise, work area, years with QuoteHawk, stars and the reviews on their jobs; sample people load and unload', async () => {
  const { call } = app3();
  const admin = await adminOf(call);
  const ana = (await call('admin/team', { headers: admin, body: { name: 'Ana', role: 'worker', skills: 'plumbing', area: 'Brooklyn', bio: 'Plumber', since: '1998-09-09' } })).data;
  const ben = (await call('admin/team', { headers: admin, body: { name: 'Ben', role: 'worker', since: 'bad' } })).data;
  assert.deepEqual([ana.area, ana.since, ben.since], ['Brooklyn', '1998-09-09', '2001-09-09']); // a missing or bad start date means today
  const prof = async () => (await call('admin/team/profiles', { headers: admin })).data;
  let [a] = await prof();
  assert.deepEqual([a.months, a.rating, a.count, a.jobs], [36, 0, 0, 0]); // three years with us, no reviews yet
  const q = (await call('quotes', { body: person })).data;
  await call(`admin/records/${q.id}`, { headers: admin, body: { assign: { worker: ana.id } } });
  await call(`admin/records/${q.id}`, { headers: admin, body: { queue: 'delivery', status: 'paid' } });
  await call(`quotes/${q.id}/review`, { body: { token: q.token, rating: 4, text: 'Tidy and on time', consent: false } }); // private reviews count too
  [a] = await prof();
  assert.deepEqual([a.jobs, a.done, a.rating, a.count, a.dist, a.reviews[0].text, a.reviews[0].published, a.reviews[0].sample], [1, 1, 4, 1, [0, 1, 0, 0, 0], 'Tidy and on time', false, undefined]);
  assert.equal((await prof()).find((p) => p.id === ben.id).count, 0); // someone else's job is not theirs
  assert.equal((await call('admin/team/profiles')).status, 401);

  assert.equal((await call('admin/team/demo', { headers: admin, method: 'POST' })).data.added, 5);
  assert.equal((await call('admin/team/demo', { headers: admin, method: 'POST' })).data.added, 0); // only once
  const all = await prof(), demo = all.filter((p) => p.demo);
  assert.equal(demo.length, 5);
  assert.ok(demo.every((p) => p.role === 'worker' && p.skills && p.area && p.bio && p.months > 0 && p.count > 0 && p.rating >= 4 && p.reviews.every((r) => r.sample && r.text) && p.sample === undefined));
  assert.ok(demo.some((p) => p.months >= 60)); // someone who has been with us 5+ years
  assert.equal((await call('admin/team/demo', { headers: admin, method: 'DELETE' })).status, 200);
  assert.deepEqual((await prof()).map((p) => p.name), ['Ana', 'Ben']);
});

test('CRM users: an admin onboards people by email, each level has its own access, the owner stays the only superadmin, and user analytics are admin-only', async () => {
  const { call } = app3({ RESEND_API_KEY: 'r' }, async () => new Response('{}', { status: 200 }));
  const owner = await adminOf(call);
  const as = (token) => ({ authorization: `Bearer ${token}` });

  // the owner is the superadmin and can make an admin; the invite goes out by email (so no password is shown)
  assert.deepEqual((await call('admin/me', { headers: owner })).data.level, 'superadmin');
  assert.equal((await call('admin/users', { headers: owner, body: { name: 'X', email: 'x@co.com', level: 'superadmin' } })).status, 400); // nobody else can be superadmin
  const made = await call('admin/users', { headers: owner, body: { name: 'Alice Admin', email: 'alice@co.com', level: 'admin' } });
  assert.deepEqual([made.status, made.data.notified, made.data.tempPassword], [201, 'sent', undefined]);
  assert.equal((await call('admin/users', { headers: owner, body: { name: 'Dup', email: 'ALICE@co.com', level: 'agent' } })).status, 409);

  // without an email provider the temporary password is handed to the admin instead
  let n = 0; // each sign-in comes from its own address so the login limit does not interfere
  const sim = app3({}, async () => { throw new Error('no network'); });
  const simOwner = await adminOf(sim.call);
  const temp = (await sim.call('admin/users', { headers: simOwner, body: { name: 'Sim', email: 'sim@co.com', level: 'agent' } })).data;
  assert.deepEqual([temp.notified, typeof temp.tempPassword], ['simulated', 'string']);

  // the invited person must set their own password before anything else
  const reset = (await call('admin/users', { headers: owner })).data.users.find((u) => u.email === 'alice@co.com');
  assert.equal(reset.pass, undefined);
  const aliceTemp = (await call(`admin/users/${reset.id}`, { headers: owner, body: { reset: true } }));
  assert.equal(aliceTemp.data.tempPassword, undefined); // emailed, not shown
  // the rest uses the simulated server, where the temporary password is shown to the admin
  const a = (await sim.call('admin/users', { headers: simOwner, body: { name: 'Alice Admin', email: 'alice@co.com', level: 'admin' } })).data;
  let alice = await sim.call('admin/login', { ip: `10.0.0.${++n}`, body: { email: 'alice@co.com', password: a.tempPassword } });
  assert.deepEqual([alice.status, alice.data.level, alice.data.mustChange], [200, 'admin', true]);
  let h = as(alice.data.token);
  assert.equal((await sim.call('admin/records', { headers: h })).status, 403); // blocked until the password is changed
  assert.equal((await sim.call('admin/password', { headers: h, body: { current: 'wrong', password: 'a-new-password-1' } })).status, 401);
  assert.equal((await sim.call('admin/password', { headers: h, body: { current: a.tempPassword, password: 'short' } })).status, 400);
  const changed = await sim.call('admin/password', { headers: h, body: { current: a.tempPassword, password: 'a-new-password-1' } });
  assert.equal(changed.status, 200);
  assert.equal((await sim.call('admin/records', { headers: h })).status, 401); // the old session ended
  h = as(changed.data.token);
  assert.equal((await sim.call('admin/records', { headers: h })).status, 200);
  assert.equal((await sim.call('admin/login', { ip: `10.0.0.${++n}`, body: { email: 'alice@co.com', password: a.tempPassword } })).status, 401);

  // admins manage the other levels but cannot make admins or touch them, and not themselves
  const mk = async (name, level) => { const r = (await sim.call('admin/users', { headers: h, body: { name, email: `${name.toLowerCase()}@co.com`, level } })); return r; };
  assert.equal((await mk('Boss', 'admin')).status, 403);
  const mgr = (await mk('Mona', 'manager')).data, agent = (await mk('Agnes', 'agent')).data, viewer = (await mk('Vic', 'viewer')).data, fin = (await mk('Finn', 'finance')).data;
  const tok = async (u) => { const l = (await sim.call('admin/login', { ip: `10.0.0.${++n}`, body: { email: u.user.email, password: u.tempPassword } })).data; const c = await sim.call('admin/password', { headers: as(l.token), body: { current: u.tempPassword, password: 'my-own-password-1' } }); return as(c.data.token); };
  const [hm, hg, hv, hf] = [await tok(mgr), await tok(agent), await tok(viewer), await tok(fin)];
  const me = (await sim.call('admin/users', { headers: h })).data.users;
  assert.equal((await sim.call(`admin/users/${me.find((u) => u.name === 'Alice Admin').id}`, { headers: h, body: { level: 'viewer' } })).status, 400); // not themselves

  // each level can do different things
  const team = (hd) => sim.call('admin/team', { headers: hd, body: { name: 'T', role: 'worker' } });
  const newRec = (hd) => sim.call('admin/records', { headers: hd, body: { name: 'Cy', phone: '5551234567', job: 'tap', stage: 'lead', items: [{ description: 'Work', qty: 1, unit: 10 }] } });
  assert.deepEqual([(await team(hm)).status, (await team(hg)).status, (await team(hv)).status, (await team(hf)).status], [201, 403, 403, 403]);
  assert.deepEqual([(await newRec(hg)).status, (await newRec(hf)).status, (await newRec(hv)).status], [201, 201, 403]); // view only cannot change anything
  assert.equal((await sim.call('admin/records', { headers: hv })).status, 200); // but can look
  assert.deepEqual([(await sim.call('admin/users', { headers: hm })).status, (await sim.call('admin/users', { headers: hg })).status], [403, 403]); // only admins see users and their analytics
  assert.deepEqual((await sim.call('admin/me', { headers: hg })).data.nav.includes('reports'), false);
  assert.deepEqual((await sim.call('admin/me', { headers: hm })).data.nav.includes('users'), false);

  // change level, turn off (ends their session), reset, remove
  const agentRow = (await sim.call('admin/users', { headers: h })).data.users.find((u) => u.name === 'Agnes');
  assert.equal((await sim.call(`admin/users/${agentRow.id}`, { headers: h, body: { level: 'viewer' } })).data.user.level, 'viewer');
  assert.equal((await newRec(hg)).status, 403); // the new level applies at once
  await sim.call(`admin/users/${agentRow.id}`, { headers: h, body: { active: false } });
  assert.equal((await sim.call('admin/records', { headers: hg })).status, 401);
  assert.equal((await sim.call('admin/login', { ip: `10.0.0.${++n}`, body: { email: 'agnes@co.com', password: 'my-own-password-1' } })).status, 401);
  const back = (await sim.call(`admin/users/${agentRow.id}`, { headers: h, body: { active: true, reset: true } })).data;
  assert.equal((await sim.call('admin/login', { ip: `10.0.0.${++n}`, body: { email: 'agnes@co.com', password: back.tempPassword } })).data.mustChange, true);

  // analytics for admins: who signed in, how much they did
  const an = (await sim.call('admin/users', { headers: h })).data;
  const mona = an.users.find((u) => u.name === 'Mona');
  assert.deepEqual([mona.logins, mona.actions >= 1, mona.status, an.analytics.summary.total, an.analytics.summary.byLevel.admin, an.analytics.feed.length > 0], [1, true, 'active', 6, 1, true]);
  assert.ok(an.analytics.summary.invited >= 1 && an.analytics.summary.actions7 >= 2);
  assert.equal((await sim.call(`admin/users/${agentRow.id}`, { headers: h, method: 'DELETE' })).status, 200);
  assert.equal((await sim.call('admin/users', { headers: h })).data.users.some((u) => u.name === 'Agnes'), false);
  assert.equal((await sim.call(`admin/users/${me.find((u) => u.name === 'Alice Admin').id}`, { headers: hm, method: 'DELETE' })).status, 403);
});

test('a field technician has a photo, and the customer is told who is coming, with the photo, for their safety', async () => {
  const sent = [];
  const { raw, call } = app3({ RESEND_API_KEY: 'rk', PUBLIC_PHONE: '555-0100' }, async (url, init) => { sent.push({ url: String(url), body: String(init?.body || '') }); return new Response('{}', { status: 200 }); });
  const admin = await adminOf(call);
  const ana = (await call('admin/team', { headers: admin, body: { name: 'Ana Rodriguez', role: 'worker', skills: 'plumbing', area: 'Brooklyn' } })).data;
  const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3, 4]).toString('base64')}`;
  assert.equal((await call(`admin/team/${ana.id}/photo`, { headers: admin, body: { image: 'data:text/html;base64,PGI+' } })).status, 400);
  assert.equal((await call(`admin/team/${ana.id}/photo`, { headers: admin, body: { image: `data:image/jpeg;base64,${Buffer.from('not an image').toString('base64')}` } })).status, 400);
  assert.equal((await call(`admin/team/${ana.id}/photo`, { body: { image: jpeg } })).status, 401);
  assert.equal((await call(`admin/team/${ana.id}/photo`, { headers: admin, body: { image: jpeg } })).status, 200);
  const pic = await raw(`team/photo/${ana.id}`); // public, so the email client can load it
  assert.deepEqual([pic.status, pic.headers.get('content-type'), (await pic.arrayBuffer()).byteLength], [200, 'image/jpeg', 8]);
  assert.equal((await call('admin/team', { headers: admin })).data[0].photo, true);

  const rec = (await call('admin/records', { headers: admin, body: { name: 'Cust', phone: '5551234567', email: 'c@x.co', job: 'kitchen sink leak', stage: 'delivery', items: [{ description: 'Work', qty: 1, unit: 100 }] } })).data;
  await call(`admin/records/${rec.id}`, { headers: admin, body: { assign: { worker: ana.id } } });
  sent.length = 0;
  await call(`admin/records/${rec.id}`, { headers: admin, body: { visit: { start: `${MON}T09:00` } } });
  const mail = JSON.parse(sent.find((m) => m.url.includes('resend') && m.body.includes('Your visit is booked')).body);
  assert.match(mail.html, new RegExp(`<img src="http://x/api/team/photo/${ana.id}\\?v=\\d+"`));
  assert.ok(mail.html.includes('Ana Rodriguez') && mail.html.includes('Field Technician') && mail.html.includes('555-0100'));
  assert.ok(mail.text.includes('Your technician: Ana Rodriguez') && mail.text.includes('do not let them in'));
  assert.ok(mail.html.includes('QUOTE<span') && mail.html.includes('Track your request') && mail.html.includes(`Reference ${rec.id}`)); // the website's branded layout

  // a different person is assigned after booking: the customer is told who now comes
  const ben = (await call('admin/team', { headers: admin, body: { name: 'Ben Carter', role: 'worker', skills: 'hvac' } })).data;
  sent.length = 0;
  await call(`admin/records/${rec.id}`, { headers: admin, body: { assign: { worker: ben.id } } });
  assert.ok(sent.some((m) => m.url.includes('resend') && m.body.includes('Ben Carter') && m.body.includes('Your technician')));

  assert.equal((await call(`admin/team/${ana.id}/photo`, { headers: admin, method: 'DELETE' })).status, 200);
  assert.equal((await raw(`team/photo/${ana.id}`)).status, 404);
});

test('every email uses the branded layout: quote request, owner alert, technician and CRM invite; user text is escaped', async () => {
  const sent = [];
  const { call } = app3({ RESEND_API_KEY: 'rk', NOTIFY_EMAIL: 'owner@x.co', BUSINESS_NAME: 'Acme Fix' }, async (url, init) => { sent.push(JSON.parse(String(init.body))); return new Response('{}', { status: 200 }); });
  const admin = await adminOf(call);
  const q = (await call('quotes', { body: { name: 'Eve <script>alert(1)</script>', phone: '5551234567', email: 'eve@x.co', job: 'Kitchen sink leak, replace the valve', region: 'US' } })).data;
  await call(`quotes/${q.id}/submit`, { body: { token: q.token, items: [{ code: 'valve', qty: 1 }] } });
  const to = (addr) => sent.filter((m) => m.to[0] === addr);
  const confirm = to('eve@x.co').find((m) => m.subject.startsWith('We received your request')), alert = to('owner@x.co')[0];
  for (const m of [confirm, alert]) assert.ok(m.html.startsWith('<!doctype html>') && m.html.includes('QUOTE<span') && m.text, m.subject);
  assert.ok(confirm.html.includes(`/account/#claim=${q.id}.`) && confirm.html.includes('Acme Fix') && !confirm.html.includes('<script>'));
  assert.ok(alert.html.includes('Open the CRM') && alert.html.includes('Eve &lt;script&gt;'));
  const ana = (await call('admin/team', { headers: admin, body: { name: 'Ana', role: 'worker', email: 'ana@x.co' } })).data;
  sent.length = 0;
  await call(`admin/records/${q.id}`, { headers: admin, body: { assign: { worker: ana.id } } });
  assert.ok(to('ana@x.co')[0].html.includes('QUOTE<span'));
  sent.length = 0;
  await call('admin/users', { headers: admin, body: { name: 'Sam', email: 'sam@x.co', level: 'admin' } });
  assert.ok(to('sam@x.co')[0].html.includes('temporary password') && to('sam@x.co')[0].html.includes('Open the CRM'));
});

test('texts go out on WhatsApp when TWILIO_WHATSAPP_FROM is set (free Twilio sandbox), otherwise SMS', async () => {
  const sent = [], f = async (url, init) => { sent.push(new URLSearchParams(String(init.body))); return new Response('{}', { status: 201 }); };
  const keys = { TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't' };
  assert.deepEqual(await sendSms({ ...keys, TWILIO_WHATSAPP_FROM: '+14155238886' }, { to: '(555) 123-4567', text: 'hi' }, f), { status: 'sent' });
  assert.deepEqual([sent[0].get('To'), sent[0].get('From')], ['whatsapp:+15551234567', 'whatsapp:+14155238886']);
  await sendSms({ ...keys, TWILIO_FROM: '+15550001111' }, { to: '5551234567', text: 'hi' }, f);
  assert.deepEqual([sent[1].get('To'), sent[1].get('From')], ['5551234567', '+15550001111']);
  assert.deepEqual(await sendSms(keys, { to: '5551234567', text: 'hi' }, f), { status: 'simulated' });
});

// A stand-in for Turso's HTTP API that really runs the statements the store sends, on a Map.
function fakeTurso() {
  const rows = new Map(), seen = [];
  const f = async (url, init) => {
    seen.push({ url: String(url), auth: init.headers.authorization });
    const { requests } = JSON.parse(init.body), results = [];
    for (const r of requests) {
      if (r.type === 'close') { results.push({ type: 'ok', response: { type: 'close' } }); continue; }
      const { sql, args = [] } = r.stmt, a = args.map((x) => x.value);
      let out = [];
      if (sql.startsWith('INSERT INTO kv')) rows.set(a[0], a[1]);
      else if (sql.startsWith('DELETE FROM kv')) rows.delete(a[0]);
      else if (sql.startsWith('SELECT v FROM kv')) out = rows.has(a[0]) ? [[{ type: 'text', value: rows.get(a[0]) }]] : [];
      else if (sql.startsWith('SELECT k FROM kv')) { assert.equal(args[0].type, 'integer'); out = [...rows.keys()].filter((k) => k.slice(0, Number(a[0])) === a[1]).sort().map((k) => [{ type: 'text', value: k }]); }
      else assert.ok(sql.startsWith('CREATE TABLE IF NOT EXISTS kv'), `unexpected SQL ${sql}`);
      results.push({ type: 'ok', response: { type: 'execute', result: { cols: [], rows: out } } });
    }
    return new Response(JSON.stringify({ baton: null, results }), { status: 200 });
  };
  return { f, rows, seen };
}
async function storeContract(store) {
  assert.equal(await store.get('rec/none'), null);
  await store.set('rec/A', { id: 'A', note: "it's \"quoted\" ✓" });
  await store.set('rec/B', { id: 'B' });
  await store.set('team', [{ id: 'T-1' }]);
  await store.set('rec/A', { id: 'A', note: 'changed' });
  assert.deepEqual(await store.get('rec/A'), { id: 'A', note: 'changed' });
  assert.deepEqual(await store.list('rec/'), ['rec/A', 'rec/B']);
  assert.deepEqual(await store.list('re%'), []);
  await store.delete('rec/A');
  assert.deepEqual(await store.list('rec/'), ['rec/B']);
  assert.deepEqual(await store.get('team'), [{ id: 'T-1' }]);
}

test('the CRM data lives in a SQL database: Turso over HTTPS, or a SQLite file locally', async (t) => {
  const turso = fakeTurso();
  await storeContract(tursoStore({ url: 'libsql://quotehawk-me.turso.io', token: 'tok' }, turso.f));
  assert.ok(turso.seen.every((c) => c.url === 'https://quotehawk-me.turso.io/v2/pipeline' && c.auth === 'Bearer tok'));
  await assert.rejects(tursoStore({ url: 'https://x.turso.io', token: 'bad' }, async () => new Response('no', { status: 401 })).get('k'), /answered 401/);

  // the whole API works on top of it, and the data is in the table
  const store = tursoStore({ url: 'https://x.turso.io', token: 't' }, fakeTurso().f);
  const call = async (path, { body, headers } = {}) => { const res = await handle(new Request(`http://x/api/${path}`, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) }), { store, env: crm, now: 1e12 }); return { status: res.status, data: await res.json() }; };
  const q = (await call('quotes', { body: person })).data;
  const admin = await adminOf(call);
  assert.equal((await call('admin/records', { headers: admin })).data[0].id, q.id);

  // storeFor picks the database only when both settings exist
  assert.ok(storeFor({ TURSO_DATABASE_URL: 'https://x', TURSO_AUTH_TOKEN: 't' }, () => assert.fail('blobs not needed')));
  assert.deepEqual(Object.keys(storeFor({}, () => ({ get() {}, setJSON() {}, delete() {}, list() {} }))), ['get', 'set', 'delete', 'list']);

  // the owner can see which store is live, and is warned when the Turso settings are only half there
  const st = (await call('admin/storage', { headers: admin })).data;
  assert.deepEqual([st.requests, st.backend, st.warning], [1, 'Netlify Blobs', '']);
  assert.equal((await call('admin/storage')).status, 401);
  assert.equal(storageInfo({ TURSO_DATABASE_URL: 'libsql://x', TURSO_AUTH_TOKEN: 't' }).backend, 'Turso');
  assert.match(storageInfo({ TURSO_DATABASE_URL: 'libsql://x' }).warning, /TURSO_AUTH_TOKEN/);
  assert.match(storageInfo({ TURSO_DATABASE_URL: 'libsql://x', TURSO_AUTH_TOKEN: 't' }).warning, /^$/);

  let sqlite; try { sqlite = await sqliteStore(':memory:'); } catch { t.diagnostic('node:sqlite not available on this Node version'); }
  if (sqlite) await storeContract(sqlite);
});

test('pricing: plans are public; a business signs up, is acknowledged and the owner alerted; Stripe Checkout starts a trial; only the owner sees sign-ups', async () => {
  const mails = [], store = memoryStore();
  const f = async (url, init) => {
    if (String(url).startsWith('https://api.stripe.com/')) {
      const form = new URLSearchParams(String(init.body));
      mails.push({ stripe: form, auth: init.headers.authorization });
      return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    }
    mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 });
  };
  const mk = (extra = {}) => async (path, { body, method, headers, ip = '2.2.2.2' } = {}) => {
    const res = await handle(new Request(`http://x/api/${path}`, { method: method || (body ? 'POST' : 'GET'), headers, body: body && JSON.stringify(body) }), { store, env: { ...env, NOTIFY_EMAIL: 'owner@co.com', RESEND_API_KEY: 're_1', ...extra }, now: 1e12, ip, fetch: f });
    return { status: res.status, data: await res.json() };
  };
  const plain = mk(), stripe = mk({ STRIPE_SECRET_KEY: 'sk_test_1' });
  const lead = { plan: 'crew', business: 'Acme Plumbing', name: 'Dan Acme', email: 'dan@acme.test', phone: '5550001111', country: 'US' };

  const plans = (await plain('plans')).data;
  assert.deepEqual([plans.currency, plans.trialDays, plans.checkout, plans.plans.map((p) => p.id)], ['USD', 14, false, ['solo', 'crew', 'business', 'payg', 'brand', 'custom']]);
  assert.ok(plans.plans.filter((p) => p.model === 'subscription').every((p) => p.year === p.month * 10)); // yearly = two months free
  assert.ok(plans.plans.filter((p) => p.model === 'whitelabel').every((p) => p.oneTime > 0));

  // validation: unknown plan, missing details, bad email, bots
  assert.equal((await plain('business/signup', { body: { ...lead, plan: 'free-forever' } })).status, 400);
  assert.equal((await plain('business/signup', { body: { ...lead, email: 'nope' } })).status, 400);
  assert.equal((await plain('business/signup', { body: { ...lead, business: '' } })).status, 400);
  assert.equal((await plain('business/signup', { body: { ...lead, website: 'http://spam' } })).status, 202); // hidden field: silently dropped
  assert.equal((await store.list('biz/')).length, 0);

  // without Stripe the request is recorded, the business is emailed, and the owner is alerted
  const done = await plain('business/signup', { body: { ...lead, interval: 'year' } });
  assert.deepEqual([done.status, done.data.checkoutUrl, done.data.status, /^BZ-[A-F0-9]{8}$/.test(done.data.id)], [201, '', 'new', true]);
  assert.match(done.data.message, /14-day free trial/);
  assert.deepEqual(mails.filter((m) => m.to).flatMap((m) => m.to).sort(), ['dan@acme.test', 'owner@co.com']);
  const brand = (await plain('business/signup', { body: { ...lead, plan: 'brand', email: 'eve@acme.test' } })).data;
  assert.match(brand.message, /fixed written price/);

  // with Stripe, a subscription goes to Checkout with a trial and the right price; a one-time package does not
  mails.length = 0;
  const co = (await stripe('business/signup', { body: { ...lead, email: 'sam@acme.test', plan: 'solo', interval: 'year' } })).data;
  assert.deepEqual([co.status, co.checkoutUrl], ['checkout', 'https://checkout.stripe.com/c/pay/cs_test_1']);
  const s = mails.find((m) => m.stripe);
  assert.deepEqual([s.auth, s.stripe.get('mode'), s.stripe.get('line_items[0][price_data][unit_amount]'), s.stripe.get('line_items[0][price_data][recurring][interval]'), s.stripe.get('subscription_data[trial_period_days]'), s.stripe.get('customer_email')], ['Bearer sk_test_1', 'subscription', '29000', 'year', '14', 'sam@acme.test']);
  mails.length = 0;
  assert.equal((await stripe('business/signup', { body: { ...lead, email: 'zed@acme.test', plan: 'custom' } })).data.checkoutUrl, '');
  assert.equal(mails.some((m) => m.stripe), false);

  // abuse is limited
  for (let i = 0; i < 6; i++) await plain('business/signup', { body: lead, ip: '9.9.9.9' });
  assert.equal((await plain('business/signup', { body: lead, ip: '9.9.9.9' })).status, 429);

  // only the owner sees the sign-ups and can move them along
  assert.equal((await plain('admin/business')).status, 401);
  const owner = await (async () => ({ authorization: `Bearer ${(await plain('admin/login', { body: { password: env.ADMIN_PASSWORD } })).data.token}` }))();
  const board = (await plain('admin/business', { headers: owner })).data;
  assert.ok(board.summary.total >= 4 && board.summary.mrr === 0);
  assert.equal((await plain(`admin/business/${done.data.id}`, { headers: owner, body: { status: 'active', note: 'Workspace ready' } })).data.status, 'active');
  assert.equal((await plain(`admin/business/${done.data.id}`, { headers: owner, body: { status: 'bogus' } })).status, 400);
  assert.deepEqual([(await plain('admin/business', { headers: owner })).data.summary.mrr], [66]); // crew yearly 790 / 12 = 65.8
  const bare = mk({ RESEND_API_KEY: '' }); // no email provider, so the temporary password is shown to the owner
  const al = (await bare('admin/users', { headers: owner, body: { name: 'Alice', email: 'alice@co.com', level: 'admin' } })).data;
  const first = (await bare('admin/login', { ip: '3.3.3.3', body: { email: 'alice@co.com', password: al.tempPassword } })).data;
  const pw = (await bare('admin/password', { headers: { authorization: `Bearer ${first.token}` }, body: { current: al.tempPassword, password: 'alice-own-password-1' } })).data;
  assert.equal((await bare('admin/business', { headers: { authorization: `Bearer ${pw.token}` } })).status, 403); // admins manage users, not the owner's revenue
});
