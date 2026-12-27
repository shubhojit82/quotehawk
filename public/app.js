(() => {
  const { api, esc, money } = window.QH;
  const $ = (id) => document.getElementById(id);
  const form = $('f'), out = $('result'), err = $('err');
  let q;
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
    if (!$('phone').value.trim() && !$('email').value.trim()) { err.textContent = 'Add a phone number or email.'; return; }
    $('go').disabled = true; $('go').textContent = 'Maya is pricing...';
    try {
      q = await api('quotes', { body: { name: $('name').value, phone: $('phone').value, email: $('email').value, job: $('job').value, region: $('region').value, ref: sessionStorage.getItem('qh-ref') } });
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
      <label for="when">Preferred day or time</label><input id="when" maxlength="100">
      <label for="addr">Address or area</label><input id="addr" maxlength="200">
      <input class="hp" id="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <p class="row"><button type="button" class="primary grow" id="send">Submit request</button><button type="button" id="read">🔊 Read it</button><button type="button" id="again">New quote</button></p>`;
  }

  function recalc() {
    const quote = q.quote;
    quote.items.forEach((i) => { i.total = i.unit * i.qty; });
    quote.subtotal = quote.items.reduce((s, i) => s + i.total, 0);
    quote.tax = Math.round(quote.subtotal * quote.taxRate) / 100;
    quote.total = quote.subtotal + quote.tax;
    const keep = [$('when').value, $('addr').value];
    show();
    [$('when').value, $('addr').value] = keep;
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
        await api(`quotes/${q.id}/submit`, { body: { token: q.token, items: q.quote.items.map((i) => ({ code: i.code, qty: i.qty })), preferred: $('when').value, address: $('addr').value, website: $('website').value } });
        out.innerHTML = `<h2>Request received ✓</h2><p>Reference <b>${esc(q.id)}</b>. We will contact you to confirm.</p><p class="muted">If you smell gas or see sparks or flooding, leave the area if needed and call emergency services.</p><p class="row"><a class="btn" href="/quote#${esc(q.id)}.${esc(q.token)}">View your quote</a><a class="btn primary" href="/account/#claim=${esc(q.id)}.${esc(q.token)}">Track this request</a></p>`;
      } catch (x) { err.textContent = x.message; b.disabled = false; }
    }
  });
})();
