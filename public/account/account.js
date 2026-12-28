(() => {
  const { api, esc, money } = window.QH;
  const view = document.getElementById('view'), overlay = document.getElementById('invoice-overlay');
  const KEY = 'qh-cust';
  const PHASES = [['draft', 'Drafts'], ['submitted', 'Submitted'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['payment_due', 'Payment due'], ['paid', 'Paid'], ['closed', 'Closed']];
  const claimFromHash = () => { const m = /claim=(QH-[A-F0-9]{8})\.([a-f0-9]+)/.exec(location.hash); return m ? { id: m[1], token: m[2] } : null; };
  let requests = [], filter = 'all', who = null, open = new Set(), search = '', found = [], query = {};

  const say = (msg) => { const e = document.getElementById('err'); if (e) e.textContent = msg; };
  const remember = (u) => localStorage.setItem('qh-me', JSON.stringify({ name: u.name, email: u.email }));
  const signOut = () => { localStorage.removeItem(KEY); localStorage.removeItem('qh-me'); location.reload(); };
  const guard = async (fn) => { try { await fn(); } catch (x) { if (x.status === 401) signOut(); else say(x.message); } };

  function authScreen() {
    const claim = claimFromHash();
    view.innerHTML = `<h1>Track my request</h1>
      <p class="muted">Sign in to see every request you have made: drafts, submitted jobs, work in progress, invoices and payments.${claim ? `<br><b>Sign in or register to add request ${esc(claim.id)} to your account.</b>` : ''}</p>
      <div class="acct-auth">
        <form class="card" id="login"><h2>Sign in</h2><label for="le">Email</label><input id="le" type="email" required autocomplete="email"><label for="lp">Password</label><input id="lp" type="password" required autocomplete="current-password"><p><button class="primary">Sign in</button></p></form>
        <form class="card" id="register"><h2>Create an account</h2><label for="rn">Your name</label><input id="rn" required maxlength="80" autocomplete="name"><label for="re">Email</label><input id="re" type="email" required autocomplete="email"><label for="rph">Phone (matched with your email to find earlier quotes)</label><input id="rph" type="tel" required maxlength="30" autocomplete="tel"><label for="rp">Password (8+ characters)</label><input id="rp" type="password" required minlength="8" autocomplete="new-password"><p><button class="primary">Register</button></p></form>
      </div><div class="error" id="err" role="alert" style="text-align:center"></div>
      <p class="muted" style="text-align:center">Your requests are private. Only you and our team can see them.</p>`;
    const done = async (data) => { localStorage.setItem(KEY, data.token); remember(data); if (data.linked) sessionStorage.setItem('qh-note', `We found ${data.linked} earlier request${data.linked > 1 ? 's' : ''} with your email and phone and added ${data.linked > 1 ? 'them' : 'it'} to your account.`); location.reload(); }; // reload so the header shows the signed-in user
    const attempt = async (path, body) => { try { await done(await api(path, { body })); } catch (x) { say(x.message); } };
    document.getElementById('login').addEventListener('submit', (e) => { e.preventDefault(); attempt('account/login', { email: document.getElementById('le').value, password: document.getElementById('lp').value }); });
    document.getElementById('register').addEventListener('submit', (e) => { e.preventDefault(); attempt('account/register', { name: document.getElementById('rn').value, email: document.getElementById('re').value, phone: document.getElementById('rph').value, password: document.getElementById('rp').value }); });
  }

  async function afterAuth() {
    const claim = claimFromHash();
    if (claim) { try { await api('account/claim', { body: claim }); } catch (x) { sessionStorage.setItem('qh-claim-error', x.message); } history.replaceState(null, '', '/account/'); }
    await load();
  }
  async function load() {
    await guard(async () => {
      who ||= await api('account/me'); remember(who);
      requests = await api('account/requests');
      draw();
      const e = sessionStorage.getItem('qh-claim-error'), n = sessionStorage.getItem('qh-note');
      if (e) { say(e); sessionStorage.removeItem('qh-claim-error'); }
      if (n) { document.getElementById('note').textContent = n; sessionStorage.removeItem('qh-note'); }
    });
  }

  const tracker = (r) => {
    const { step } = r.progress;
    return `<ol class="tracker ${step < 0 ? 'none' : ''}">${r.steps.map((s, i) => `<li class="${i < step ? 'done' : i === step ? 'now' : ''}">${esc(s)}</li>`).join('')}</ol>`;
  };

  function card(r) {
    const q = r.quote, inv = r.invoice;
    const canSubmit = r.progress.phase === 'draft' && q.items.length;
    return `<article class="card req" data-id="${esc(r.id)}">
      <div class="req-head"><h3>${esc(r.job.slice(0, 90))}</h3><span><span class="tag">${esc(r.id)}</span> <span class="tag ${r.progress.phase === 'paid' ? 'ok' : r.progress.phase === 'payment_due' ? 'warn' : ''}">${esc(r.progress.phase === 'payment_due' ? 'Payment due' : r.progress.label)}</span></span></div>
      <p class="muted">Requested ${esc(new Date(r.createdAt).toLocaleDateString())} · Updated ${esc(new Date(r.updatedAt).toLocaleDateString())}${q.items.length ? ` · Total <b>${money(q.total, q)}</b>` : ''}</p>
      ${tracker(r)}
      <p class="muted" style="margin:0">${esc(r.progress.label)}${inv && inv.balance > 0 ? ` · Balance due ${money(inv.balance, q)}` : ''}</p>
      ${r.visit ? `<p style="margin:8px 0 0"><b>Visit: ${esc(new Date(`${r.visit.start}:00Z`).toLocaleString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</b> · <a href="/api/visit/${esc(r.id)}.ics?token=${esc(r.token)}">Add to calendar</a></p>` : ''}

      <div class="row" style="margin-top:12px">
        <a class="btn" href="/quote#${esc(r.id)}.${esc(r.token)}">Open quote</a>
        ${canSubmit ? '<button class="primary" data-act="submit">Submit request</button>' : ''}
        ${inv ? '<button data-act="invoice">View invoice</button>' : ''}
      </div>
      <details ${open.has(r.id) ? 'open' : ''} data-id="${esc(r.id)}"><summary>Messages (${r.messages.length})</summary>
        ${r.messages.map((m) => `<div class="msg ${m.dir}"><small>${m.dir === 'out' ? 'From our team' : 'You'} · ${esc(m.channel)} · ${esc(new Date(m.at).toLocaleString())}</small><br>${esc(m.text)}</div>`).join('') || '<p class="muted">No messages yet.</p>'}
        <form class="row" data-msg><input class="grow" maxlength="1000" placeholder="Write to our team" aria-label="Message" required><button class="primary">Send</button></form>
      </details></article>`;
  }

  function draw() {
    const counts = Object.fromEntries(PHASES.map(([k]) => [k, requests.filter((r) => r.progress.phase === k).length]));
    view.innerHTML = `<div class="acct-bar"><div><h1>Hi ${esc(who.name.split(' ')[0])}</h1><p class="muted" style="margin:0">${esc(who.email)}</p></div><div class="row"><a class="btn primary" href="/instant">New estimate</a><button id="out">Sign out</button></div></div>
      <div class="acct-chips"><button data-f="all" class="chip ${filter === 'all' ? 'on' : ''}">All (${requests.length})</button>${PHASES.filter(([k]) => counts[k]).map(([k, l]) => `<button data-f="${k}" class="chip ${filter === k ? 'on' : ''}">${l} (${counts[k]})</button>`).join('')}</div>
      <p class="muted" id="note" role="status"></p><div class="error" id="err" role="alert"></div>
      <input id="q" type="search" placeholder="Search by quote number or job" value="${esc(search)}" aria-label="Search my requests">
      <div id="list">${list()}</div>
      <form class="card" id="add"><b>Find a request and add it to your profile</b><p class="muted">Use the quote number (like QH-1A2B3C4D) with the email or phone you gave us, or both your email and phone to find every request made with them. You can also paste the link we sent you.</p>
        <div class="row"><input class="grow" id="link" placeholder="Quote number or link (optional)" aria-label="Quote number or link"><input class="grow" id="lem" type="email" placeholder="Email on the quote" value="${esc(who.email || '')}" aria-label="Email on the quote" maxlength="120"><input class="grow" id="lph" type="tel" placeholder="Phone on the quote" value="${esc(who.phone || '')}" aria-label="Phone on the quote" maxlength="30"><button>Find</button></div>
        <div id="found">${foundList()}</div></form>`;
  }
  const foundList = () => found.length ? `${found.map((f) => `<div class="card found"><div class="req-head"><h3>${esc(f.job.slice(0, 80))}</h3><span><span class="tag">${esc(f.id)}</span> <span class="tag">${esc(f.label)}</span></span></div><p class="muted">Requested ${esc(new Date(f.createdAt).toLocaleDateString())}${f.total ? ` · Total <b>${money(f.total, f)}</b>` : ''}</p>${f.mine ? '<p class="muted">Already in your profile.</p>' : `<button class="primary" type="button" data-add="${esc(f.id)}">Add to my profile</button>`}</div>`).join('')}${found.filter((f) => !f.mine).length > 1 && query.email && query.phone ? '<button class="primary" type="button" data-add="*">Add all to my profile</button>' : ''}` : '';
  const list = () => {
    const needle = search.trim().toLowerCase();
    const shown = requests.filter((r) => (filter === 'all' || r.progress.phase === filter) && (!needle || `${r.id} ${r.job}`.toLowerCase().includes(needle)));
    return shown.map(card).join('') || '<div class="card"><p>No requests here. <a href="/instant">Get an estimate</a> while signed in and it will appear automatically, or find an earlier one by its number below.</p></div>';
  };
  view.addEventListener('input', (e) => { if (e.target.id === 'q') { search = e.target.value; document.getElementById('list').innerHTML = list(); } });

  view.addEventListener('click', (e) => {
    const f = e.target.dataset.f;
    if (f) { filter = f; draw(); return; }
    if (e.target.id === 'out') return signOut();
    const add = e.target.dataset.add;
    if (add) return guard(async () => { const r = await api('account/lookup', { body: { ...query, id: add === '*' ? undefined : add, add: true } }); sessionStorage.setItem('qh-note', `Added ${r.added} request${r.added === 1 ? '' : 's'} to your profile. Follow ${r.added === 1 ? 'its' : 'their'} progress below.`); found = []; query = {}; who = null; await load(); });
    const act = e.target.dataset.act, id = e.target.closest('[data-id]')?.dataset.id, r = requests.find((x) => x.id === id);
    if (act === 'submit') guard(async () => { e.target.disabled = true; await api(`quotes/${r.id}/submit`, { body: { token: r.token } }); await load(); });
    if (act === 'invoice') showInvoice(r);
  });
  view.addEventListener('toggle', (e) => { const id = e.target.dataset?.id; if (id && e.target.tagName === 'DETAILS') e.target.open ? open.add(id) : open.delete(id); }, true);
  view.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'add') {
      const raw = document.getElementById('link').value, m = /(QH-[A-F0-9]{8})\.([a-f0-9]+)/.exec(raw), n = /QH[\s-]?[A-F0-9]{8}/i.exec(raw);
      query = { id: n?.[0], email: document.getElementById('lem').value.trim(), phone: document.getElementById('lph').value.trim() };
      if (m) return guard(async () => { await api('account/claim', { body: { id: m[1], token: m[2] } }); sessionStorage.setItem('qh-note', 'Added to your account. You can follow its progress below.'); who = null; await load(); });
      if (!n && !(query.email && query.phone)) return say('Enter the quote number, or both your email and phone number.');
      return guard(async () => { found = (await api('account/lookup', { body: query })).matches; say(''); document.getElementById('found').innerHTML = foundList(); });
    }
    if (e.target.matches('[data-msg]')) {
      const id = e.target.closest('[data-id]').dataset.id; open.add(id);
      guard(async () => { await api(`account/requests/${id}/message`, { body: { text: e.target.querySelector('input').value } }); await load(); });
    }
  });

  function showInvoice(r) {
    const i = r.invoice, q = r.quote;
    overlay.innerHTML = `<div class="invoice"><div class="row" style="justify-content:space-between"><h2>Invoice ${esc(i.number)}</h2><span class="tag ${i.status === 'paid' ? 'ok' : 'warn'}">${i.status === 'paid' ? 'PAID' : 'PAYMENT DUE'}</span></div>
      <p class="muted">Request ${esc(r.id)} · Issued ${esc(new Date(i.issuedAt).toLocaleDateString())} · Due ${esc(new Date(i.dueAt).toLocaleDateString())}</p>
      <p>${esc(r.job)}</p>
      ${i.items.map((x) => `<div class="line"><span>${esc(x.description)}</span><span>× ${x.qty}</span><span>${money(x.total, q)}</span></div>`).join('')}
      <p class="muted" style="text-align:right">Subtotal ${money(i.subtotal, q)} · ${esc(q.taxLabel)} ${q.taxRate}% ${money(i.tax, q)}</p>
      <div class="total"><span>Total</span><span>${money(i.total, q)}</span></div>
      ${i.payments.map((p) => `<p class="muted" style="text-align:right">Paid ${money(p.amount, q)} on ${esc(new Date(p.at).toLocaleDateString())} (${esc(p.method)})</p>`).join('')}
      <div class="total"><span>Balance due</span><span>${money(i.balance, q)}</span></div>
      <p class="row no-print"><button class="primary" id="print">Print or save as PDF</button><button id="close">Close</button></p></div>`;
    overlay.classList.remove('hidden');
    document.body.classList.add('printing');
    document.getElementById('print').addEventListener('click', () => window.print());
    document.getElementById('close').addEventListener('click', () => { overlay.classList.add('hidden'); document.body.classList.remove('printing'); });
  }

  async function start() {
    if (!localStorage.getItem(KEY)) return authScreen();
    await afterAuth();
  }
  start();
})();
