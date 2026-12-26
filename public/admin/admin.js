(() => {
  const { api, esc, money } = window.QH;
  const $ = (id) => document.getElementById(id);
  const STATUSES = { lead: ['new', 'contacted', 'qualified', 'lost'], delivery: ['new', 'confirmed', 'scheduled', 'in_progress', 'completed', 'invoiced', 'paid'], exception: ['review', 'awaiting_customer', 'rejected'] };
  const NAMES = { lead: 'Leads', delivery: 'Delivery', exception: 'Exceptions' };
  let token = sessionStorage.getItem('qh-admin'), records = [], queue = 'lead', sel = null;
  const call = (path, opts = {}) => api(`admin/${path}`, { ...opts, headers: { authorization: `Bearer ${token}` } });
  const today = () => new Date().toISOString().slice(0, 10);
  const isDue = (r) => r.next && r.next.due <= today();
  const label = (s) => s.replace('_', ' ');

  function signOut() { token = null; sessionStorage.removeItem('qh-admin'); records = []; $('app').classList.add('hidden'); $('tools').classList.add('hidden'); $('detail').innerHTML = ''; $('list').innerHTML = ''; $('login').classList.remove('hidden'); }
  async function guard(fn) {
    $('aerr').textContent = '';
    try { await fn(); } catch (x) { if (x.status === 401) signOut(); else $('aerr').textContent = x.message; }
  }
  const load = () => guard(async () => {
    records = await call('records');
    $('login').classList.add('hidden'); $('app').classList.remove('hidden'); $('tools').classList.remove('hidden');
    draw();
  });

  function draw() {
    const count = (k) => records.filter((r) => r.queue === k).length;
    $('stats').innerHTML = [['Open leads', records.filter((r) => r.queue === 'lead' && r.status !== 'lost').length], ['In delivery', records.filter((r) => r.queue === 'delivery' && r.status !== 'paid').length], ['Exceptions', records.filter((r) => r.queue === 'exception' && r.status !== 'rejected').length], ['Follow-ups due', records.filter(isDue).length]]
      .map(([k, v]) => `<div class="card"><span class="muted">${k}</span><b>${v}</b></div>`).join('');
    $('tabs').innerHTML = Object.keys(NAMES).map((k) => `<button data-q="${k}" class="${k === queue ? 'primary' : ''}">${NAMES[k]} (${count(k)})</button>`).join('');
    drawList();
    drawDetail();
  }
  function drawList() {
    const term = $('search').value.toLowerCase();
    const rows = records.filter((r) => r.queue === queue && `${r.id} ${r.customer.name} ${r.customer.phone} ${r.customer.email} ${r.job}`.toLowerCase().includes(term));
    $('list').innerHTML = rows.map((r) => `<button class="item ${r.id === sel ? 'sel' : ''}" data-id="${esc(r.id)}">
      <b>${esc(r.customer.name)}</b> · ${money(r.quote.total, r.quote)}<br><span class="muted">${esc(r.job.slice(0, 70))}</span><br>
      <span class="tag">${esc(label(r.status))}</span> ${isDue(r) ? '<span class="tag warn">follow-up due</span>' : ''} ${r.approvedAt ? '<span class="tag ok">approved</span>' : ''} ${r.reasons.map((x) => `<span class="tag bad">${esc(x)}</span>`).join(' ')}</button>`).join('') || '<p class="muted">Nothing here yet.</p>';
  }
  function drawDetail() {
    const r = records.find((x) => x.id === sel);
    if (!r) { $('detail').innerHTML = '<p class="muted">Select a record.</p>'; return; }
    const link = `${location.origin}/quote#${r.id}.${r.token}`;
    const msg = r.next ? r.next.message.replace('{name}', r.customer.name).replace('{id}', r.id).replace('{total}', money(r.quote.total, r.quote)).replace('{link}', link) : '';
    const digits = r.customer.phone.replace(/\D/g, '');
    $('detail').innerHTML = `
      <div class="row"><h2 class="grow">${esc(r.customer.name)}</h2><span class="tag">${esc(r.id)}</span></div>
      <p class="muted">${esc(r.customer.phone)} ${esc(r.customer.email)} ${r.address ? `<br>${esc(r.address)}` : ''}${r.preferred ? `<br>Prefers: ${esc(r.preferred)}` : ''}</p>
      <p>${esc(r.job)}</p>
      ${r.quote.items.map((i) => `<div class="line"><span>${esc(i.description)}</span><span>× ${i.qty}</span><span>${money(i.total, r.quote)}</span></div>`).join('')}
      <div class="total"><span>Total</span><span>${money(r.quote.total, r.quote)}</span></div>
      ${r.referredBy ? `<p class="tag ok">Referred by ${esc(r.referredBy)}</p>` : ''}
      ${r.review ? `<div class="card"><b>${'★'.repeat(r.review.rating)}${'☆'.repeat(5 - r.review.rating)}</b><p>${esc(r.review.text)}</p>${r.review.consent ? `<button data-act="publish">${r.review.published ? 'Remove from website' : 'Publish on website'}</button>` : '<span class="muted">No permission to publish</span>'}</div>` : ''}
      <label for="stage">Queue and status</label>
      <select id="stage">${Object.entries(STATUSES).map(([k, list]) => `<optgroup label="${NAMES[k]}">${list.map((s) => `<option value="${k}:${s}" ${k === r.queue && s === r.status ? 'selected' : ''}>${NAMES[k]}: ${label(s)}</option>`).join('')}</optgroup>`).join('')}</select>
      ${r.next ? `<label>Next step</label><div class="row"><input class="grow" id="action" value="${esc(r.next.action)}" aria-label="Next action"><input id="due" type="date" value="${esc(r.next.due)}" style="width:170px" aria-label="Due date"><button data-act="next">Save</button></div>
      <label for="msg">Suggested message</label><textarea id="msg">${esc(msg)}</textarea>
      <div class="row">${digits ? `<button data-act="whatsapp">WhatsApp</button><button data-act="sms">SMS</button>` : ''}${r.customer.email ? '<button data-act="email">Email</button>' : ''}<button data-act="copy">Copy quote link</button></div>` : ''}
      <label for="note">Log a call or note</label><div class="row"><select id="channel" style="width:130px" aria-label="Channel"><option>note</option><option>call</option><option>whatsapp</option><option>email</option><option>sms</option></select><input class="grow" id="note" maxlength="600" aria-label="Note"><button data-act="log">Add</button></div>
      <div class="tl">${[...r.timeline].reverse().map((e) => `<div><span class="tag">${esc(e.type)}</span> ${esc(e.text)}<br><span class="muted">${esc(new Date(e.at).toLocaleString())}</span></div>`).join('')}</div>
      <button data-act="delete">Delete record</button>`;
    $('detail').dataset.digits = digits;
  }
  const update = (body) => guard(async () => {
    const r = await call(`records/${sel}`, { body });
    records = records.map((x) => (x.id === r.id ? r : x));
    queue = r.queue;
    draw();
  });

  $('login').addEventListener('submit', async (e) => {
    e.preventDefault(); $('lerr').textContent = '';
    try { token = (await api('admin/login', { body: { password: $('pw').value } })).token; sessionStorage.setItem('qh-admin', token); $('pw').value = ''; load(); }
    catch (x) { $('lerr').textContent = x.message; }
  });
  $('logout').addEventListener('click', signOut);
  $('refresh').addEventListener('click', load);
  $('search').addEventListener('input', drawList);
  $('tabs').addEventListener('click', (e) => { const k = e.target.dataset.q; if (k) { queue = k; sel = null; draw(); } });
  $('list').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) { sel = b.dataset.id; drawList(); drawDetail(); } });
  $('detail').addEventListener('change', (e) => { if (e.target.id === 'stage') { const [q, status] = e.target.value.split(':'); update({ queue: q, status }); } });
  $('detail').addEventListener('click', async (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    const r = records.find((x) => x.id === sel);
    const digits = $('detail').dataset.digits, text = $('msg')?.value || '';
    if (act === 'publish') return update({ publishReview: !r.review.published });
    if (act === 'next') return update({ next: { action: $('action').value, due: $('due').value } });
    if (act === 'log') return update({ log: { channel: $('channel').value, text: $('note').value } });
    if (act === 'delete') { if (confirm(`Delete ${r.id} for good?`)) guard(async () => { await call(`records/${sel}`, { method: 'DELETE' }); sel = null; await load(); }); return; }
    if (act === 'copy') return guard(async () => { await navigator.clipboard.writeText(`${location.origin}/quote#${r.id}.${r.token}`); e.target.textContent = 'Copied ✓'; });
    const url = act === 'whatsapp' ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : act === 'sms' ? `sms:${digits}?body=${encodeURIComponent(text)}` : `mailto:${encodeURIComponent(r.customer.email)}?subject=${encodeURIComponent(`Quote ${r.id}`)}&body=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');
    update({ log: { channel: act, text: `Opened ${act} draft: ${text}`.slice(0, 600) } });
  });
  $('csv').addEventListener('click', () => {
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [['Reference', 'Queue', 'Status', 'Name', 'Phone', 'Email', 'Job', 'Total', 'Currency', 'Next step', 'Due', 'Created'], ...records.map((r) => [r.id, r.queue, r.status, r.customer.name, r.customer.phone, r.customer.email, r.job, r.quote.total, r.quote.currency, r.next?.action, r.next?.due, r.createdAt])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map((x) => x.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = `quotehawk-${today()}.csv`; a.click();
  });
  if (token) load();
})();
