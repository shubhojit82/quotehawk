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
