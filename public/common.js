window.QH = {
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])),
  money: (n, q) => new Intl.NumberFormat(q.locale, { style: 'currency', currency: q.currency }).format(n),
  async api(path, { body, method, headers = {} } = {}) {
    const customer = localStorage.getItem('qh-cust'); // a signed-in customer's quotes are linked to their account
    const res = await fetch(`/api/${path}`, { method: method || (body ? 'POST' : 'GET'), headers: { ...(customer && { authorization: `Bearer ${customer}` }), ...headers, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Cannot reach the server. Try again.'), { status: res.status, data });
    return data;
  }
};
