import { getStore } from '@netlify/blobs';
import { allRecords, triageBacklog, sendDueEmails } from '../../lib/core.mjs';
import { storeFor } from '../../lib/store.mjs';

// Every day at 13:00 UTC: score any leads that were not triaged yet, email customers what is due, then send a digest of due follow-ups to NOTIFY_WEBHOOK_URL.
export default async () => {
  const store = storeFor(process.env, () => getStore({ name: 'quotehawk-crm', consistency: 'strong' }));
  await triageBacklog(store, process.env, fetch);
  await sendDueEmails(store, process.env, fetch); // visit reminders, payment chasers, maintenance reminders, review requests, quote follow-ups
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return;
  const today = new Date().toISOString().slice(0, 10);
  const due = (await allRecords(store)).filter((r) => r.next && r.next.due <= today && !r.spam);
  if (!due.length) return;
  await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: `${due.length} follow-ups due:\n${due.slice(0, 20).map((r) => `${r.id} ${r.customer.name}: ${r.next.action}`).join('\n')}` })
  });
};
export const config = { schedule: '0 13 * * *' };
