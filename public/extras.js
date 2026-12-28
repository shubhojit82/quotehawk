// Home page sections: service categories, what we handle, callback and FAQ.
(() => {
  const SERVICES = [
    ['❄️', 'AC and heating', 'Warm air, gas top-ups, coil cleaning, thermostats.', 'My AC is not cooling'],
    ['🚰', 'Plumbing', 'Leaks, valves, drains, sinks and toilets.', 'My kitchen sink is leaking'],
    ['⚡', 'Electrical', 'Tripping breakers, panels, outlets and lights.', 'A breaker keeps tripping'],
    ['🎨', 'Painting', 'Rooms, ceilings, patching and primer.', 'Repaint 2 rooms']
  ];
  const LEGWORK = [
    ['🎙️', 'Voice to quote', 'Say the problem and get an itemized estimate.'],
    ['🧮', 'Clear math', 'Line items and tax worked out in front of you.'],
    ['📅', 'Visit booking', 'The team follows up to confirm a time.'],
    ['✍️', 'Online approval', 'Approve your quote from a private link.'],
    ['🚨', 'Urgent flagging', 'Submitted safety issues are flagged for review.'],
    ['⭐', 'Your review', 'Tell us how it went after the job.'],
    ['🤝', 'Refer a friend', 'Share your own link after a finished job.'],
    ['🔔', 'Service reminders', 'Ask us to check back in six months.']
  ];
  const FAQ = [
    ['Is the estimate free?', 'Yes. Getting an estimate costs nothing and needs no account.'],
    ['Is the price final?', 'No. It is an estimate, confirmed after we check the job.'],
    ['What happens after I submit?', 'Your request reaches our team, who contact you to confirm the visit.'],
    ['What do you do with my details?', 'We save them with your quote so we can follow up, even if you do not submit it.'],
    ['What if it is an emergency?', 'If you smell gas, or see fire or sparks, get to safety and call emergency services first.']
  ];
  class HomeExtras extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `
        <div class="container hx">
          <h2>What needs fixing?</h2>
          <div class="hx-grid">${SERVICES.map(([i, t, d, job]) => `<a class="hx-card hx-service" href="/instant?job=${encodeURIComponent(job)}"><b>${i}</b><h3>${t}</h3><p>${d}</p><span>Get estimate →</span></a>`).join('')}</div>
          <h2>Let QuoteHawk do the legwork</h2>
          <div class="hx-grid">${LEGWORK.map(([i, t, d]) => `<div class="hx-card"><b>${i}</b><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
          <div class="hx-two">
            <form class="hx-card">
              <h3>Prefer to talk to a person?</h3><p>Leave your number and we will call you back.</p>
              <input name="name" placeholder="Your name" aria-label="Your name" maxlength="80" required>
              <input name="phone" type="tel" placeholder="Phone number" aria-label="Phone number" maxlength="30" required>
              <input name="email" type="email" placeholder="Email (we confirm here)" aria-label="Email" maxlength="120" required autocomplete="email">
              <input name="topic" placeholder="What is it about? (optional)" aria-label="Topic" maxlength="200">
              <button>Request a callback</button><p class="hx-msg" role="status"></p>
            </form>
            <div class="hx-card"><h3>Questions</h3>${FAQ.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
          </div>
        </div>`;
      const form = this.querySelector('form'), msg = this.querySelector('.hx-msg');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        form.querySelector('button').disabled = true;
        try {
          const res = await fetch('/api/intake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: d.name, phone: d.phone, email: d.email, job: `Callback: ${d.topic || 'general question'}`, callback: true, region: state.countryCode, ref: sessionStorage.getItem('qh-ref'), items: [{ description: 'Callback request', qty: 1, unit: 0 }] }) });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Please try again.');
          form.reset(); msg.textContent = 'Thanks. We will call you back. A confirmation is on its way to your email and phone.';
        } catch (x) { msg.textContent = x.message; }
        form.querySelector('button').disabled = false;
      });
    }
  }
  customElements.define('home-extras', HomeExtras);

  const cta = document.createElement('a');
  cta.className = 'hx-sticky no-print';
  cta.href = '/instant';
  cta.textContent = 'Get a free estimate';
  document.body.appendChild(cta);
})();
