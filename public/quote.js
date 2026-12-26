(async () => {
  const { api, esc, money } = window.QH;
  const view = document.getElementById('view');
  const [id, token] = location.hash.slice(1).split('.');
  const draw = (q) => {
    view.innerHTML = `<h2>Quote ${esc(q.id)}</h2><p class="muted">For ${esc(q.name)}: ${esc(q.job)}</p>
      ${q.quote.items.map((i) => `<div class="line"><span>${esc(i.description)}</span><span>× ${i.qty}</span><span>${money(i.total, q.quote)}</span></div>`).join('')}
      <p class="muted">${esc(q.quote.taxLabel)} ${q.quote.taxRate}%: ${money(q.quote.tax, q.quote)}</p>
      <div class="total"><span>Total</span><span>${money(q.quote.total, q.quote)}</span></div>
      ${q.approved ? '<p class="tag ok">Approved ✓</p>' : q.submitted ? '<label for="signer">Type your full name to approve</label><input id="signer" maxlength="80"><p><button class="primary" id="ok">Approve quote</button></p>' : '<p class="muted">This quote has not been submitted yet.</p>'}
      <div class="error" id="err" role="alert"></div>`;
    document.getElementById('ok')?.addEventListener('click', async () => {
      try { draw(await api(`quotes/${id}/approve`, { body: { token, signer: document.getElementById('signer').value } })); }
      catch (x) { document.getElementById('err').textContent = x.message; }
    });
  };
  try { draw(await api(`quotes/${encodeURIComponent(id)}`, { headers: { 'x-quote-token': token || '' } })); }
  catch (x) { view.textContent = x.message; }
})();
