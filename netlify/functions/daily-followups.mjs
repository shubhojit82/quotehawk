import { getStore } from '@netlify/blobs';
import { allRecords } from '../../lib/core.mjs';
import { blobStore } from '../../lib/store.mjs';

// Every day at 13:00 UTC: send a digest of due follow-ups to NOTIFY_WEBHOOK_URL.
export default async () => {
  const url = process.env.NOTIFY_WEBHOOK_URL;
  if (!url) return;
  const today = new Date().toISOString().slice(0, 10);
  const due = (await allRecords(blobStore(getStore({ name: 'quotehawk-crm', consistency: 'strong' })))).filter((r) => r.next && r.next.due <= today);
  if (!due.length) return;
  await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: `${due.length} follow-ups due:\n${due.slice(0, 20).map((r) => `${r.id} ${r.customer.name}: ${r.next.action}`).join('\n')}` })
  });
};
export const config = { schedule: '0 13 * * *' };
