(() => {
  const { api, esc, money } = window.QH;
  const $ = (id) => document.getElementById(id);
  const STATUSES = { lead: ['new', 'contacted', 'qualified', 'lost'], delivery: ['new', 'confirmed', 'scheduled', 'in_progress', 'completed', 'invoiced', 'paid'], exception: ['review', 'awaiting_customer', 'rejected'] };
  const QNAME = { lead: 'Leads', delivery: 'Delivery', exception: 'Exceptions' };
  const ROLES = ['worker', 'manager', 'finance'];
  const RLABEL = { worker: 'Field Technician', manager: 'Manager', finance: 'Finance' }; // the stored role id stays 'worker'
  const REGIONS = [['US', 'United States'], ['IN', 'India'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['DE', 'Germany'], ['ES', 'Spain'], ['AU', 'Australia']];
  const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n || 0);
  let token = sessionStorage.getItem('qh-admin'), me = null, usersData = null, bizData = null, newPass = null, dash = { week: false, more: false }, records = [], team = [], profiles = [], openPf = '', stats = null, view = 'dashboard', sel = null, search = '';
  let avail = null, clash = null, tryStart = null, sched = null, wl = null, callLog = null, cal = { range: 'week', date: '', who: '', day: '', book: '' };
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

  function signOut() { token = null; me = null; sessionStorage.removeItem('qh-admin'); records = []; $('shell').classList.add('hidden'); $('chg').classList.add('hidden'); $('login').classList.remove('hidden'); }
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
    if (view === 'calendar' || view === 'dashboard') draw();
  });
  const loadCalls = () => guard(async () => { callLog = await call('calls'); if (view === 'calls') draw(); });
  const LV = { superadmin: 'Owner', admin: 'Admin', manager: 'Assignment manager', agent: 'Customer service agent', finance: 'Finance', viewer: 'View only' };
  const loadBiz = () => guard(async () => { bizData = await call('business'); bizData.storage = await call('storage'); if (view === 'business') draw(); });
  const loadUsers = () => guard(async () => { usersData = await call('users'); if (view === 'users') draw(); });
  const load = () => guard(async () => {
    me = await call('me');
    $('login').classList.add('hidden');
    if (me.mustChange) { $('shell').classList.add('hidden'); $('chg').classList.remove('hidden'); return; } // first sign-in: choose a password
    $('chg').classList.add('hidden');
    [records, team, stats, profiles] = await Promise.all([call('records'), call('team'), call('analytics'), call('team/profiles')]);
    if (!me.nav.includes(view)) view = 'dashboard';
    $('who').textContent = me.name === LV[me.level] ? me.name : `${me.name} · ${LV[me.level] || me.level}`;
    $('shell').classList.remove('hidden');
    draw();
    if (view === 'calendar' || view === 'dashboard') loadSched();
    if (view === 'calls') loadCalls();
    if (view === 'users') loadUsers();
    if (view === 'business') loadBiz();
  });
  const go = (v, id = null) => {
    view = v; sel = id; search = ''; clash = null; avail = null; draw();
    if (id) { loadAvail(); if (records.find((r) => r.id === id)?.unread) update({ markRead: true }); }
    if (v === 'calendar' || v === 'dashboard') loadSched();
    if (v === 'calls') loadCalls();
    if (v === 'users') loadUsers();
    if (v === 'business') loadBiz();
    if (v === 'team') guard(async () => { profiles = await call('team/profiles'); if (view === 'team') draw(); });
  };

  // ---------- shared pieces ----------
  const NAV = [['dashboard', 'Dashboard'], ['calendar', 'Calendar'], ['lead', 'Leads'], ['delivery', 'Delivery'], ['exception', 'Exceptions'], ['spam', 'Spam'], ['all', 'All requests'], ['inbox', 'Inbox'], ['calls', 'Calls'], ['customers', 'Customers'], ['new', 'New quote'], ['team', 'Team'], ['reports', 'Reports'], ['users', 'Users'], ['business', 'Business']];
  function drawNav() {
    const n = (q) => records.filter((r) => r.queue === q && !r.spam && !['lost', 'rejected', 'paid'].includes(r.status)).length;
    const counts = { lead: n('lead'), delivery: n('delivery'), exception: n('exception'), spam: records.filter((r) => r.spam).length, inbox: records.filter((r) => r.unread).length };
    $('nav').innerHTML = NAV.filter(([k]) => !me || me.nav.includes(k)).map(([k, l]) => `<button data-v="${k}" class="${k === view ? 'on' : ''}"><span>${l}</span>${counts[k] !== undefined ? `<span class="count ${k === 'inbox' || k === 'exception' ? (counts[k] ? 'hot' : '') : ''}">${counts[k]}</span>` : ''}</button>`).join('');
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
    else if (view === 'users') main.innerHTML = usersView();
    else if (view === 'business') main.innerHTML = businessView();
    else if (view === 'new') main.innerHTML = newQuote();
    else if (view === 'team') main.innerHTML = teamView();
    else if (view === 'calendar') main.innerHTML = calendarView();
    else if (view === 'calls') main.innerHTML = callsView();
    else if (view === 'customers') main.innerHTML = customersView();
    else if (view === 'reports') main.innerHTML = reportsView();
    else main.innerHTML = listView();
    if (me && !me.write) main.insertAdjacentHTML('afterbegin', '<p class="alert"><b>View only.</b> Your access level can look at everything on these pages but cannot change anything.</p>');
  }

  // ---------- dashboard ----------
  const weekStart = (d) => plusDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
  const FINISHED = ['completed', 'invoiced', 'paid'];
  const wkSum = (n) => `${n} visit${n === 1 ? '' : 's'}`;
  function dashboard() {
    const k = stats.kpis, months = stats.monthly, top = Math.max(1, ...months.map((m) => m.revenue));
    const attention = records.filter((r) => !r.spam && (r.unread || isDue(r) || (r.queue === 'exception' && r.status === 'review')));
    const c = stats.calls, p = stats.priority;
    const t = wl?.today || today(), days = Array.from({ length: 7 }, (_, i) => plusDays(weekStart(t), i));
    const vs = records.filter((r) => !r.spam && r.visit?.status === 'booked' && days.includes(r.visit.start.slice(0, 10)));
    const done = vs.filter((r) => FINISHED.includes(r.status)).length, un = vs.filter((r) => !r.visit.workerId);
    const fresh = records.filter((r) => !r.spam && days.includes(r.createdAt.slice(0, 10))).length;
    return `<h1>Dashboard</h1>
      <div class="kpis big">${kpi('Revenue collected', usd(k.revenue), 'good')}${kpi('Outstanding invoices', usd(k.outstanding), k.outstanding ? 'warn' : '')}${kpi('Needs attention', attention.length, attention.length ? 'bad' : 'good')}${kpi('Visits this week', vs.length)}</div>
      <div class="card"><h2>Needs attention</h2>${attention.slice(0, 6).map((r) => `<button class="item" data-go="${esc(r.id)}"><b>${esc(r.customer.name)}</b> <span class="tag">${esc(QNAME[r.queue])}</span> ${r.unread ? '<span class="tag dot">new message</span>' : ''} ${isDue(r) ? `<span class="tag warn">${esc(r.next.action)}</span>` : ''} ${r.queue === 'exception' ? `<span class="tag bad">${esc(r.reasons[0] || 'review')}</span>` : ''}</button>`).join('') || '<p class="muted">Nothing needs attention. 🎉</p>'}${attention.length > 6 ? `<p class="muted">and ${attention.length - 6} more in Leads, Exceptions and Inbox.</p>` : ''}</div>
      <details class="card fold" data-dash="week" ${dash.week ? 'open' : ''}><summary><b>This week</b> <span class="muted">${wkSum(vs.length)} · ${done} done · ${un.length} without a field person · ${fresh} new request${fresh === 1 ? '' : 's'}</span></summary>
        <div class="wkdays">${days.map((d) => { const n = vs.filter((r) => r.visit.start.startsWith(d)); return `<button class="wkday ${d === t ? 'today' : ''}" data-pick="${d}"><small>${esc(fmtDay(d, { weekday: 'short' }))}</small><b>${n.length}</b><em>${n.length ? `${n.filter((r) => FINISHED.includes(r.status)).length} done` : 'free'}</em></button>`; }).join('')}</div>
        ${un.length ? `<h3 style="margin-top:14px">Still needs a field person</h3>${un.map((r) => `<button class="item" data-go="${esc(r.id)}"><b>${esc(r.customer.name)}</b> · ${esc(when(r.visit.start))}</button>`).join('')}` : ''}
        <p><button data-nav="calendar">Open the calendar</button></p></details>
      <details class="card fold" data-dash="more" ${dash.more ? 'open' : ''}><summary><b>More detail</b> <span class="muted">all numbers, funnel, revenue by month, team and calls</span></summary>
      <div class="kpis">${kpi('Pipeline value', usd(k.pipelineValue))}${kpi('Average job value', usd(k.avgJobValue))}${kpi('Quote to submit rate', `${k.conversionRate}%`)}${kpi('Win rate (paid)', `${k.winRate}%`)}
        ${kpi('Open leads', k.openLeads)}${kpi('In delivery', k.inDelivery)}${kpi('Exceptions', k.openExceptions, k.openExceptions ? 'bad' : '')}${kpi('Follow-ups due', k.followUpsDue, k.followUpsDue ? 'warn' : '')}
        ${kpi('Unread messages', k.unreadMessages, k.unreadMessages ? 'bad' : '')}${kpi('Average rating', k.reviews ? `${k.avgRating} ★ (${k.reviews})` : 'No reviews yet')}${kpi('Hot leads', k.hot, k.hot ? 'bad' : '')}${kpi('Spam blocked', k.spamBlocked)}
        ${kpi('Visits booked', k.visitsBooked)}${kpi('Calls answered by Maya', `${k.callsIn} · ${k.callBookingRate}% booked`)}</div>
      <p class="muted">Money is reported in USD. Other currencies are converted at the fixed rates in the pricing table.</p>
      <div class="two">
        <div class="card"><h2>Funnel</h2>${bars(stats.funnel)}</div>
        <div class="card"><h2>Revenue by month</h2>${months.length ? `<div class="months">${months.map((m) => `<div><span>${usd(m.revenue)}</span><i style="height:${Math.max(2, (m.revenue / top) * 100)}%"></i><span>${esc(m.month.slice(2))}</span></div>`).join('')}</div>` : '<p class="muted">No payments recorded yet.</p>'}</div>
      </div>
      <div class="two">
        <div class="card"><h2>Team workload</h2>${stats.team.length ? `<table><tr><th>Name</th><th>Role</th><th>Open</th><th>Done</th><th>Visits</th><th>Calls made</th><th>Revenue</th></tr>${stats.team.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(RLABEL[m.role] || m.role)}</td><td>${m.open}</td><td>${m.done}</td><td>${m.visits}</td><td>${m.calls}</td><td>${usd(m.revenue)}</td></tr>`).join('')}</table>` : '<p class="muted">Add team members in the Team section, then assign them to jobs.</p>'}
          <h2 style="margin-top:18px">Where requests come from</h2>${bars(Object.entries(stats.bySource))}</div>
        <div class="card"><h2>Calls per person</h2><table><tr><th>Who</th><th>Calls in</th><th>Booked</th><th>Calls out</th></tr>${c.byAgent.map((a) => `<tr><td>${esc(a.name)}</td><td>${a.inbound}</td><td>${a.booked}</td><td>${a.outbound}</td></tr>`).join('')}</table>
          <p class="muted">Average inbound call: ${k.avgCallSeconds}s. Calls to field people about new jobs count under who made them.</p></div>
      </div>
      <div class="two">
        <div class="card"><h2>Lead quality</h2>${bars([['Hot', p.hot], ['Warm', p.warm], ['Cold', p.cold], ['Not scored', p.unscored], ['Spam', p.spam]])}</div>
        <div class="card"><h2>By stage</h2><div class="row">${stats.byStatus.map((s) => `<span class="tag">${esc(QNAME[s.queue])}: ${esc(label(s.status))} · ${s.count}</span>`).join('') || '<span class="muted">No requests yet.</span>'}</div></div>
      </div></details>`;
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
    const workerOptions = team.filter((m) => m.role === 'worker').map((m) => { const v = vw.find((x) => x.id === m.id); const pf = profiles.find((x) => x.id === m.id); return [m.id, `${m.name}${m.skills ? ` (${m.skills})` : ''}${pf?.count ? ` · ★${pf.rating}` : ''}${v ? (v.free ? ' · free then' : ` · busy ${when(v.conflict.start)}`) : ''}`]; });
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

      <div class="sec"><h3>People on this job</h3><div class="three">${ROLES.map((role) => `<div><label for="as-${role}">${RLABEL[role]}</label>${select(`as-${role}`, role === 'worker' ? workerOptions : team.filter((m) => m.role === role).map((m) => [m.id, m.name]), as[role] || '', 'Unassigned')}</div>`).join('')}</div>
        ${team.length ? '' : '<p class="muted">Add people in the Team section first.</p>'}
        <label class="row" style="text-transform:none"><input type="checkbox" id="notifyAs" checked style="width:auto"> Text and email new assignees the job details</label>
        <label class="row" style="text-transform:none"><input type="checkbox" id="callAs" style="width:auto"> Also phone the field person with the job (needs Twilio, otherwise simulated)</label>
        <div class="row"><button data-act="assign">Save assignment</button></div>
        ${Object.keys(as).length ? `<label for="nmsg">Send an update to the assigned people</label><div class="row"><input class="grow" id="nmsg" maxlength="300" placeholder="e.g. Customer will be home after 3pm">${Object.keys(as).map((role) => `<button data-act="notify" data-role="${role}">Notify ${esc(nameOf(as[role]) || role)}</button>`).join('')}</div>` : ''}</div>

      ${visitBox(r)}

      <div class="sec"><h3>Contact the customer</h3>
        <div class="row"><select id="ch" style="width:150px" aria-label="Channel"><option value="email">Email</option><option value="sms">SMS</option><option value="call">Call through an agent</option></select><input class="grow" id="subj" maxlength="120" placeholder="Subject" aria-label="Subject"><select id="agent" class="hidden-f" style="width:200px" aria-label="Agent">${agents.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(RLABEL[m.role] || m.role)})</option>`).join('') || '<option value="">Add a team member with a phone</option>'}</select></div>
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
  const tenure = (mo) => (mo < 1 ? 'New this month' : mo < 12 ? `${mo} mo` : `${Math.floor(mo / 12)} yr${mo >= 24 ? 's' : ''}${mo % 12 ? ` ${mo % 12} mo` : ''}`);
  const starRow = (n) => `<span class="stars" role="img" aria-label="${n} out of 5 stars">${'★'.repeat(Math.round(n))}<i>${'★'.repeat(5 - Math.round(n))}</i></span>`;
  const sinceOf = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' }) : '');
  function pfCard(m, i) {
    const open = openPf === m.id, skills = String(m.skills || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const max = Math.max(1, ...m.dist);
    return `<article class="pf ${open ? 'open' : ''}" style="--pc:${PALETTE[i % PALETTE.length]}">
      <div class="pf-head">${m.photo ? `<img class="pf-ava" src="/api/team/photo/${esc(m.id)}?v=${esc(m.photoAt)}" alt="Photo of ${esc(m.name)}">` : `<span class="pf-ava" aria-hidden="true">${esc(m.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>`}<div><h3>${esc(m.name)} ${m.demo ? '<span class="tag">Sample</span>' : ''}</h3><div class="muted">${esc(RLABEL[m.role] || m.role)}${m.area ? ` · ${esc(m.area)}` : ''}</div></div></div>
      <div class="pf-rate">${starRow(m.rating)} <b>${m.count ? m.rating.toFixed(1) : '–'}</b> <span class="muted">${m.count} review${m.count === 1 ? '' : 's'}</span></div>
      <div class="pf-meta"><span><b>${tenure(m.months)}</b> with QuoteHawk${m.since ? ` <small class="muted">since ${esc(sinceOf(m.since))}</small>` : ''}</span><span><b>${m.done}</b> jobs done <small class="muted">· ${m.jobs} assigned</small></span></div>
      ${skills.length ? `<div class="pf-tags">${skills.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}
      ${m.bio ? `<p class="muted">${esc(m.bio)}</p>` : ''}
      ${m.role === 'worker' && !m.photo ? '<p class="muted"><small>No photo yet. Customers see the technician\'s photo in their booking email, for their safety.</small></p>' : ''}
      <div class="row"><button data-act="pfopen" data-id="${esc(m.id)}">${open ? 'Hide' : 'Show'} profile and reviews</button>${me.team ? `<button data-act="pickphoto" data-id="${esc(m.id)}">${m.photo ? 'Change photo' : 'Upload photo'}</button>${m.photo ? `<button data-act="rmphoto" data-id="${esc(m.id)}">Remove photo</button>` : ''}` : ''}${me.team ? `<button data-act="rmmember" data-id="${esc(m.id)}">Remove</button>` : ''}</div>
      ${open ? `<div class="pf-more">
        <div class="pf-dist">${m.dist.map((n, k) => `<div><span>${5 - k}★</span><i style="width:${(n / max) * 100}%"></i><b>${n}</b></div>`).join('')}</div>
        <p class="muted">${[m.phone, m.email, m.calUser && `Cal.com: ${m.calUser}`].filter(Boolean).map(esc).join(' · ') || 'No contact details.'}</p>
        <h4>Customer reviews of their work</h4>
        ${m.reviews.length ? m.reviews.map((r) => `<div class="pf-rv"><div>${starRow(r.rating)} <b>${esc(r.name)}</b> <small class="muted">${esc(r.job || '')} · ${esc((r.at || '').slice(0, 10))}</small> ${r.sample ? '<span class="tag">Sample</span>' : r.published ? '<span class="tag ok">Published</span>' : '<span class="tag">Private</span>'}${r.id ? ` <button data-go="${esc(r.id)}">Open job</button>` : ''}</div><p>${esc(r.text)}</p></div>`).join('') : '<p class="muted">No reviews yet. They appear here when customers rate this person\'s finished jobs.</p>'}
      </div>` : ''}
    </article>`;
  }
  function teamView() {
    const demo = team.some((m) => m.demo);
    return `<h1>Team</h1>
      ${me.team ? '' : '<p class="alert"><b>Profiles only.</b> Your access level can see the team but not change it.</p>'}
      <div class="row ${me.team ? '' : 'hidden-f'}" style="margin-bottom:12px"><button class="primary" data-act="${demo ? 'rmdemo' : 'demoteam'}">${demo ? 'Remove the sample field team' : 'Add a sample field team'}</button><span class="muted grow">Sample people have profiles, work areas, years with QuoteHawk and sample reviews so you can try the CRM. They have no phone or email, so nothing is sent to them.</span></div>
      <input type="file" id="photo-in" accept="image/jpeg,image/png,image/webp" hidden>
      ${profiles.length ? `<div class="pfgrid">${profiles.map(pfCard).join('')}</div>` : '<div class="card"><p class="muted">No one yet. Add a person below, or add a sample field team.</p></div>'}
      <p class="muted">When a field person is double booked, the CRM offers other free people whose skills match the job, and the next free times. Stars come from customers' reviews of the jobs they were assigned.</p>
      <form class="card ${me.team ? '' : 'hidden-f'}" id="addmember" style="max-width:680px"><h2>Add a person</h2><label for="t-name">Name</label><input id="t-name" required maxlength="80"><label for="t-role">Role</label>${select('t-role', ROLES.map((r) => [r, RLABEL[r]]), 'worker')}
      <label for="t-skills">Expertise (field technicians), comma separated, e.g. plumbing, hvac</label><input id="t-skills" maxlength="120">
      <label for="t-area">Work area, e.g. Brooklyn and Queens</label><input id="t-area" maxlength="120">
      <label for="t-since">Started with QuoteHawk (defaults to today)</label><input id="t-since" type="date">
      <label for="t-bio">About them (short). Add their photo afterwards from their card.</label><input id="t-bio" maxlength="300">
      <label for="t-caluser">Cal.com username (optional, puts their visits on their Cal.com calendar)</label><input id="t-caluser" maxlength="60" placeholder="e.g. ana-fieldwork"><label for="t-calevent">Cal.com event type slug (default field-visit)</label><input id="t-calevent" maxlength="60" placeholder="field-visit">
      <label for="t-phone">Mobile (for SMS and calls, e.g. +15551234567)</label><input id="t-phone" maxlength="30"><label for="t-email">Email</label><input id="t-email" type="email" maxlength="120"><p><button class="primary">Add</button></p></form>`;
  }
  // Shrinks a chosen photo to a 256px square JPEG so it uploads fast and loads quickly in an email.
  async function shrink(file) {
    let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('Choose a JPEG, PNG or WebP photo.'); }
    const side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = c.height = 256;
    c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
    return c.toDataURL('image/jpeg', 0.85);
  }
  const reloadTeam = async () => { [team, profiles, stats] = await Promise.all([call('team'), call('team/profiles'), call('analytics')]); };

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
      return `<${tag} class="dh ${d === wl.today ? 'today' : ''} ${d === pickedDay() ? 'pick' : ''}" ${wide ? '' : `data-pick="${d}"`}><small>${esc(fmtDay(d, { weekday: 'short' }))}</small><b>${Number(d.slice(8))}</b><em>${n ? `${n} booked` : 'no visits'}${has(d) ? ` · ${open(d)} open` : ''}</em></${tag}>`;
    }).join('');
    const cols = days.map((d) => `<div class="tgc ${d === wl.today ? 'today' : ''}" style="height:${tall}px">${lay(vs.filter((v) => v.start.startsWith(d)).map((v) => { const s = minutes(v.start); return { v, s, e: Math.max(s + 30, v.end.startsWith(d) ? minutes(v.end) : h1 * 60) }; })).map(({ v, s, e, c, n }) => `<button class="ev st-${statusOf(v).toLowerCase()} ${cal.book === v.id ? 'sel' : ''}" data-bk="${esc(v.id)}" title="${esc(evTip(v))}" style="--pc:${colorOf(v)};top:${((s - h0 * 60) / 60) * HH}px;height:${((e - s) / 60) * HH - 2}px;left:calc(${(c / n) * 100}% + 1px);width:calc(${100 / n}% - 3px)"><b>${v.done ? '✓ ' : ''}${esc(clock(v.start))} to ${esc(clock(v.end))}</b><span>${esc(v.customer)}</span><small>${esc(personName(v) || 'Unassigned')} · ${statusOf(v)}</small>${wide ? `<small>${esc(v.address || v.job)}</small>` : ''}</button>`).join('')}</div>`).join('');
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
      return `<div class="mc ${inMonth ? '' : 'out'} ${d === wl.today ? 'today' : ''} ${d === pickedDay() ? 'pick' : ''}"><button class="dn" data-pick="${d}" ${inMonth ? '' : 'disabled'}>${Number(d.slice(8))}</button>${day.slice(0, 3).map((v) => `<button class="mchip st-${statusOf(v).toLowerCase()} ${cal.book === v.id ? 'sel' : ''}" data-bk="${esc(v.id)}" title="${esc(evTip(v))}" style="--pc:${colorOf(v)}">${v.done ? '✓ ' : ''}<b>${esc(short(v.start))}</b> ${esc(v.customer)}</button>`).join('')}${day.length > 3 ? `<button class="more" data-pick="${d}">+${day.length - 3} more</button>` : ''}</div>`;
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
    return ps.length ? `<table><tr><th>Person</th><th>Requests picked up</th><th>Visits</th><th>Jobs done</th><th>Revenue from those jobs</th></tr>${ps.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.picked}</td><td>${p.visits}</td><td>${p.done}</td><td>${usd(p.revenue)}</td></tr>`).join('')}</table>` : '<p class="muted">Add people with the Field Technician role in Team to see their workload.</p>';
  }
  function calCard() {
    if (!wl) return '<div class="card"><p class="muted">Loading the calendar…</p></div>';
    const tab = (r, l) => `<button data-act="calrange" data-r="${r}" class="${cal.range === r ? 'primary' : ''}">${l}</button>`;
    return `<div class="card"><div class="row"><h2 class="grow">${esc(calTitle())}</h2>${tab('day', 'Day')}${tab('week', 'Week')}${tab('month', 'Month')}${tab('year', 'Year')}</div>
      <div class="row cal-bar"><button data-act="calprev">← Earlier</button><button data-act="caltoday">Today</button><button data-act="calnext">Later →</button>
        <span class="grow"></span><label for="calwho" class="muted">Show</label>${select('calwho', [['', 'Everyone'], ...wl.people.map((p) => [p.id, p.name])], cal.who)}</div>
      ${{ day: dayGrid, week: weekGrid, month: monthGrid, year: yearGrid }[wl.view]()}
      <h2 style="margin-top:18px">Who picked up and worked how much · ${esc(wl.view === 'day' ? `week of ${weekTitle()}` : calTitle())}</h2>${workTable()}</div>`;
  }
  const pickedDay = () => cal.day || cal.date || wl.today;
  const payState = (r) => { const paid = paidOf(r), total = r.quote.total; return paid >= total && total > 0 ? ['Paid in full', 'ok'] : paid > 0 ? ['Part paid', 'warn'] : r.status === 'invoiced' ? ['Invoice sent, unpaid', 'warn'] : ['Not paid yet', '']; };
  const stamp = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const BY = { voice: 'Maya on a phone call', crm: 'the CRM' };
  function bookingDetail(v, r) {
    const [ps, pc] = payState(r), paid = paidOf(r), left = r.quote.total - paid, who = personName(v), by = r.assignedBy?.worker, at = stamp(r.assignedAt?.worker);
    const f = (k, val) => `<div><dt>${k}</dt><dd>${val}</dd></div>`;
    return `<dl class="bkd">
      ${f('Status', `<span class="tag st">${statusOf(v)}</span> ${esc(QNAME[r.queue])}: ${esc(label(r.status))}`)}
      ${f('Visit', `${esc(when(v.start))} to ${esc(clock(v.end))} · booked by ${esc(BY[r.visit?.by] || 'the customer')}`)}
      ${f('Assigned to', who ? `<b>${esc(who)}</b>` : '<span class="tag warn">Nobody yet</span>')}
      ${f('Assigned by', who ? `${esc(by || (r.visit?.by === 'voice' ? 'Maya (automatic)' : 'not recorded'))}${at ? ` · ${esc(at)}` : ''}` : '–')}
      ${f('Payment', `<span class="tag ${pc}">${ps}</span> ${money(paid, r.quote)} paid of ${money(r.quote.total, r.quote)}${left > 0 ? ` · ${money(left, r.quote)} outstanding` : ''}`)}
      ${f('Customer', `${esc(r.customer.name)}${r.customer.phone ? ` · <a href="tel:${esc(r.customer.phone)}">${esc(r.customer.phone)}</a>` : ''}${r.customer.email ? ` · ${esc(r.customer.email)}` : ''}`)}
      ${f('Address', esc(v.address || r.address || 'Not given'))}
      ${f('Job', esc(r.job))}
      ${f('Cal.com', r.cal ? `${esc(r.cal.status)}` : 'Not synced')}
    </dl><div class="row"><button class="primary" data-go="${esc(r.id)}">Open the job</button></div>`;
  }
  function dayPanel() {
    const d = pickedDay(), vs = calVisits().filter((v) => v.start.startsWith(d));
    return `<div class="card" id="daypanel"><h2>${esc(fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))} · ${wkSum(vs.length).replace('visit', 'booking')}</h2>
      ${vs.map((v) => { const r = records.find((x) => x.id === v.id), open = cal.book === v.id, [ps, pc] = r ? payState(r) : ['', ''];
        return `<div class="bk ${open ? 'open' : ''}" style="--pc:${colorOf(v)}"><button class="bk-head" data-bk="${esc(v.id)}" aria-expanded="${open}"><b>${esc(clock(v.start))} to ${esc(clock(v.end))}</b><span class="grow">${esc(v.customer)} <small class="muted">${esc(v.job)}</small></span><span class="tag st-${statusOf(v).toLowerCase()}">${statusOf(v)}</span><span class="tag">${esc(personName(v) || 'Unassigned')}</span>${ps ? `<span class="tag ${pc}">${ps}</span>` : ''}<i aria-hidden="true">${open ? '▾' : '▸'}</i></button>${open && r ? bookingDetail(v, r) : ''}</div>`; }).join('') || '<p class="muted">No bookings on this day.</p>'}
    </div>`;
  }
  function calendarView() {
    return `<h1>Calendar</h1>
      <p class="muted">Pick a day to list its bookings, then pick a booking to see its details. Hours run down the side and each visit is a block sized by its start and end time, coloured by field person. Times are ${esc(sched?.tz || 'business')} time. This calendar is for the team only; customers never see it.</p>
      ${sched && !sched.workers.length ? '<p class="muted">Add people with the Field Technician role in Team so visits are assigned to a person and double booking is prevented per person.</p>' : ''}
      ${wl && wl.view !== 'year' ? dayPanel() : ''}${calCard()}`;
  }

  // ---------- users and access levels ----------
  function usersView() {
    if (!usersData) return '<h1>Users</h1><p class="muted">Loading…</p>';
    const { users, analytics: a, levels, canMakeAdmins } = usersData, s = a.summary;
    const ago = (iso) => stamp(iso) || 'Never';
    const row = (u) => {
      const locked = u.id === me.id || (u.level === 'admin' && !canMakeAdmins);
      return `<tr><td><b>${esc(u.name)}</b><br><small class="muted">${esc(u.email)}</small></td>
        <td>${locked ? esc(LV[u.level]) : `<select data-lv="${esc(u.id)}" aria-label="Access level for ${esc(u.name)}">${levels.filter((l) => canMakeAdmins || l.id !== 'admin').map((l) => `<option value="${l.id}" ${l.id === u.level ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select>`}</td>
        <td><span class="tag ${u.status === 'active' ? 'ok' : u.status === 'invited' ? 'warn' : 'bad'}">${u.status === 'invited' ? 'Invited, not signed in yet' : u.status === 'active' ? 'Active' : 'Disabled'}</span></td>
        <td>${esc(ago(u.lastLogin))}</td><td>${u.logins}</td><td>${u.actions7}</td>
        <td>${locked ? `<span class="muted">${u.id === me.id ? 'This is you' : 'Only the owner can change admins'}</span>` : `<div class="row"><button data-act="uactive" data-id="${esc(u.id)}" data-on="${u.active ? '' : '1'}">${u.active ? 'Disable' : 'Enable'}</button><button data-act="ureset" data-id="${esc(u.id)}">Reset password</button><button data-act="udel" data-id="${esc(u.id)}">Remove</button></div>`}</td></tr>`;
    };
    return `<h1>Users</h1>
      ${newPass ? `<div class="alert"><b>${esc(newPass.name)} was not emailed</b> (no email service is set up, or it refused the address: Resend's free sandbox only reaches its owner). Give them this temporary password yourself. It is shown once.<code>${esc(newPass.temp)}</code><p class="muted">They sign in at /admin/ with their email and are asked to choose their own password.</p><button data-act="hidepass">Done</button></div>` : ''}
      <div class="kpis">${kpi('Users', s.total)}${kpi('Active in 7 days', s.active7, 'good')}${kpi('Invited, not signed in', s.invited, s.invited ? 'warn' : '')}${kpi('Disabled', s.disabled)}${kpi('Actions in 7 days', s.actions7)}${kpi('Sign-ins', s.logins)}</div>
      <div class="two">
        <div class="card"><h2>Access levels</h2>${levels.map((l) => `<p><b>${esc(l.label)}</b> <span class="muted">· ${s.byLevel[l.id] || 0} user${s.byLevel[l.id] === 1 ? '' : 's'}</span><br><span class="muted">${esc(l.about)}</span></p>`).join('')}
          <p class="muted"><b>Owner:</b> the person with the ADMIN_PASSWORD. Only the owner can make or change admins. Nobody else can be owner.</p></div>
        <form class="card" id="adduser"><h2>Add a user</h2><label for="u-name">Name</label><input id="u-name" required maxlength="80"><label for="u-email">Email</label><input id="u-email" type="email" required maxlength="120">
          <label for="u-level">Access level</label>${select('u-level', levels.filter((l) => canMakeAdmins || l.id !== 'admin').map((l) => [l.id, l.label]), 'agent')}
          <p class="muted">They are emailed a temporary password and choose their own when they first sign in.</p><p><button class="primary">Add and notify</button></p></form>
      </div>
      <div class="card"><h2>People</h2>${users.length ? `<div class="ytab"><table><tr><th>User</th><th>Access level</th><th>Status</th><th>Last sign-in</th><th>Sign-ins</th><th>Actions (7d)</th><th></th></tr>${users.map(row).join('')}</table></div>` : '<p class="muted">No users yet. Add the first one above.</p>'}</div>
      <div class="card"><h2>Recent activity</h2>${a.feed.map((f) => `<div class="feedrow"><b>${esc(f.user)}</b> <span class="tag">${esc(LV[f.level] || f.level)}</span> ${esc(f.what)} <small class="muted">${esc(stamp(f.at))}</small></div>`).join('') || '<p class="muted">Nothing yet. Changes made by users appear here.</p>'}</div>`;
  }
  // run a user change; always reload the list afterwards so the screen matches the server
  const userOp = (path, opts, who) => guard(async () => {
    try { const r = await call(path, opts); if (r.tempPassword) newPass = { name: who, temp: r.tempPassword }; } finally { usersData = await call('users'); draw(); }
  });

  // ---------- business sign-ups (owner only): who chose which plan, and what it is worth ----------
  function businessView() {
    if (!bizData) return '<h1>Business</h1><p class="muted">Loading…</p>';
    const { summary: s, list, statuses } = bizData, usd = (n) => `$${Number(n).toLocaleString('en-US')}`;
    const row = (b) => `<tr><td><b>${esc(b.business)}</b><br><small class="muted">${esc(b.name)} · ${esc(b.email)}${b.phone ? ` · ${esc(b.phone)}` : ''}${b.country ? ` · ${esc(b.country)}` : ''}</small>${b.notes ? `<br><small>${esc(b.notes)}</small>` : ''}</td>
      <td>${esc(b.planName)}<br><small class="muted">${esc(b.price)}</small></td>
      <td><select data-biz="${esc(b.id)}" aria-label="Status of ${esc(b.business)}">${statuses.map((x) => `<option ${x === b.status ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td><small class="muted">${esc(stamp(b.createdAt))}<br>${esc(b.id)}</small></td>
      <td><small class="muted">${b.history.slice(-3).map((h) => esc(h.text)).join('<br>')}</small></td></tr>`;
    const st = bizData.storage, store = st ? `<div class="card"><h2>Where your data is stored</h2><p><b>${esc(st.backend)}</b> · ${st.requests} requests · ${st.customers} customer accounts · ${st.staff} staff users · ${st.businesses} business sign-ups</p>${st.warning ? `<div class="alert">${esc(st.warning)}</div>` : '<p class="muted">This is kept between deploys. If these numbers drop to zero after a deploy, the site has switched to a different store: check the TURSO_ settings in Netlify.</p>'}</div>` : '';
    return `<h1>Business</h1><p class="muted">Businesses that asked for a plan on the pricing page. Move each one along as you set it up: new, trial, active (paying), cancelled or declined.</p>
      <div class="kpis">${kpi('Sign-ups', s.total)}${kpi('Waiting or on trial', s.open, s.open ? 'warn' : '')}${kpi('Active', s.active, 'good')}${kpi('Monthly recurring', usd(s.mrr), 'good')}${kpi('One-time sold', usd(s.oneTime))}</div>
      ${store}<div class="card"><h2>Sign-ups</h2>${list.length ? `<div class="ytab"><table><tr><th>Business</th><th>Plan</th><th>Status</th><th>Received</th><th>History</th></tr>${list.map(row).join('')}</table></div>` : '<p class="muted">None yet. Share the pricing page: /pricing</p>'}</div>`;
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
        <p>Natural phone conversation ${live(s.conversation, 'On', 'Fixed questions')}</p><p>One voice for Maya (website and phone) ${live(s.sharedVoice, 'On', 'Browser and Twilio voices')}</p>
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
        <div class="two"><div><h2>Funnel</h2>${bars(s.funnel)}</div><div><h2>Team</h2>${s.team.length ? `<table><tr><th>Name</th><th>Role</th><th>Open</th><th>Done</th><th>Visits</th><th>Calls out</th><th>Revenue</th></tr>${s.team.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(RLABEL[m.role] || m.role)}</td><td>${m.open}</td><td>${m.done}</td><td>${m.visits}</td><td>${m.calls}</td><td>${usd(m.revenue)}</td></tr>`).join('')}</table>` : '<p class="muted">No team members.</p>'}</div></div>
        <h2>Requests</h2><table><tr><th>Ref</th><th>Customer</th><th>Stage</th><th>Total</th><th>Paid</th><th>Assigned</th></tr>${reportRows().map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.customer.name)}</td><td>${esc(QNAME[r.queue])}: ${esc(label(r.status))}</td><td>${money(r.quote.total, r.quote)}</td><td>${money(paidOf(r), r.quote)}</td><td>${esc(Object.values(r.assignees || {}).map(nameOf).join(', '))}</td></tr>`).join('')}</table></div>` : '<p class="muted">Choose a period and generate the report.</p>'}`;
  }
  function csv() {
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const rows = [['Reference', 'Queue', 'Status', 'Name', 'Phone', 'Email', 'Job', 'Total', 'Paid', 'Currency', 'Field Technician', 'Manager', 'Finance', 'Next step', 'Due', 'Created'],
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
    if (!bodies.every((b) => b.markRead)) view = ['dashboard', 'all', 'inbox', 'calendar', 'calls'].includes(view) ? view : r.spam ? 'spam' : r.queue;
    stats = await call('analytics');
    draw();
    loadAvail();
    loadSched();
  });

  $('login').addEventListener('submit', async (e) => {
    e.preventDefault(); $('lerr').textContent = '';
    try { const email = $('em').value.trim(); token = (await api('admin/login', { body: { ...(email && { email }), password: $('pw').value } })).token; sessionStorage.setItem('qh-admin', token); $('pw').value = ''; load(); }
    catch (x) { $('lerr').textContent = x.message; }
  });
  $('chg').addEventListener('submit', async (e) => {
    e.preventDefault(); $('cerr').textContent = '';
    try { token = (await call('password', { body: { current: $('cur').value, password: $('np').value } })).token; sessionStorage.setItem('qh-admin', token); $('cur').value = ''; $('np').value = ''; load(); }
    catch (x) { $('cerr').textContent = x.message; }
  });
  $('chgout').addEventListener('click', signOut);
  $('logout').addEventListener('click', signOut);
  $('refresh').addEventListener('click', load);
  $('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) go(b.dataset.v); });

  const main = $('main');
  main.addEventListener('toggle', (e) => { if (e.target.dataset?.dash) dash[e.target.dataset.dash] = e.target.open; }, true);
  main.addEventListener('input', (e) => { if (e.target.id === 'search') { search = e.target.value; const pos = e.target.selectionStart; $('list').innerHTML = records.filter((r) => inView(r) && `${r.id} ${r.customer.name} ${r.customer.phone} ${r.customer.email} ${r.job}`.toLowerCase().includes(search.toLowerCase())).map(item).join('') || '<p class="muted">Nothing here yet.</p>'; e.target.setSelectionRange(pos, pos); } });
  main.addEventListener('change', (e) => {
    if (e.target.id === 'stage') { const [q, status] = e.target.value.split(':'); update({ queue: q, status, notifyCustomer: $('notifyCust').checked }); }
    if (e.target.id === 'ch') { const c = e.target.value; $('subj').classList.toggle('hidden-f', c !== 'email'); $('agent').classList.toggle('hidden-f', c !== 'call'); $('cmsg').classList.toggle('hidden-f', c === 'call'); }
    if (e.target.id === 'photo-in') { const f = e.target.files[0], id = e.target.dataset.id; e.target.value = ''; if (f && id) guard(async () => { await call(`team/${id}/photo`, { body: { image: await shrink(f) } }); await reloadTeam(); draw(); }); return; }
    if (e.target.dataset.biz) return guard(async () => { await call(`business/${e.target.dataset.biz}`, { body: { status: e.target.value } }); bizData = await call('business'); draw(); });
    if (e.target.dataset.lv) { const u = usersData.users.find((x) => x.id === e.target.dataset.lv); return userOp(`users/${u.id}`, { body: { level: e.target.value } }, u.name); }
    if (e.target.id === 'calwho') { cal.who = e.target.value; draw(); }
    if (e.target.id === 'rp') report.period = e.target.value;
    if (e.target.id === 'rf') report.from = e.target.value;
    if (e.target.id === 'rt') report.to = e.target.value;
  });
  main.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'adduser') userOp('users', { body: { name: $('u-name').value, email: $('u-email').value, level: $('u-level').value } }, $('u-name').value);
    if (e.target.id === 'addmember') guard(async () => { await call('team', { body: { name: $('t-name').value, role: $('t-role').value, skills: $('t-skills').value, calUser: $('t-caluser').value, calEvent: $('t-calevent').value, area: $('t-area').value, since: $('t-since').value, bio: $('t-bio').value, phone: $('t-phone').value, email: $('t-email').value } }); await reloadTeam(); draw(); });
  });
  main.addEventListener('click', (e) => {
    const row = e.target.closest('[data-cust]');
    if (row) { view = 'all'; sel = null; search = row.dataset.cust; return draw(); }
    const dayBtn = e.target.closest('[data-day]');
    if (dayBtn) { cal.range = dayBtn.dataset.to; cal.date = dayBtn.dataset.day; cal.day = ''; cal.book = ''; return loadSched(); }
    const pick = e.target.closest('[data-pick]');
    if (pick) { cal.day = pick.dataset.pick; cal.book = ''; if (view !== 'calendar') { cal.range = 'week'; cal.date = cal.day; return go('calendar'); } draw(); return $('daypanel')?.scrollIntoView({ block: 'nearest' }); }
    const bk = e.target.closest('[data-bk]');
    if (bk) { const id = bk.dataset.bk; cal.book = cal.book === id ? '' : id; if (cal.book) cal.day = wl.visits.find((v) => v.id === id).start.slice(0, 10); draw(); return $('daypanel')?.scrollIntoView({ block: 'nearest' }); }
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
    if (act === 'rmmember') return guard(async () => { await call(`team/${e.target.dataset.id}`, { method: 'DELETE' }); await reloadTeam(); draw(); });
    if (act === 'pickphoto') { const inp = $('photo-in'); inp.dataset.id = e.target.dataset.id; return inp.click(); }
    if (act === 'rmphoto') return guard(async () => { await call(`team/${e.target.dataset.id}/photo`, { method: 'DELETE' }); await reloadTeam(); draw(); });
    if (act === 'pfopen') { openPf = openPf === e.target.dataset.id ? '' : e.target.dataset.id; return draw(); }
    if (act === 'demoteam' || act === 'rmdemo') return guard(async () => { await call('team/demo', { method: act === 'demoteam' ? 'POST' : 'DELETE' }); await reloadTeam(); draw(); });
    if (act === 'hidepass') { newPass = null; return draw(); }
    if (act === 'uactive' || act === 'ureset' || act === 'udel') {
      const u = usersData.users.find((x) => x.id === e.target.dataset.id);
      if (act === 'udel') { if (confirm(`Remove ${u.name}? They lose access straight away.`)) userOp(`users/${u.id}`, { method: 'DELETE' }, u.name); return; }
      if (act === 'ureset' && !confirm(`Reset ${u.name}'s password? They are signed out and emailed a new temporary one.`)) return;
      return userOp(`users/${u.id}`, { body: act === 'ureset' ? { reset: true } : { active: Boolean(e.target.dataset.on) } }, u.name);
    }
    if (act === 'calrange') { cal.range = e.target.dataset.r; cal.day = ''; cal.book = ''; return loadSched(); }
    if (act === 'calprev' || act === 'calnext') { cal.date = shiftDate(cal.date || wl.today, cal.range, act === 'calnext' ? 1 : -1); cal.day = ''; cal.book = ''; return loadSched(); }
    if (act === 'caltoday') { cal.date = ''; cal.day = ''; cal.book = ''; return loadSched(); }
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
