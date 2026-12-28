(() => {
  const { api, esc } = window.QH, $ = (id) => document.getElementById(id);
  const usd = (n) => `$${n.toLocaleString('en-US')}`;
  let data, interval = 'month';

  const price = (p) => {
    if (p.oneTime) return [`${usd(p.oneTime)}`, ' one-time', 'No monthly fee to us'];
    if (p.perQuote) return ['$0', ' a month', `${usd(p.perQuote)} per submitted quote request`];
    return interval === 'year' ? [usd(p.year), ' a year', `${usd(Math.round(p.year / 12))} a month, two months free`] : [usd(p.month), ' a month', 'or pay yearly and get two months free'];
  };
  const card = (p) => {
    const [big, unit, sub] = price(p);
    return `<div class="card p-card ${p.popular ? 'pop' : ''}">${p.popular ? '<span class="p-pop">Most popular</span>' : ''}<h3>${esc(p.name)}</h3><p class="p-who">${esc(p.who)}</p>
      <div class="p-price">${big}<small>${unit}</small></div><p class="p-sub">${esc(sub)}</p>
      <ul class="p-lim">${p.limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <ul class="p-feat">${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      <a class="btn primary" href="#start" data-plan="${esc(p.id)}">${p.trial ? `Start ${data.trialDays}-day free trial` : p.oneTime ? 'Request a fixed quote' : 'Get started'}</a></div>`;
  };
  function draw() {
    $('plans').innerHTML = Object.entries(data.models).map(([id, m]) => {
      const list = data.plans.filter((p) => p.model === id);
      return `<section class="p-sec"><h2>${esc(m.name)}</h2><p class="muted">${esc(m.about)}</p>
        ${id === 'subscription' ? `<div class="p-toggle" role="group" aria-label="Billing period"><button type="button" data-int="month" class="${interval === 'month' ? 'on' : ''}">Monthly</button><button type="button" data-int="year" class="${interval === 'year' ? 'on' : ''}">Yearly · 2 months free</button></div>` : ''}
        <div class="p-cards">${list.map(card).join('')}</div></section>`;
    }).join('');
  }
  const sync = () => {
    const p = data.plans.find((x) => x.id === $('s-plan').value);
    $('s-int-box').classList.toggle('hidden', p.model !== 'subscription');
    $('s-note').textContent = p.model === 'subscription' ? (data.checkout ? 'You will go to a secure Stripe checkout. Nothing is charged until the trial ends.' : `${data.trialDays}-day free trial. Nothing is charged before it ends.`) : p.model === 'usage' ? 'No card needed to start.' : 'No payment now. We send a fixed written price first.';
    $('s-go').textContent = p.model === 'subscription' && data.checkout ? 'Continue to checkout' : p.oneTime ? 'Request my fixed quote' : 'Start';
  };

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-plan],[data-int]');
    if (t?.dataset.int) { interval = t.dataset.int; $('s-int').value = interval; draw(); }
    if (t?.dataset.plan) { $('s-plan').value = t.dataset.plan; sync(); $('s-biz').focus({ preventScroll: true }); }
  });
  $('s-plan').addEventListener('change', sync);
  $('s-int').addEventListener('change', () => { interval = $('s-int').value; draw(); });

  $('signup').addEventListener('submit', async (e) => {
    e.preventDefault(); $('s-err').textContent = ''; $('s-go').disabled = true;
    try {
      const r = await api('business/signup', { body: { plan: $('s-plan').value, interval: $('s-int').value, business: $('s-biz').value, name: $('s-name').value, email: $('s-email').value, phone: $('s-phone').value, country: $('s-country').value, notes: $('s-notes').value, website: $('s-web').value } });
      if (r.checkoutUrl) return (location.href = r.checkoutUrl);
      $('signup').classList.add('hidden'); $('s-done').classList.remove('hidden');
      $('s-done').innerHTML = `<b>Thank you.</b> ${esc(r.message)}<br><span class="muted">Reference ${esc(r.id)}. We also emailed you a copy.</span>`;
    } catch (x) { $('s-err').textContent = x.message; } finally { $('s-go').disabled = false; }
  });

  api('plans').then((d) => {
    data = d;
    $('s-plan').innerHTML = d.plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(MODEL_SHORT[p.model])})</option>`).join('');
    $('s-plan').value = new URLSearchParams(location.search).get('plan') || 'crew';
    if (!$('s-plan').value) $('s-plan').value = 'crew';
    draw(); sync();
    if (/^BZ-[A-F0-9]{8}$/.test(new URLSearchParams(location.search).get('welcome') || '')) $('welcome').textContent = `Thank you. Your free trial is set up (reference ${new URLSearchParams(location.search).get('welcome')}). We will email your sign-in details within one business day.`;
  }).catch((x) => { $('plans').innerHTML = `<p class="error">${esc(x.message)}</p>`; });
  const MODEL_SHORT = { subscription: 'monthly', usage: 'pay as you go', whitelabel: 'one-time' };
})();
