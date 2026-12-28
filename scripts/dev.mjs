// Local copy of the live site: static files + the same API, data saved in .data/
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { handle } from '../lib/core.mjs';
import { memoryStore, sqliteStore, tursoStore } from '../lib/store.mjs';

mkdirSync('.data', { recursive: true });
// Data lives in a database: Turso when TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are set, else a SQLite file (.data/quotehawk.db), else a JSON file on Node versions without node:sqlite.
async function openStore() {
  if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) return { store: tursoStore({ url: process.env.TURSO_DATABASE_URL, token: process.env.TURSO_AUTH_TOKEN }), where: 'Turso database' };
  try { return { store: await sqliteStore('.data/quotehawk.db'), where: 'SQLite file .data/quotehawk.db' }; } catch { /* old Node */ }
  const file = '.data/db.json', data = new Map(existsSync(file) ? JSON.parse(readFileSync(file)) : []);
  return { store: memoryStore(data, (d) => writeFileSync(file, JSON.stringify([...d]))), where: 'JSON file .data/db.json' };
}
const { store, where } = await openStore();
const env = { ...process.env, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'local-admin-password' };
const root = resolve('public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const toml = readFileSync('netlify.toml', 'utf8');
const rules = [...toml.matchAll(/for = "([^"]+)"[^[]*\[headers\.values\]\s*Content-Security-Policy = "([^"]+)"/g)];
const cspFor = (p) => rules.find(([, r]) => (r.endsWith('*') ? p.startsWith(r.slice(0, -1)) : p === r))?.[2];
const port = process.env.PORT || 8888;

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      for await (const c of req) { chunks.push(c); if (chunks.reduce((n, x) => n + x.length, 0) > 200000) break; }
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const out = await handle(request, { store, env, ip: req.socket.remoteAddress });
      res.writeHead(out.status, Object.fromEntries(out.headers));
      return res.end(Buffer.from(await out.arrayBuffer())); // bytes, so photos are not corrupted
    }
    let path = join(root, decodeURIComponent(url.pathname));
    if (path !== root && !path.startsWith(root + sep)) throw new Error('outside root');
    if (!extname(path)) path = existsSync(`${path}.html`) ? `${path}.html` : join(path, 'index.html');
    const content = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', ...(cspFor(url.pathname) && { 'content-security-policy': cspFor(url.pathname) }) });
    res.end(content);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`Data: ${where}\nQuoteHawk: http://localhost:${port}   Admin: http://localhost:${port}/admin/  (password: ${process.env.ADMIN_PASSWORD ? 'from ADMIN_PASSWORD' : env.ADMIN_PASSWORD})`));
