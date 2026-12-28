(() => {
  const { api, esc, money } = window.QH;
  const $ = (id) => document.getElementById(id);
  const form = $('f'), out = $('result'), err = $('err');
  let q, slots = null;
  $('job').value = (new URLSearchParams(location.search).get('job') || '').slice(0, 800);

  document.querySelectorAll('.sample').forEach((b) => b.addEventListener('click', () => { $('job').value = b.textContent; }));

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('mic').addEventListener('click', () => {
    if (!SR) { $('hint').textContent = 'Voice is not supported in this browser. Please type.'; return; }
    const rec = new SR();
    rec.lang = `en-${$('region').value}`;
    $('maya').classList.add('listening'); $('hint').textContent = 'Listening...';
    rec.onresult = (e) => { $('job').value = `${$('job').value} ${e.results[0][0].transcript}`.trim(); };
    rec.onend = () => { $('maya').classList.remove('listening'); $('hint').textContent = 'Check the text, then generate.'; };
    rec.onerror = () => { $('hint').textContent = 'I could not hear you. Please type.'; };
    rec.start();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test($('email').value.trim())) { err.textContent = 'Add a valid email so we can confirm your request.'; return; }
    $('go').disabled = true; $('go').textContent = 'Maya is pricing...';
    try {
      q = await api('quotes', { body: { name: $('name').value, phone: $('phone').value, email: $('email').value, job: $('job').value, region: $('region').value, ref: sessionStorage.getItem('qh-ref') } });
      slots ||= (await api('slots').catch(() => ({ slots: [] }))).slots;
      form.classList.add('hidden');
      show();
    } catch (x) { err.textContent = x.message; }
    $('go').disabled = false; $('go').textContent = 'Generate quote';
  });

  function show() {
    const quote = q.quote;
    out.classList.remove('hidden');
    out.innerHTML = `
      <div class="row"><h2 class="grow">Your estimate</h2><span class="tag">${esc(q.id)}</span><span class="tag ok">${q.source === 'ai' ? 'AI drafted' : 'Auto matched'}</span></div>
      ${quote.items.map((i, n) => `<div class="line"><span>${esc(i.description)}</span>
        <input type="number" min="1" max="20" value="${i.qty}" data-n="${n}" aria-label="Quantity">
        <span>${money(i.total, quote)}</span><button type="button" class="chip" data-x="${n}" aria-label="Remove">✕</button></div>`).join('')}
      <p class="muted">${esc(quote.taxLabel)} ${quote.taxRate}%: <span id="tax">${money(quote.tax, quote)}</span></p>
      <div class="total"><span>Total</span><span class="glow" id="total">${money(quote.total, quote)}</span></div>
      <label for="wd">Preferred day and time</label>
      <div class="row"><input type="date" id="wd" class="grow" ${slots?.length ? `min="${slots[0].start.slice(0, 10)}" max="${slots.at(-1).start.slice(0, 10)}"` : ''} aria-label="Preferred day"><select id="wt" class="grow" aria-label="Preferred time"><option value="">Any time</option></select></div>
      <p class="muted" id="wnote">Pick a day from the calendar, then a free time. Optional.</p>
      <label for="addr">Address or area</label>
      <div class="ac"><input id="addr" maxlength="200" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="sug" placeholder="Start typing your address"><ul id="sug" class="sug hidden" role="listbox"></ul></div>
      <input class="hp" id="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <p class="row"><button type="button" class="primary grow" id="send">Submit request</button><button type="button" id="read">🔊 Read it</button><button type="button" id="again">New quote</button></p>`;
    wire();
  }

  const clock = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  // Free times for the chosen day come from the calendar; a day with none can still be requested
  function times() {
    const day = $('wd').value, free = (slots || []).filter((s) => s.start.startsWith(day));
    $('wt').innerHTML = `<option value="">Any time</option>${free.map((s) => `<option value="${s.start.slice(11)}">${clock(s.start.slice(11))} to ${clock(s.end.slice(11))}</option>`).join('')}`;
    $('wnote').textContent = !day ? 'Pick a day from the calendar, then a free time. Optional.' : slots?.length && !free.length ? 'No free times that day. Keep it and we will call to arrange a time, or pick another day.' : `${free.length} free time${free.length === 1 ? '' : 's'} that day.`;
  }
  // Address suggestions while typing (OpenStreetMap through our server). Anything typed is accepted.
  function suggest(input, ul) {
    let timer, ctl, items = [], at = -1;
    const paint = () => { ul.innerHTML = items.map((t, i) => `<li role="option" data-i="${i}" class="${i === at ? 'on' : ''}">${esc(t)}</li>`).join(''); ul.classList.toggle('hidden', !items.length); input.setAttribute('aria-expanded', String(items.length > 0)); };
    const hide = () => { items = []; at = -1; paint(); };
    input.addEventListener('input', () => {
      clearTimeout(timer); ctl?.abort();
      const v = input.value.trim();
      if (v.length < 3) return hide();
      timer = setTimeout(async () => {
        ctl = new AbortController();
        try { items = (await (await fetch(`/api/places?q=${encodeURIComponent(v)}`, { signal: ctl.signal })).json()).results || []; at = -1; paint(); } catch { /* typing the address by hand still works */ }
      }, 300);
    });
    input.addEventListener('keydown', (e) => {
      if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint(); e.preventDefault(); }
      else if (e.key === 'Enter' && at >= 0) { input.value = items[at]; hide(); e.preventDefault(); }
      else if (e.key === 'Escape') hide();
    });
    ul.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); input.value = items[li.dataset.i]; hide(); } });
    input.addEventListener('blur', hide);
  }
  function wire() {
    $('wd').addEventListener('change', times);
    $('wd').addEventListener('click', () => { try { $('wd').showPicker(); } catch { /* older browsers: use the calendar icon */ } });
    suggest($('addr'), $('sug'));
  }

  function recalc() {
    const quote = q.quote;
    quote.items.forEach((i) => { i.total = i.unit * i.qty; });
    quote.subtotal = quote.items.reduce((s, i) => s + i.total, 0);
    quote.tax = Math.round(quote.subtotal * quote.taxRate) / 100;
    quote.total = quote.subtotal + quote.tax;
    const keep = [$('wd').value, $('wt').value, $('addr').value];
    show();
    $('wd').value = keep[0]; times(); $('wt').value = keep[1]; $('addr').value = keep[2];
  }

  out.addEventListener('change', (e) => {
    if (e.target.dataset.n === undefined) return;
    q.quote.items[e.target.dataset.n].qty = Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 1)));
    recalc();
  });

  out.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    err.textContent = '';
    if (b.dataset.x !== undefined) {
      if (q.quote.items.length === 1) { err.textContent = 'Keep at least one service.'; return; }
      q.quote.items.splice(Number(b.dataset.x), 1); recalc();
    } else if (b.id === 'again') {
      out.classList.add('hidden'); form.classList.remove('hidden'); $('job').value = '';
    } else if (b.id === 'read' && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(`${q.quote.items.map((i) => i.description).join(', ')}. Total ${money(q.quote.total, q.quote)}.`));
    } else if (b.id === 'send') {
      b.disabled = true;
      try {
        await api(`quotes/${q.id}/submit`, { body: { token: q.token, items: q.quote.items.map((i) => ({ code: i.code, qty: i.qty })), preferred: $('wd').value && !$('wt').value ? `${$('wd').value} (any time)` : '', slot: $('wd').value && $('wt').value ? `${$('wd').value}T${$('wt').value}` : '', address: $('addr').value, website: $('website').value } });
        out.innerHTML = `<h2>Request received ✓</h2><p>Reference <b>${esc(q.id)}</b>. We will contact you to confirm.</p><p class="muted">If you smell gas or see sparks or flooding, leave the area if needed and call emergency services.</p><p class="row"><a class="btn" href="/quote#${esc(q.id)}.${esc(q.token)}">View your quote</a><a class="btn primary" href="/account/#claim=${esc(q.id)}.${esc(q.token)}">Track this request</a></p>`;
      } catch (x) { err.textContent = x.message; b.disabled = false; }
    }
  });
})();
