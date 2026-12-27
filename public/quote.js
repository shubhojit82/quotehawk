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
      ${q.canReview && !q.reviewed ? `<hr><h3>How did we do?</h3><label for="rating">Rating</label><select id="rating"><option value="">Choose</option>${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${'★'.repeat(n)}</option>`).join('')}</select>
        <label for="review">Your review</label><textarea id="review" maxlength="500"></textarea>
        <label class="row" style="text-transform:none"><input type="checkbox" id="consent" style="width:auto"> Show my review on your website with my first name</label><p><button class="primary" id="sendReview">Send review</button></p>` : ''}
      ${q.reviewed ? '<p class="tag ok">Thank you for your review ✓</p>' : ''}
      ${q.canReview ? `<div class="row">${q.googleUrl ? `<a class="btn" target="_blank" rel="noopener" href="${esc(q.googleUrl)}">Review us on Google</a>` : ''}
        <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`I used QuoteHawk for a home repair. Get your quote here: ${location.origin}/?ref=${q.id}`)}">Refer a friend</a><button id="copyRef">Copy referral link</button></div>` : ''}
      ${q.canReview ? (q.reminder ? `<p class="tag ok">We will remind you around ${esc(q.reminder)}</p>` : '<p><button id="remind">Remind me to service this in 6 months</button></p>') : ''}
      <p><a class="btn" href="/account/#claim=${esc(q.id)}.${esc(q.token)}">Track this request in my account</a></p>
      <div class="error" id="err" role="alert"></div>`;
    document.getElementById('remind')?.addEventListener('click', async () => {
      try { draw(await api(`quotes/${id}/remind`, { body: { token } })); }
      catch (x) { document.getElementById('err').textContent = x.message; }
    });
    document.getElementById('copyRef')?.addEventListener('click', async (e) => { await navigator.clipboard.writeText(`${location.origin}/?ref=${q.id}`); e.target.textContent = 'Copied ✓'; });
    document.getElementById('sendReview')?.addEventListener('click', async () => {
      try { draw(await api(`quotes/${id}/review`, { body: { token, rating: document.getElementById('rating').value, text: document.getElementById('review').value, consent: document.getElementById('consent').checked } })); }
      catch (x) { document.getElementById('err').textContent = x.message; }
    });
    document.getElementById('ok')?.addEventListener('click', async () => {
      try { draw(await api(`quotes/${id}/approve`, { body: { token, signer: document.getElementById('signer').value } })); }
      catch (x) { document.getElementById('err').textContent = x.message; }
    });
  };
  try { draw(await api(`quotes/${encodeURIComponent(id)}`, { headers: { 'x-quote-token': token || '' } })); }
  catch (x) { view.textContent = x.message; }
})();
