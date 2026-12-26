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
