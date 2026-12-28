import { getStore } from '@netlify/blobs';
import { handle } from '../../lib/core.mjs';
import { storeFor, storageInfo } from '../../lib/store.mjs';

export default async (req, context) => {
  try {
    const { warning } = storageInfo(process.env);
    if (warning) console.warn(warning);
    return await handle(req, { store: storeFor(process.env, () => getStore({ name: 'quotehawk-crm', consistency: 'strong' })), env: process.env, ip: context.ip });
  } catch (err) {
    console.error(err);
    return new Response(JSON.stringify({ error: 'Something went wrong' }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
};
export const config = { path: '/api/*' };
