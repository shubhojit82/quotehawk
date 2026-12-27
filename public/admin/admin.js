(() => {
  const { api, esc, money } = window.QH;
  const $ = (id) => document.getElementById(id);
  const STATUSES = { lead: ['new', 'contacted', 'qualified', 'lost'], delivery: ['new', 'confirmed', 'scheduled', 'in_progress', 'completed', 'invoiced', 'paid'], exception: ['review', 'awaiting_customer', 'rejected'] };
  const QNAME = { lead: 'Leads', delivery: 'Delivery', exception: 'Exceptions' };
  const ROLES = ['worker', 'manager', 'finance'];
  const REGIONS = [['US', 'United States'], ['IN', 'India'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['DE', 'Germany'], ['ES', 'Spain'], ['AU', 'Australia']];
  const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n || 0);
  let token = sessionStorage.getItem('qh-admin'), records = [], team = [], stats = null, view = 'dashboard', sel = null, search = '';
  let avail = null, clash = null, tryStart = null, sched = null, wl = null, callLog = null, cal = { range: 'week', date: '', who: '' };
  let report = { period: '30', from: '', to: '', stats: null };
  const call = (path, opts = {}) => api(`admin/${path}`, { ...opts, headers: { authorization: `Bearer ${token}` } });
  const today = () => new Date().toISOString().slice(0, 10);
  const isDue = (r) => r.next && r.next.due <= today();
  const label = (s) => s.replace('_', ' ');
  const paidOf = (r) => (r.payments || []).reduce((s, p) => s + p.amount, 0);
  const nameOf = (id) => team.find((m) => m.id === id)?.name || '';
  const when = (s) => new Date(`${s}:00Z`).toLocaleString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clock = (s) => new Date(`${s}:00Z`).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
  const dayName = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
  const PRIO = { hot: ['🔥 Hot', 'bad'], warm: ['Warm', 'warn'], cold: ['Cold', ''], spam: ['Spam', 'bad'] };
  const prio = (r) => (r.triage ? `<span class="tag ${PRIO[r.triage.priority][1]}" title="${esc(r.triage.summary)}">${PRIO[r.triage.priority][0]}</span>` : '');
  const inView = (r) => (view === 'spam' ? Boolean(r.spam) : r.spam ? false : view === 'all' ? true : view === 'inbox' ? Boolean(r.messages?.length) : r.queue === view);

  function signOut() { token = null; sessionStorage.removeItem('qh-admin'); records = []; $('shell').classList.add('hidden'); $('login').classList.remove('hidden'); }
  async function guard(fn) {
    $('aerr').textContent = '';
    try { await fn(); } catch (x) {
      if (x.status === 401) signOut();
      else if (x.data?.suggestions) { clash = { id: sel, error: x.message, start: tryStart, ...x.data.suggestions }; draw(); } // a double booking was refused: show who else and when
      else $('aerr').textContent = x.message;
    }
  }
  const loadAvail = () => guard(async () => { if (sel) { const id = sel; const a = await call(`availability?id=${id}&days=14`); if (id === sel) { avail = { id, ...a }; if ($('detail')) $('detail').innerHTML = detail(); } } });
  const loadSched = () => guard(async () => {
    [sched, wl] = await Promise.all([call('availability?days=31'), call(`workload?range=${cal.range === 'day' ? 'week' : cal.range}${cal.date ? `&date=${cal.date}` : ''}`)]);
    cal.date ||= wl.today; wl.view = cal.range;
    if (view === 'schedule' || view === 'dashboard') draw();
  });
  const loadCalls = () => guard(async () => { callLog = await call('calls'); if (view === 'calls') draw(); });
  const load = () => guard(async () => {
    [records, team, stats] = await Promise.all([call('records'), call('team'), call('analytics')]);
    $('login').classList.add('hidden'); $('shell').classList.remove('hidden');
    draw();
    if (view === 'schedule' || view === 'dashboard') loadSched();
    if (view === 'calls') loadCalls();
  });
  const go = (v, id = null) => {
    view = v; sel = id; search = ''; clash = null; avail = null; draw();
    if (id) { loadAvail(); if (records.find((r) => r.id === id)?.unread) update({ markRead: true }); }
    if (v === 'schedule' || v === 'dashboard') loadSched();
    if (v === 'calls') loadCalls();
  };

  // ---------- shared pieces ----------
  const NAV = [['dashboard', 'Dashboard'], ['lead', 'Leads'], ['delivery', 'Delivery'], ['schedule', 'Schedule'], ['exception', 'Exceptions'], ['spam', 'Spam'], ['all', 'All requests'], ['inbox', 'Inbox'], ['calls', 'Calls'], ['customers', 'Customers'], ['new', 'New quote'], ['team', 'Team'], ['reports', 'Reports']];
  function drawNav() {
    const n = (q) => records.filter((r) => r.queue === q && !r.spam && !['lost', 'rejected', 'paid'].includes(r.status)).length;
    const counts = { lead: n('lead'), delivery: n('delivery'), exception: n('exception'), spam: records.filter((r) => r.spam).length, inbox: records.filter((r) => r.unread).length };
    $('nav').innerHTML = NAV.map(([k, l]) => `<button data-v="${k}" class="${k === view ? 'on' : ''}"><span>${l}</span>${counts[k] !== undefined ? `<span class="count ${k === 'inbox' || k === 'exception' ? (counts[k] ? 'hot' : '') : ''}">${counts[k]}</span>` : ''}</button>`).join('');
  }
  const kpi = (k, v, cls = '') => `<div class="card kpi ${cls}"><span>${k}</span><b>${v}</b></div>`;
  const bars = (rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return rows.map(([k, v]) => `<div class="bar"><span>${esc(k)}</span><i style="width:${(v / max) * 100}%"></i><b>${v}</b></div>`).join(''); };
  const lineRow = (l) => `<div class="eline"><input data-f="description" value="${esc(l.description)}" aria-label="Description" maxlength="120"><input data-f="qty" type="number" min="1" max="100" value="${l.qty}" aria-label="Quantity"><input data-f="unit" type="number" min="0" step="0.01" value="${l.unit}" aria-label="Unit price"><button type="button" data-act="rmline" aria-label="Remove line">✕</button></div>`;
  const linesBox = (id, lines) => `<div id="${id}">${lines.map(lineRow).join('')}</div><div class="row"><button type="button" data-act="addline" data-box="${id}">+ Add line</button></div>`;
  const readLines = (id) => [...document.querySelectorAll(`#${id} .eline`)].map((row) => ({ description: row.querySelector('[data-f=description]').value, qty: Number(row.querySelector('[data-f=qty]').value), unit: Number(row.querySelector('[data-f=unit]').value) }));

  function draw() {
    drawNav();
    const main = $('main');
    if (view === 'dashboard') main.innerHTML = dashboard();
    else if (view === 'new') main.innerHTML = newQuote();
    else if (view === 'team') main.innerHTML = teamView();
    else if (view === 'schedule') main.innerHTML = scheduleView();
    else if (view === 'calls') main.innerHTML = callsView();
    else if (view === 'customers') main.innerHTML = customersView();
    else if (view === 'reports') main.innerHTML = reportsView();
    else main.innerHTML = listView();
  }

  // ---------- dashboard ----------
  function dashboard() {
    const k = stats.kpis, months = stats.monthly, top = Math.max(1, ...months.map((m) => m.revenue));
    const attention = records.filter((r) => !r.spam && (r.unread || isDue(r) || (r.queue === 'exception' && r.status === 'review'))).slice(0, 8);
    const c = stats.calls, p = stats.priority;
    return `<h1>Dashboard</h1>
      <div class="kpis">${kpi('Revenue collected', usd(k.revenue), 'good')}${kpi('Outstanding invoices', usd(k.outstanding), k.outstanding ? 'warn' : '')}${kpi('Pipeline value', usd(k.pipelineValue))}${kpi('Average job value', usd(k.avgJobValue))}
        ${kpi('Quote to submit rate', `${k.conversionRate}%`)}${kpi('Win rate (paid)', `${k.winRate}%`)}${kpi('Open leads', k.openLeads)}${kpi('In delivery', k.inDelivery)}
        ${kpi('Exceptions', k.openExceptions, k.openExceptions ? 'bad' : '')}${kpi('Follow-ups due', k.followUpsDue, k.followUpsDue ? 'warn' : '')}${kpi('Unread messages', k.unreadMessages, k.unreadMessages ? 'bad' : '')}${kpi('Average rating', k.reviews ? `${k.avgRating} ★ (${k.reviews})` : 'No reviews yet')}
        ${kpi('Hot leads', k.hot, k.hot ? 'bad' : '')}${kpi('Spam blocked', k.spamBlocked)}${kpi('Visits booked', k.visitsBooked)}${kpi('Calls answered by Maya', `${k.callsIn} · ${k.callBookingRate}% booked`)}</div>
      <p class="muted">Money is reported in USD. Other currencies are converted at the fixed rates in the pricing table.</p>
      ${calCard(false)}
      <div class="two">
        <div class="card"><h2>Funnel</h2>${bars(stats.funnel)}</div>
        <div class="card"><h2>Revenue by month</h2>${months.length ? `<div class="months">${months.map((m) => `<div><span>${usd(m.revenue)}</span><i style="height:${Math.max(2, (m.revenue / top) * 100)}%"></i><span>${esc(m.month.slice(2))}</span></div>`).join('')}</div>` : '<p class="muted">No payments recorded yet.</p>'}</div>
      </div>
      <div class="two">
        <div class="card"><h2>Needs attention</h2>${attention.map((r) => `<button class="item" data-go="${esc(r.id)}"><b>${esc(r.customer.name)}</b> <span class="tag">${esc(QNAME[r.queue])}</span> ${r.unread ? '<span class="tag dot">new message</span>' : ''} ${isDue(r) ? `<span class="tag warn">${esc(r.next.action)}</span>` : ''} ${r.queue === 'exception' ? `<span class="tag bad">${esc(r.reasons[0] || 'review')}</span>` : ''}</button>`).join('') || '<p class="muted">Nothing needs attention.</p>'}</div>
        <div class="card"><h2>Team workload</h2>${stats.team.length ? `<table><tr><th>Name</th><th>Role</th><th>Open</th><th>Done</th><th>Visits</th><th>Calls made</th><th>Revenue</th></tr>${stats.team.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.role)}</td><td>${m.open}</td><td>${m.done}</td><td>${m.visits}</td><td>${m.calls}</td><td>${usd(m.revenue)}</td></tr>`).join('')}</table>` : '<p class="muted">Add team members in the Team section, then assign them to jobs.</p>'}
          <h2 style="margin-top:18px">Where requests come from</h2>${bars(Object.entries(stats.bySource))}</div>
      </div>
      <div class="two">
        <div class="card"><h2>Calls per person</h2><table><tr><th>Who</th><th>Calls in</th><th>Booked</th><th>Calls out</th></tr>${c.byAgent.map((a) => `<tr><td>${esc(a.name)}</td><td>${a.inbound}</td><td>${a.booked}</td><td>${a.outbound}</td></tr>`).join('')}</table>
          <p class="muted">Average inbound call: ${k.avgCallSeconds}s. Calls to field people about new jobs count under who made them.</p></div>
        <div class="card"><h2>Lead quality</h2>${bars([['Hot', p.hot], ['Warm', p.warm], ['Cold', p.cold], ['Not scored', p.unscored], ['Spam', p.spam]])}</div>
      </div>
      <div class="card"><h2>By stage</h2><div class="row">${stats.byStatus.map((s) => `<span class="tag">${esc(QNAME[s.queue])}: ${esc(label(s.status))} · ${s.count}</span>`).join('') || '<span class="muted">No requests yet.</span>'}</div></div>`;
  }

  // ---------- queue lists ----------
  function listView() {
    const term = search.toLowerCase();
    const rows = records.filter((r) => inView(r) && `${r.id} ${r.customer.name} ${r.customer.phone} ${r.customer.email} ${r.job}`.toLowerCase().includes(term));
    if (view === 'inbox') rows.sort((a, b) => b.messages.at(-1).at.localeCompare(a.messages.at(-1).at));
    if (view === 'lead') rows.sort((a, b) => (b.triage?.score ?? -1) - (a.triage?.score ?? -1)); // best leads first
    const title = { all: 'All requests', inbox: 'Inbox', spam: 'Spam' }[view] || QNAME[view];
    return `<h1>${title}</h1><input id="search" value="${esc(search)}" placeholder="Search name, phone, email, reference or job" aria-label="Search" style="margin-bottom:14px">
      <div class="crm"><div id="list">${rows.map(item).join('') || '<p class="muted">Nothing here yet.</p>'}</div><div class="card" id="detail">${detail()}</div></div>`;
  }
  function item(r) {
    const last = view === 'inbox' ? r.messages.at(-1) : null;
    return `<button class="item ${r.id === sel ? 'sel' : ''}" data-id="${esc(r.id)}"><b>${esc(r.customer.name)}</b> · ${money(r.quote.total, r.quote)}<br><span class="muted">${esc((last ? `${last.dir === 'in' ? '↩' : '↪'} ${last.text} ` : r.job).slice(0, 80))}</span><br>
      ${prio(r)} <span class="tag">${esc(QNAME[r.queue])}: ${esc(label(r.status))}</span> ${r.visit?.status === 'booked' ? `<span class="tag ok">visit ${esc(when(r.visit.start))}</span>` : ''} ${r.unread ? '<span class="tag dot">new</span>' : ''} ${isDue(r) ? '<span class="tag warn">follow-up due</span>' : ''} ${r.approvedAt ? '<span class="tag ok">approved</span>' : ''} ${r.reasons.map((x) => `<span class="tag bad">${esc(x)}</span>`).join(' ')}</button>`;
  }
  const select = (id, list, cur, blank) => `<select id="${id}">${blank !== undefined ? `<option value="">${blank}</option>` : ''}${list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

  const triageBox = (r) => (r.triage
    ? `<div class="sec"><h3>Lead score</h3><div class="row">${prio(r)}<b>${r.triage.score}/100</b><span class="muted grow">${esc(r.triage.summary)}${r.triage.manual ? ' (decided by the team)' : ''}${r.triage.source === 'ai' ? ' · AI checked' : ''}</span></div>
      <ul class="reasons">${r.triage.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <div class="row">${r.spam ? '<button data-act="notspam">Not spam</button>' : '<button data-act="spam">Mark as spam</button>'}<button data-act="retriage">Re-run triage</button></div></div>`
    : '<div class="sec"><h3>Lead score</h3><p class="muted">Not scored yet.</p><button data-act="retriage">Score this lead</button></div>');
  // a refused double booking: who else is free then (best skills first), and the next openings
  const clashBox = (c) => `<div class="alert"><b>${esc(c.error)}</b>
    ${c.workers.length ? `<p>Free at that time:</p><div class="row">${c.workers.map((w) => `<button data-act="alt-worker" data-w="${esc(w.id)}">${esc(w.name)}${w.skills.length ? ` (${esc(w.skills.join(', '))})` : ''}${w.fit ? ' · skills match' : ''}</button>`).join('')}</div>` : '<p class="muted">Nobody else is free at that time.</p>'}
    ${c.slots.length ? `<p>Next openings:</p><div class="row">${c.slots.map((s) => `<button data-act="alt-slot" data-s="${esc(s.start)}">${esc(when(s.start))}</button>`).join('')}</div>` : '<p class="muted">No openings in the next month.</p>'}</div>`;
  function visitBox(r) {
    const a = avail?.id === r.id ? avail : null, booked = r.visit?.status === 'booked', c = clash?.id === r.id ? clash : null, w = r.assignees?.worker;
    return `<div class="sec"><h3>Field visit</h3>
      ${booked ? `<p><b>${esc(when(r.visit.start))}</b> · ${esc(nameOf(r.visit.workerId) || 'no field person yet')} · <a href="/api/visit/${esc(r.id)}.ics?token=${esc(r.token)}">calendar file</a></p>` : '<p class="muted">No visit booked yet.</p>'}
      ${c ? clashBox(c) : ''}
      ${a ? `<div class="row"><select id="vslot" class="grow" aria-label="Visit time">${a.slots.map((s) => `<option value="${esc(s.start)}" ${booked && s.start === r.visit.start ? 'selected' : ''} ${s.free < 1 ? 'disabled' : ''}>${esc(when(s.start))} · ${s.free < 1 ? 'full' : w && !s.freeWorkers.includes(w) ? `${esc(nameOf(w))} busy` : `${s.free} free`}</option>`).join('')}</select>
        <button data-act="bookvisit">${booked ? 'Move visit' : 'Book visit'}</button>${booked ? '<button data-act="cancelvisit">Cancel visit</button>' : ''}</div>` : '<p class="muted">Loading the calendar…</p>'}
      <p class="muted">A free field person is assigned automatically. Nobody is ever booked twice at the same time. Times are ${esc(a?.tz || 'business time')}.</p></div>`;
  }

  function detail() {
    const r = records.find((x) => x.id === sel);
    if (!r) return '<p class="muted">Select a request.</p>';
    const vw = avail?.id === r.id ? avail.visitWorkers : [];
    const workerOptions = team.filter((m) => m.role === 'worker').map((m) => { const v = vw.find((x) => x.id === m.id); return [m.id, `${m.name}${m.skills ? ` (${m.skills})` : ''}${v ? (v.free ? ' · free then' : ` · busy ${when(v.conflict.start)}`) : ''}`]; });
    const link = `${location.origin}/quote#${r.id}.${r.token}`;
    const msg = r.next ? r.next.message.replace('{name}', r.customer.name).replace('{id}', r.id).replace('{total}', money(r.quote.total, r.quote)).replace('{link}', link) : '';
    const as = r.assignees || {}, paid = paidOf(r), balance = Math.max(0, r.quote.total - paid);
    const agents = team.filter((m) => m.phone);
    return `<div class="row"><h2 class="grow">${esc(r.customer.name)}</h2><span class="tag">${esc(r.id)}</span><span class="tag">${esc(r.source)}</span>${r.accountId ? '<span class="tag ok">has account</span>' : ''}</div>
      <p class="muted">${esc(r.customer.phone)} ${esc(r.customer.email)} ${r.address ? `<br>${esc(r.address)}` : ''}${r.preferred ? `<br>Prefers: ${esc(r.preferred)}` : ''}</p>
      <p>${esc(r.job)}</p>${r.referredBy ? `<p class="tag ok">Referred by ${esc(r.referredBy)}</p>` : ''}
      ${triageBox(r)}
      <label for="stage">Queue and status</label>${select('stage', Object.entries(STATUSES).flatMap(([k, list]) => list.map((s) => [`${k}:${s}`, `${QNAME[k]}: ${label(s)}`])), `${r.queue}:${r.status}`)}
      <label class="row" style="text-transform:none"><input type="checkbox" id="notifyCust" checked style="width:auto"> Email the customer about scheduled, started, completed, invoiced and paid</label>

      <div class="sec"><h3>People on this job</h3><div class="three">${ROLES.map((role) => `<div><label for="as-${role}">${role}</label>${select(`as-${role}`, role === 'worker' ? workerOptions : team.filter((m) => m.role === role).map((m) => [m.id, m.name]), as[role] || '', 'Unassigned')}</div>`).join('')}</div>
        ${team.length ? '' : '<p class="muted">Add people in the Team section first.</p>'}
        <label class="row" style="text-transform:none"><input type="checkbox" id="notifyAs" checked style="width:auto"> Text and email new assignees the job details</label>
        <label class="row" style="text-transform:none"><input type="checkbox" id="callAs" style="width:auto"> Also phone the field person with the job (needs Twilio, otherwise simulated)</label>
        <div class="row"><button data-act="assign">Save assignment</button></div>
        ${Object.keys(as).length ? `<label for="nmsg">Send an update to the assigned people</label><div class="row"><input class="grow" id="nmsg" maxlength="300" placeholder="e.g. Customer will be home after 3pm">${Object.keys(as).map((role) => `<button data-act="notify" data-role="${role}">Notify ${esc(nameOf(as[role]) || role)}</button>`).join('')}</div>` : ''}</div>

      ${visitBox(r)}

      <div class="sec"><h3>Contact the customer</h3>
        <div class="row"><select id="ch" style="width:150px" aria-label="Channel"><option value="email">Email</option><option value="sms">SMS</option><option value="call">Call through an agent</option></select><input class="grow" id="subj" maxlength="120" placeholder="Subject" aria-label="Subject"><select id="agent" class="hidden-f" style="width:200px" aria-label="Agent">${agents.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.role)})</option>`).join('') || '<option value="">Add a team member with a phone</option>'}</select></div>
        <textarea id="cmsg" aria-label="Message">${esc(msg)}</textarea>
        <div class="row"><button class="primary" data-act="send">Send</button>${r.customer.phone ? '<button data-act="whatsapp">WhatsApp</button>' : ''}<button data-act="copy">Copy quote link</button></div>
        <p class="muted">Without email and Twilio keys on the server, messages are saved but marked "simulated".</p></div>

      <div class="sec"><h3>Quote</h3>${linesBox('lines-d', r.quote.items)}
        <div class="row"><button data-act="savelines">Save quote lines</button><span class="muted">${esc(r.quote.taxLabel)} ${r.quote.taxRate}%: ${money(r.quote.tax, r.quote)}</span><b class="grow" style="text-align:right">Total ${money(r.quote.total, r.quote)}</b></div></div>

      <div class="sec"><h3>Invoice and payment</h3>
        ${r.invoice ? `<p>${esc(r.invoice.number)} · paid ${money(paid, r.quote)} · balance <b>${money(balance, r.quote)}</b> ${balance === 0 ? '<span class="tag ok">paid</span>' : '<span class="tag warn">payment due</span>'}</p>` : '<p class="muted">No invoice yet.</p>'}
        <div class="row">${r.queue === 'delivery' && !r.invoice ? '<button data-act="invoice">Create invoice</button>' : ''}${r.queue === 'delivery' ? `<input id="payamt" type="number" min="0" step="0.01" value="${balance.toFixed(2)}" style="width:130px" aria-label="Payment amount"><select id="paymethod" style="width:130px" aria-label="Method"><option>cash</option><option>card</option><option>bank transfer</option><option>cheque</option><option>other</option></select><button data-act="pay">Record payment</button>` : '<span class="muted">Move the request to Delivery to invoice it.</span>'}</div></div>

      <div class="sec"><h3>Conversation</h3>${(r.messages || []).map((m) => `<div class="mline ${m.dir}"><small>${m.dir === 'in' ? 'Customer' : 'Us'} · ${esc(m.channel)}${m.auto ? ' · automatic' : ''} · ${esc(new Date(m.at).toLocaleString())}${m.status && m.status !== 'sent' ? ` · ${esc(m.status)}` : ''}</small><br>${m.subject ? `<b>${esc(m.subject)}</b><br>` : ''}${esc(m.text)}</div>`).join('') || '<p class="muted">No messages yet. Customer replies by email or from their account appear here.</p>'}</div>

      ${r.next ? `<div class="sec"><h3>Next step</h3><div class="row"><input class="grow" id="action" value="${esc(r.next.action)}" aria-label="Next action"><input id="due" type="date" value="${esc(r.next.due)}" style="width:170px" aria-label="Due date"><button data-act="next">Save</button></div></div>` : ''}
      ${r.review ? `<div class="sec"><h3>Review</h3><b>${'★'.repeat(r.review.rating)}${'☆'.repeat(5 - r.review.rating)}</b><p>${esc(r.review.text)}</p>${r.review.consent ? `<button data-act="publish">${r.review.published ? 'Remove from website' : 'Publish on website'}</button>` : '<span class="muted">No permission to publish</span>'}</div>` : ''}
      <div class="sec"><h3>Log a call or note</h3><div class="row"><select id="channel" style="width:130px" aria-label="Channel"><option>note</option><option>call</option><option>whatsapp</option><option>email</option><option>sms</option></select><input class="grow" id="note" maxlength="600" aria-label="Note"><button data-act="log">Add</button></div>
        <div class="tl">${[...r.timeline].reverse().map((e) => `<div><span class="tag">${esc(e.type)}</span> ${esc(e.text)}<br><span class="muted">${esc(new Date(e.at).toLocaleString())}</span></div>`).join('')}</div></div>
      <button data-act="delete">Delete request</button>`;
  }

  // ---------- Quote Studio (new quote) ----------
  function newQuote() {
    return `<h1>New quote</h1><div class="card" id="nq"><p class="muted">Build a quote for a customer who called or walked in. Lines are yours to price. If the customer has an account with the same email, it appears there automatically.</p>
      <div class="three"><div><label for="n-name">Customer name</label><input id="n-name" maxlength="80"></div><div><label for="n-phone">Phone</label><input id="n-phone" maxlength="30"></div><div><label for="n-email">Email</label><input id="n-email" maxlength="120"></div></div>
      <div class="three"><div><label for="n-region">Country</label>${select('n-region', REGIONS, 'US')}</div><div><label for="n-address">Address</label><input id="n-address" maxlength="200"></div><div><label for="n-stage">Start as</label>${select('n-stage', [['delivery', 'Delivery (sent to the customer)'], ['lead', 'Lead (draft)']], 'delivery')}</div></div>
      <label for="n-job">Job description</label><textarea id="n-job" maxlength="800"></textarea>
      <div class="row"><button data-act="suggest">Suggest lines from the description</button><span class="muted" id="suggested"></span></div>
      <h3 style="margin-top:14px">Lines</h3>${linesBox('lines-n', [{ description: '', qty: 1, unit: 0 }])}
      <p><button class="primary" data-act="create">Create quote</button></p></div>`;
  }

  // ---------- team ----------
  function teamView() {
    return `<h1>Team</h1><div class="two"><form class="card" id="addmember"><h2>Add a person</h2><label for="t-name">Name</label><input id="t-name" required maxlength="80"><label for="t-role">Role</label>${select('t-role', ROLES.map((r) => [r, r]), 'worker')}
      <label for="t-skills">Skills (field workers), comma separated, e.g. plumbing, hvac</label><input id="t-skills" maxlength="120">
      <label for="t-caluser">Cal.com username (optional, puts their visits on their Cal.com calendar)</label><input id="t-caluser" maxlength="60" placeholder="e.g. ana-fieldwork"><label for="t-calevent">Cal.com event type slug (default field-visit)</label><input id="t-calevent" maxlength="60" placeholder="field-visit">
      <label for="t-phone">Mobile (for SMS and calls, e.g. +15551234567)</label><input id="t-phone" maxlength="30"><label for="t-email">Email</label><input id="t-email" type="email" maxlength="120"><p><button class="primary">Add</button></p></form>
      <div class="card"><h2>People</h2>${team.length ? `<table><tr><th>Name</th><th>Role</th><th>Skills</th><th>Cal.com</th><th>Contact</th><th></th></tr>${team.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.role)}</td><td>${esc(m.skills || '')}</td><td>${esc(m.calUser || '')}</td><td>${esc(m.phone)} ${esc(m.email)}</td><td><button data-act="rmmember" data-id="${esc(m.id)}">Remove</button></td></tr>`).join('')}</table>` : '<p class="muted">No one yet.</p>'}
        <p class="muted">When a field person is double booked, the CRM offers other free people whose skills match the job, and the next free times.</p></div></div>`;
  }

  // ---------- field calendar ----------
  // Week, month or year; every field person or one; who picked up and worked how much in that period.
  const plusDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  const fmtDay = (d, o) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const shiftDate = (d, range, n) => {
    const x = new Date(`${d}T00:00:00Z`);
    if (range === 'day') x.setUTCDate(x.getUTCDate() + n);
    else if (range === 'week') x.setUTCDate(x.getUTCDate() + 7 * n);
    else if (range === 'month') { x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); } else x.setUTCFullYear(x.getUTCFullYear() + n);
    return x.toISOString().slice(0, 10);
  };
  const weekTitle = () => `${fmtDay(wl.from, { month: 'short', day: 'numeric' })} to ${fmtDay(wl.to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const calTitle = () => (wl.view === 'year' ? wl.from.slice(0, 4) : wl.view === 'month' ? fmtDay(wl.from, { month: 'long', year: 'numeric' }) : wl.view === 'day' ? fmtDay(cal.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : weekTitle());
  const calRows = () => {
    const rows = wl.people.filter((p) => !cal.who || p.id === cal.who).map((p) => ({ id: p.id, name: p.name, sub: p.skills }));
    if (!cal.who && (wl.unassigned || !wl.people.length)) rows.push({ id: '', name: 'Unassigned', sub: 'no field person yet' });
    return rows;
  };
  const rowVisits = (row) => wl.visits.filter((v) => (row.id ? v.workerId === row.id : !wl.people.some((p) => p.id === v.workerId)));

  // Google-Calendar-style views. Each field person has a colour; the status is Booked, Done or Unassigned.
  const PALETTE = ['#3ee7ff', '#a78bfa', '#f472b6', '#fb923c', '#34d399', '#60a5fa', '#facc15', '#f87171'], HH = 52;
  const personName = (v) => wl.people.find((p) => p.id === v.workerId)?.name || '';
  const colorOf = (v) => { const i = wl.people.findIndex((p) => p.id === v.workerId); return i < 0 ? 'var(--warn)' : PALETTE[i % PALETTE.length]; };
  const statusOf = (v) => (v.done ? 'Done' : personName(v) ? 'Booked' : 'Unassigned');
  const calVisits = () => calRows().flatMap(rowVisits).sort((a, b) => a.start.localeCompare(b.start));
  const minutes = (s) => Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
  const short = (s) => clock(s).replace(':00', '').replace(' AM', 'a').replace(' PM', 'p');
  const evTip = (v) => `${v.customer}: ${v.job} · ${clock(v.start)} to ${clock(v.end)} · ${personName(v) || 'no field person yet'} · ${statusOf(v)}`;
  function calLegend() {
    const ps = wl.people.filter((p) => !cal.who || p.id === cal.who);
    return `<div class="legend">${ps.map((p) => `<span><i style="background:${colorOf({ workerId: p.id })}"></i>${esc(p.name)}</span>`).join('')}${!cal.who && wl.unassigned ? '<span><i style="background:var(--warn)"></i>Unassigned</span>' : ''}<span class="sep"></span><span><b class="st">Booked</b> person colour</span><span><b class="st done">✓ Done</b> job finished</span><span><b class="st un">Unassigned</b> amber</span></div>`;
  }
  // overlapping visits sit side by side, like Google Calendar
  function lay(evs) {
    const out = []; let cluster = [], ends = [];
    const flush = () => { cluster.forEach((e) => { e.n = ends.length; }); out.push(...cluster); cluster = []; ends = []; };
    for (const e of evs) {
      if (ends.length && ends.every((x) => x <= e.s)) flush();
      let c = ends.findIndex((x) => x <= e.s); if (c < 0) c = ends.length;
      ends[c] = e.e; e.c = c; cluster.push(e);
    }
    flush(); return out;
  }
  // hours down the side, one column per day (7 for a week, 1 for a day); visits are sized by start and end time
  function timeGrid(days, wide) {
    const vs = calVisits().filter((v) => days.some((d) => v.start.startsWith(d))), slots = sched?.slots || [];
    const has = (d) => slots.some((s) => s.start.startsWith(d)), open = (d) => slots.filter((s) => s.start.startsWith(d) && s.free > 0).length;
    const h0 = Math.min(8, ...vs.map((v) => Math.floor(minutes(v.start) / 60))), h1 = Math.max(18, ...vs.map((v) => (v.end.startsWith(v.start.slice(0, 10)) ? Math.ceil(minutes(v.end) / 60) : 24)));
    const hours = Array.from({ length: h1 - h0 }, (_, i) => h0 + i), tall = (h1 - h0) * HH;
    const head = days.map((d) => {
      const n = vs.filter((v) => v.start.startsWith(d)).length, tag = wide ? 'div' : 'button';
      return `<${tag} class="dh ${d === wl.today ? 'today' : ''}" ${wide ? '' : `data-day="${d}" data-to="day"`}><small>${esc(fmtDay(d, { weekday: 'short' }))}</small><b>${Number(d.slice(8))}</b><em>${n ? `${n} booked` : 'no visits'}${has(d) ? ` · ${open(d)} open` : ''}</em></${tag}>`;
    }).join('');
    const cols = days.map((d) => `<div class="tgc ${d === wl.today ? 'today' : ''}" style="height:${tall}px">${lay(vs.filter((v) => v.start.startsWith(d)).map((v) => { const s = minutes(v.start); return { v, s, e: Math.max(s + 30, v.end.startsWith(d) ? minutes(v.end) : h1 * 60) }; })).map(({ v, s, e, c, n }) => `<button class="ev st-${statusOf(v).toLowerCase()}" data-go="${esc(v.id)}" title="${esc(evTip(v))}" style="--pc:${colorOf(v)};top:${((s - h0 * 60) / 60) * HH}px;height:${((e - s) / 60) * HH - 2}px;left:calc(${(c / n) * 100}% + 1px);width:calc(${100 / n}% - 3px)"><b>${v.done ? '✓ ' : ''}${esc(clock(v.start))} to ${esc(clock(v.end))}</b><span>${esc(v.customer)}</span><small>${esc(personName(v) || 'Unassigned')} · ${statusOf(v)}</small>${wide ? `<small>${esc(v.address || v.job)}</small>` : ''}</button>`).join('')}</div>`).join('');
    return `${calLegend()}<div class="tgwrap"><div class="tg ${wide ? 'wide' : ''}" style="--n:${days.length}"><div class="tgh"><div></div>${head}</div><div class="tgb"><div class="tgt" style="height:${tall}px">${hours.map((h) => `<span style="top:${(h - h0) * HH}px">${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}</span>`).join('')}</div>${cols}</div></div></div>`;
  }
  const weekGrid = () => timeGrid(Array.from({ length: 7 }, (_, i) => plusDays(wl.from, i)), false);
  const dayGrid = () => timeGrid([cal.date], true);
  // one box per day with each visit as a chip (time, customer); "+N more" opens the day
  function monthGrid() {
    const vs = calVisits(), cells = [];
    for (let d = plusDays(wl.from, -((new Date(`${wl.from}T00:00:00Z`).getUTCDay() + 6) % 7)); d <= wl.to || cells.length % 7; d = plusDays(d, 1)) cells.push(d);
    return `${calLegend()}<div class="mcal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => `<div class="ch">${n}</div>`).join('')}${cells.map((d) => {
      const inMonth = d >= wl.from && d <= wl.to, day = vs.filter((v) => v.start.startsWith(d));
      return `<div class="mc ${inMonth ? '' : 'out'} ${d === wl.today ? 'today' : ''}"><button class="dn" data-day="${d}" data-to="day" ${inMonth ? '' : 'disabled'}>${Number(d.slice(8))}</button>${day.slice(0, 3).map((v) => `<button class="mchip st-${statusOf(v).toLowerCase()}" data-go="${esc(v.id)}" title="${esc(evTip(v))}" style="--pc:${colorOf(v)}">${v.done ? '✓ ' : ''}<b>${esc(short(v.start))}</b> ${esc(v.customer)}</button>`).join('')}${day.length > 3 ? `<button class="more" data-day="${d}" data-to="day">+${day.length - 3} more</button>` : ''}</div>`;
    }).join('')}</div>`;
  }
  // visits per person per month; click a number to open that month
  function yearGrid() {
    const rows = calRows(), yr = wl.from.slice(0, 4);
    const count = (r, m) => rowVisits(r).filter((v) => v.start.startsWith(`${yr}-${m}`)).length;
    return `<div class="ytab"><table><tr><th></th>${MONTHS.map((m) => `<th>${m}</th>`).join('')}<th>Total</th></tr>${rows.map((r) => `<tr><td><b>${esc(r.name)}</b></td>${MONTHS.map((_, i) => { const m = String(i + 1).padStart(2, '0'), n = count(r, m); return `<td>${n ? `<button class="ycell" data-day="${yr}-${m}-01" data-to="month">${n}</button>` : '<span class="muted">·</span>'}</td>`; }).join('')}<td><b>${rowVisits(r).length}</b></td></tr>`).join('')}</table></div>`;
  }
  function workTable() {
    const ps = wl.people.filter((p) => !cal.who || p.id === cal.who);
    return ps.length ? `<table><tr><th>Person</th><th>Requests picked up</th><th>Visits</th><th>Jobs done</th><th>Revenue from those jobs</th></tr>${ps.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.picked}</td><td>${p.visits}</td><td>${p.done}</td><td>${usd(p.revenue)}</td></tr>`).join('')}</table>` : '<p class="muted">Add people with the worker role in Team to see their workload.</p>';
  }
  function calCard(full) {
    if (!wl) return '<div class="card"><p class="muted">Loading the calendar…</p></div>';
    const tab = (r, l) => `<button data-act="calrange" data-r="${r}" class="${cal.range === r ? 'primary' : ''}">${l}</button>`;
    return `<div class="card"><div class="row"><h2 class="grow">${full ? '' : 'Field calendar · '}${esc(calTitle())}</h2>${tab('day', 'Day')}${tab('week', 'Week')}${tab('month', 'Month')}${tab('year', 'Year')}</div>
      <div class="row cal-bar"><button data-act="calprev">← Earlier</button><button data-act="caltoday">Today</button><button data-act="calnext">Later →</button>
        <span class="grow"></span><label for="calwho" class="muted">Show</label>${select('calwho', [['', 'Everyone'], ...wl.people.map((p) => [p.id, p.name])], cal.who)}${full ? '' : '<button data-nav="schedule">Open full calendar</button>'}</div>
      ${{ day: dayGrid, week: weekGrid, month: monthGrid, year: yearGrid }[wl.view]()}
      <h2 style="margin-top:18px">Who picked up and worked how much · ${esc(wl.view === 'day' ? `week of ${weekTitle()}` : calTitle())}</h2>${workTable()}</div>`;
  }
  function scheduleView() {
    return `<h1>Field calendar</h1>
      <p class="muted">Hours run down the side and each visit is a block sized by its start and end time, coloured by field person. Click a visit to open the job. Times are ${esc(sched?.tz || 'business')} time. This calendar is for the team only; customers never see it.</p>
      ${sched && !sched.workers.length ? '<p class="muted">Add people with the worker role in Team so visits are assigned to a person and double booking is prevented per person.</p>' : ''}
      ${calCard(true)}`;
  }

  // ---------- calls ----------
  function callsView() {
    if (!callLog) return '<h1>Calls</h1><p class="muted">Loading…</p>';
    const s = callLog.setup, live = (on, yes = 'Live', no = 'Simulated') => `<span class="tag ${on ? 'ok' : 'warn'}">${on ? yes : no}</span>`;
    const who = (c) => (c.dir === 'in' ? 'Maya (voice agent)' : nameOf(c.agentId) || (c.agentId === 'crm' ? 'Manager (CRM)' : 'Automation'));
    return `<h1>Calls</h1><div class="two">
      <div class="card"><h2>Phone agent</h2><p>Status ${live(s.voiceReady, 'Ready', 'Not set up')}</p>
        <p class="muted">In Twilio, set your number's "A call comes in" webhook (HTTP POST) to:</p><code>${esc(s.incomingUrl)}?key=YOUR_INBOUND_SECRET</code>
        <p class="muted">and the status callback to:</p><code>${esc(s.statusUrl)}?key=YOUR_INBOUND_SECRET</code>
        <p class="muted">Set INBOUND_SECRET on the server (or TWILIO_AUTH_TOKEN, which Twilio uses to sign its requests).</p></div>
      <div class="card"><h2>Connections</h2><p>SMS and outbound calls (Twilio) ${live(s.twilio)}</p><p>Email (Resend) ${live(s.email)}</p><p>Field calendars (Cal.com) ${live(s.cal)}</p>
        <p>Lead triage ${s.triage ? `<span class="tag ok">${esc(s.triage.provider)} · ${esc(s.triage.model)}</span>` : '<span class="tag">Rules only (free)</span>'}</p>
        <p class="muted">Simulated means the action is saved and logged in the CRM, but nothing is sent to anyone until the keys are added.</p></div></div>
      <div class="card"><h2>Call log</h2>${callLog.calls.length ? `<table><tr><th>When</th><th>Direction</th><th>Caller or number</th><th>Handled by</th><th>Outcome</th><th>Length</th><th></th></tr>${callLog.calls.map((c) => `<tr><td>${esc(new Date(c.at).toLocaleString())}</td><td>${c.dir === 'in' ? 'Inbound' : 'Outbound'}</td><td>${esc(c.name || (c.dir === 'in' ? c.from : c.to) || '')}</td><td>${esc(who(c))}</td><td>${esc(c.dir === 'out' ? `${c.purpose} · ${c.outcome}` : c.outcome.replace('_', ' '))}</td><td>${c.duration ? `${c.duration}s` : ''}</td><td>${c.recId && records.some((r) => r.id === c.recId) ? `<button data-go="${esc(c.recId)}">Open</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">No calls yet.</p>'}</div>`;
  }

  // ---------- customers ----------
  function customersView() {
    const map = new Map();
    for (const r of records) {
      const key = (r.customer.email || r.customer.phone.replace(/\D/g, '') || r.customer.name).toLowerCase();
      const c = map.get(key) || { name: r.customer.name, email: r.customer.email, phone: r.customer.phone, n: 0, last: '', account: false, open: 0 };
      c.n += 1; c.account ||= Boolean(r.accountId); c.open += r.queue === 'delivery' && r.status !== 'paid' ? 1 : 0;
      if (r.updatedAt > c.last) c.last = r.updatedAt;
      map.set(key, c);
    }
    const rows = [...map.values()].sort((a, b) => b.last.localeCompare(a.last));
    return `<h1>Customers</h1><div class="card">${rows.length ? `<table><tr><th>Name</th><th>Contact</th><th>Requests</th><th>Open jobs</th><th>Account</th><th>Last activity</th></tr>${rows.map((c) => `<tr class="click" data-cust="${esc(c.email || c.phone || c.name)}"><td>${esc(c.name)}</td><td>${esc(c.phone)} ${esc(c.email)}</td><td>${c.n}</td><td>${c.open}</td><td>${c.account ? '<span class="tag ok">yes</span>' : ''}</td><td>${esc(new Date(c.last).toLocaleDateString())}</td></tr>`).join('')}</table>` : '<p class="muted">No customers yet.</p>'}</div>`;
  }

  // ---------- reports ----------
  async function runReport() {
    const d = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
    let from = '', to = '';
    if (report.period === 'custom') { from = report.from; to = report.to; }
    else if (report.period !== 'all') { from = report.period === 'month' ? `${today().slice(0, 7)}-01` : d(Number(report.period)); }
    report.stats = await call(`analytics?from=${from}&to=${to}`);
    report.range = { from, to };
    draw();
  }
  function reportRows() {
    const { from, to } = report.range || {};
    return records.filter((r) => (!from || r.createdAt.slice(0, 10) >= from) && (!to || r.createdAt.slice(0, 10) <= to));
  }
  function reportsView() {
    const s = report.stats;
    const k = s?.kpis;
    return `<h1>Reports</h1><div class="report-head"><div><label for="rp">Period</label>${select('rp', [['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']], report.period)}</div>
      <div><label for="rf">From</label><input id="rf" type="date" value="${esc(report.from)}"></div><div><label for="rt">To</label><input id="rt" type="date" value="${esc(report.to)}"></div>
      <button class="primary" data-act="report">Generate report</button>${s ? '<button data-act="print">Print or save as PDF</button><button data-act="csv">Download CSV</button>' : ''}</div>
      ${s ? `<div class="card"><h2>QuoteHawk report</h2><p class="muted">${esc(report.range.from || 'Beginning')} to ${esc(report.range.to || 'today')} · generated ${esc(new Date().toLocaleString())} · amounts in USD</p>
        <div class="kpis">${kpi('Requests', k.requests)}${kpi('Revenue collected', usd(k.revenue), 'good')}${kpi('Outstanding', usd(k.outstanding))}${kpi('Pipeline value', usd(k.pipelineValue))}${kpi('Average job value', usd(k.avgJobValue))}${kpi('Submit rate', `${k.conversionRate}%`)}${kpi('Win rate', `${k.winRate}%`)}${kpi('Average rating', k.reviews ? k.avgRating : '–')}${kpi('Calls in', `${k.callsIn} (${k.callsBooked} booked)`)}${kpi('Calls out', k.callsOut)}${kpi('Visits booked', k.visitsBooked)}${kpi('Spam blocked', k.spamBlocked)}</div>
        <div class="two"><div><h2>Funnel</h2>${bars(s.funnel)}</div><div><h2>Team</h2>${s.team.length ? `<table><tr><th>Name</th><th>Role</th><th>Open</th><th>Done</th><th>Visits</th><th>Calls out</th><th>Revenue</th></tr>${s.team.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.role)}</td><td>${m.open}</td><td>${m.done}</td><td>${m.visits}</td><td>${m.calls}</td><td>${usd(m.revenue)}</td></tr>`).join('')}</table>` : '<p class="muted">No team members.</p>'}</div></div>
        <h2>Requests</h2><table><tr><th>Ref</th><th>Customer</th><th>Stage</th><th>Total</th><th>Paid</th><th>Assigned</th></tr>${reportRows().map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.customer.name)}</td><td>${esc(QNAME[r.queue])}: ${esc(label(r.status))}</td><td>${money(r.quote.total, r.quote)}</td><td>${money(paidOf(r), r.quote)}</td><td>${esc(Object.values(r.assignees || {}).map(nameOf).join(', '))}</td></tr>`).join('')}</table></div>` : '<p class="muted">Choose a period and generate the report.</p>'}`;
  }
  function csv() {
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [['Reference', 'Queue', 'Status', 'Name', 'Phone', 'Email', 'Job', 'Total', 'Paid', 'Currency', 'Worker', 'Manager', 'Finance', 'Next step', 'Due', 'Created'],
      ...reportRows().map((r) => [r.id, r.queue, r.status, r.customer.name, r.customer.phone, r.customer.email, r.job, r.quote.total, paidOf(r), r.quote.currency, nameOf(r.assignees?.worker), nameOf(r.assignees?.manager), nameOf(r.assignees?.finance), r.next?.action, r.next?.due, r.createdAt])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map((x) => x.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = `quotehawk-${today()}.csv`; a.click();
  }

  // ---------- actions ----------
  // Sends one or more changes in order (e.g. assign a person, then book the visit with them).
  const update = (...bodies) => guard(async () => {
    let r;
    for (const body of bodies) {
      r = await call(`records/${sel}`, { body });
      records = records.map((x) => (x.id === r.id ? r : x));
    }
    clash = null; tryStart = null;
    if (!bodies.every((b) => b.markRead)) view = ['dashboard', 'all', 'inbox', 'schedule', 'calls'].includes(view) ? view : r.spam ? 'spam' : r.queue;
    stats = await call('analytics');
    draw();
    loadAvail();
    loadSched();
  });

  $('login').addEventListener('submit', async (e) => {
    e.preventDefault(); $('lerr').textContent = '';
    try { token = (await api('admin/login', { body: { password: $('pw').value } })).token; sessionStorage.setItem('qh-admin', token); $('pw').value = ''; load(); }
    catch (x) { $('lerr').textContent = x.message; }
  });
  $('logout').addEventListener('click', signOut);
  $('refresh').addEventListener('click', load);
  $('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) go(b.dataset.v); });

  const main = $('main');
  main.addEventListener('input', (e) => { if (e.target.id === 'search') { search = e.target.value; const pos = e.target.selectionStart; $('list').innerHTML = records.filter((r) => inView(r) && `${r.id} ${r.customer.name} ${r.customer.phone} ${r.customer.email} ${r.job}`.toLowerCase().includes(search.toLowerCase())).map(item).join('') || '<p class="muted">Nothing here yet.</p>'; e.target.setSelectionRange(pos, pos); } });
  main.addEventListener('change', (e) => {
    if (e.target.id === 'stage') { const [q, status] = e.target.value.split(':'); update({ queue: q, status, notifyCustomer: $('notifyCust').checked }); }
    if (e.target.id === 'ch') { const c = e.target.value; $('subj').classList.toggle('hidden-f', c !== 'email'); $('agent').classList.toggle('hidden-f', c !== 'call'); $('cmsg').classList.toggle('hidden-f', c === 'call'); }
    if (e.target.id === 'calwho') { cal.who = e.target.value; draw(); }
    if (e.target.id === 'rp') report.period = e.target.value;
    if (e.target.id === 'rf') report.from = e.target.value;
    if (e.target.id === 'rt') report.to = e.target.value;
  });
  main.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'addmember') guard(async () => { await call('team', { body: { name: $('t-name').value, role: $('t-role').value, skills: $('t-skills').value, calUser: $('t-caluser').value, calEvent: $('t-calevent').value, phone: $('t-phone').value, email: $('t-email').value } }); team = await call('team'); stats = await call('analytics'); draw(); });
  });
  main.addEventListener('click', (e) => {
    const row = e.target.closest('[data-cust]');
    if (row) { view = 'all'; sel = null; search = row.dataset.cust; return draw(); }
    const dayBtn = e.target.closest('[data-day]');
    if (dayBtn) { cal.range = dayBtn.dataset.to; cal.date = dayBtn.dataset.day; return loadSched(); }
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) return go(navBtn.dataset.nav);
    const goBtn = e.target.closest('[data-go]');
    if (goBtn) { const g = records.find((r) => r.id === goBtn.dataset.go); return go(g.spam ? 'spam' : g.queue, g.id); }
    const it = e.target.closest('.item[data-id]');
    if (it) { sel = it.dataset.id; clash = null; avail = null; loadAvail(); const r = records.find((x) => x.id === sel); if (r.unread) return update({ markRead: true }); $('detail').innerHTML = detail(); document.querySelectorAll('.item').forEach((b) => b.classList.toggle('sel', b.dataset.id === sel)); return; }
    const act = e.target.dataset.act;
    if (!act) return;
    const r = records.find((x) => x.id === sel);
    if (act === 'addline') return document.getElementById(e.target.dataset.box).insertAdjacentHTML('beforeend', lineRow({ description: '', qty: 1, unit: 0 }));
    if (act === 'rmline') return e.target.closest('.eline').remove();
    if (act === 'suggest') return guard(async () => { const out = await call('suggest', { body: { job: $('n-job').value, region: $('n-region').value } }); $('lines-n').innerHTML = out.items.map(lineRow).join(''); $('suggested').textContent = `Suggested by ${out.source === 'ai' ? 'AI' : 'keyword matching'}. Check the prices.`; });
    if (act === 'create') return guard(async () => {
      const rec = await call('records', { body: { name: $('n-name').value, phone: $('n-phone').value, email: $('n-email').value, job: $('n-job').value, region: $('n-region').value, address: $('n-address').value, stage: $('n-stage').value, items: readLines('lines-n') } });
      records.unshift(rec); stats = await call('analytics'); go(rec.queue, rec.id);
    });
    if (act === 'rmmember') return guard(async () => { await call(`team/${e.target.dataset.id}`, { method: 'DELETE' }); team = await call('team'); draw(); });
    if (act === 'calrange') { cal.range = e.target.dataset.r; return loadSched(); }
    if (act === 'calprev' || act === 'calnext') { cal.date = shiftDate(cal.date || wl.today, cal.range, act === 'calnext' ? 1 : -1); return loadSched(); }
    if (act === 'caltoday') { cal.date = ''; return loadSched(); }
    if (act === 'report') return guard(runReport);
    if (act === 'print') return window.print();
    if (act === 'csv') return csv();
    if (!r) return;
    const digits = r.customer.phone.replace(/\D/g, ''), text = $('cmsg')?.value || '';
    if (act === 'assign') return update({ assign: Object.fromEntries(ROLES.map((role) => [role, $(`as-${role}`).value])), notifyAssignees: $('notifyAs').checked, ...($('callAs').checked && $('as-worker').value && { callAssignee: 'worker' }) });
    if (act === 'bookvisit') { tryStart = $('vslot').value; return update({ visit: { start: tryStart } }); }
    if (act === 'cancelvisit') return update({ visit: null });
    if (act === 'alt-slot') { tryStart = e.target.dataset.s; return update({ visit: { start: tryStart } }); }
    if (act === 'alt-worker') { const assign = { assign: { worker: e.target.dataset.w } }; tryStart = clash?.start || null; return update(...(tryStart ? [assign, { visit: { start: tryStart } }] : [assign])); }
    if (act === 'spam') return update({ spam: true });
    if (act === 'notspam') return update({ spam: false });
    if (act === 'retriage') return update({ triage: true });
    if (act === 'notify') return update({ notify: { role: e.target.dataset.role, text: $('nmsg').value } });
    if (act === 'send') { const channel = $('ch').value; return update({ contact: channel === 'call' ? { channel, agent: $('agent').value } : { channel, subject: $('subj').value, text } }); }
    if (act === 'savelines') return update({ items: readLines('lines-d') });
    if (act === 'invoice') return update({ queue: 'delivery', status: 'invoiced', notifyCustomer: $('notifyCust').checked });
    if (act === 'pay') return update({ payment: { amount: $('payamt').value, method: $('paymethod').value } });
    if (act === 'publish') return update({ publishReview: !r.review.published });
    if (act === 'next') return update({ next: { action: $('action').value, due: $('due').value } });
    if (act === 'log') return update({ log: { channel: $('channel').value, text: $('note').value } });
    if (act === 'delete') { if (confirm(`Delete ${r.id} for good?`)) guard(async () => { await call(`records/${sel}`, { method: 'DELETE' }); sel = null; await load(); }); return; }
    if (act === 'copy') return guard(async () => { await navigator.clipboard.writeText(`${location.origin}/quote#${r.id}.${r.token}`); e.target.textContent = 'Copied ✓'; });
    if (act === 'whatsapp') { window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); update({ log: { channel: 'whatsapp', text: `Opened WhatsApp draft: ${text}`.slice(0, 600) } }); }
  });
  if (token) load();
})();
