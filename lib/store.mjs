export const blobStore = (s) => ({
  get: (k) => s.get(k, { type: 'json' }),
  set: (k, v) => s.setJSON(k, v),
  delete: (k) => s.delete(k),
  list: async (prefix) => (await s.list({ prefix })).blobs.map((b) => b.key)
});
export function memoryStore(data = new Map(), persist = () => {}) {
  return {
    get: async (k) => (data.has(k) ? JSON.parse(data.get(k)) : null),
    set: async (k, v) => { data.set(k, JSON.stringify(v)); persist(data); },
    delete: async (k) => { data.delete(k); persist(data); },
    list: async (prefix) => [...data.keys()].filter((k) => k.startsWith(prefix))
  };
}

// A SQL database for the CRM data: one table, key -> JSON text, the same four calls as every other store.
const CREATE = 'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)';
const UPSERT = 'INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v';
const LIST = 'SELECT k FROM kv WHERE substr(k, 1, ?) = ? ORDER BY k';

// Turso (free hosted SQLite), over HTTPS with fetch, so there is no extra package. url is the database URL, token its auth token.
export function tursoStore({ url, token }, f = fetch) {
  const base = String(url).replace(/^(libsql|turso):\/\//, 'https://').replace(/\/$/, '');
  const arg = (v) => (typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) });
  let ready = false;
  async function run(sql, args = []) {
    const requests = [...(ready ? [] : [{ type: 'execute', stmt: { sql: CREATE } }]), { type: 'execute', stmt: { sql, args: args.map(arg) } }, { type: 'close' }];
    const res = await f(`${base}/v2/pipeline`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ requests }), signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`The database answered ${res.status}`);
    const { results } = await res.json();
    const bad = results.find((r) => r.type === 'error');
    if (bad) throw new Error(`Database error: ${bad.error?.message || 'unknown'}`);
    ready = true;
    return results[requests.length - 2].response.result.rows;
  }
  return {
    get: async (k) => { const [row] = await run('SELECT v FROM kv WHERE k = ?', [k]); return row ? JSON.parse(row[0].value) : null; },
    set: async (k, v) => { await run(UPSERT, [k, JSON.stringify(v)]); },
    delete: async (k) => { await run('DELETE FROM kv WHERE k = ?', [k]); },
    list: async (prefix) => (await run(LIST, [prefix.length, prefix])).map((row) => row[0].value)
  };
}

// A SQLite file for running locally (node:sqlite, Node 22.5 or newer).
export async function sqliteStore(path) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path);
  db.exec(CREATE);
  const [get, put, del, ls] = ['SELECT v FROM kv WHERE k = ?', UPSERT, 'DELETE FROM kv WHERE k = ?', LIST].map((q) => db.prepare(q));
  return {
    get: async (k) => { const r = get.get(k); return r ? JSON.parse(r.v) : null; },
    set: async (k, v) => { put.run(k, JSON.stringify(v)); },
    delete: async (k) => { del.run(k); },
    list: async (prefix) => ls.all(prefix.length, prefix).map((r) => r.k)
  };
}

// The live site: the Turso database when TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are set, otherwise Netlify Blobs.
export const storeFor = (env, blobs) => (env.TURSO_DATABASE_URL && env.TURSO_AUTH_TOKEN ? tursoStore({ url: env.TURSO_DATABASE_URL, token: env.TURSO_AUTH_TOKEN }) : blobStore(blobs()));

// Which database storeFor picks, and a warning when the Turso settings are only half there (the site would quietly use Netlify Blobs instead).
export function storageInfo(env) {
  const url = env.TURSO_DATABASE_URL, token = env.TURSO_AUTH_TOKEN;
  if (url && token) return { backend: 'Turso', warning: /^(libsql|https):\/\//.test(url) ? '' : 'TURSO_DATABASE_URL should start with libsql:// or https://.' };
  const missing = url ? 'TURSO_AUTH_TOKEN' : token ? 'TURSO_DATABASE_URL' : '';
  return { backend: 'Netlify Blobs', warning: missing ? `${missing} is not visible to the site, so Netlify Blobs is used and your Turso data is not shown. Give it the Functions scope in Netlify and redeploy.` : '' };
}

