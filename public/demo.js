// Looping product demo in the hero: speak the job, form fills, quote builds, request is sent. The card then flips to show what happens next, from allocation to closure.
(() => {
  const SCENES = [
    { say: 'My AC upstairs is blowing warm air.', name: 'David Chen', trade: 'HVAC', phone: '(555) 774-2091', items: [['Refrigerant top-up and pressure check', 165], ['Evaporator coil chemical clean', 120]] },
    { say: 'Kitchen sink is leaking, please replace the valve.', name: 'Sarah Jenkins', trade: 'plumbing', phone: '(555) 390-1180', items: [['Shut-off valve replacement', 115], ['Leak repair and pressure test', 95]] },
    { say: 'A breaker keeps tripping in the bedroom.', name: 'Marcus Rivera', trade: 'electrical', phone: '(555) 482-9104', items: [['AFCI breaker replacement', 95], ['Electrical panel inspection', 145]] }
  ];
  let scene = 0, narrate = false, paused = false;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  class QuoteDemo extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `
        <div class="qd-flip" role="img" aria-label="Demo: a customer describes a problem and gets an itemized quote, then the card flips to show the request being allocated to a technician and followed through to closure">
        <div class="qd-in">
        <div class="qd qd-front">
          <div class="qd-top"><span class="qd-live">● Demo · sample story</span><span class="qd-step"></span></div>
          <div class="qd-journey"><span>Ask</span><span>Quote</span><span>Schedule</span><span>Fix</span><span>Pay</span><span>Review</span><span>Refer</span></div>
          <div class="qd-form">
          <div class="qd-voice"><div class="qd-orb"></div><div class="qd-wave">${'<i></i>'.repeat(18)}</div></div>
          <div class="qd-field qd-job"><small>The job</small><span></span></div>
          <div class="qd-row"><div class="qd-field qd-name"><small>Name</small><span></span></div><div class="qd-field qd-phone"><small>Phone</small><span></span></div></div>
          <div class="qd-btn qd-gen">Generate quote</div>
          <div class="qd-quote"><div class="qd-lines"></div><div class="qd-total"><span>Total incl. tax</span><b></b></div></div>
          <div class="qd-btn qd-send">Submit request</div>
          </div>
          <div class="qd-bar"><i></i></div>
        </div>
        <div class="qd qd-back" aria-hidden="true">
          <div class="qd-top"><span class="qd-live">● What happens next</span><span class="qd-bstep"></span></div>
          <h4>Your request never sits idle</h4>
          <ol class="qd-tl"></ol>
          <div class="qd-bar"><i></i></div>
        </div>
        </div>
        </div>
        <div class="qd-controls"><button type="button" data-a="sound"></button><button type="button" data-a="pause"></button></div>`;
      this.onclick = (e) => {
        const a = e.target.dataset.a;
        if (a === 'sound') { narrate = !narrate; paused = false; if (!narrate) speechSynthesis?.cancel(); this.start(); }
        if (a === 'pause') { paused = !paused; if (paused) speechSynthesis?.cancel(); this.labels(); }
      };
      this.start();
    }
    disconnectedCallback() { this.run = (this.run || 0) + 1; window.speechSynthesis?.cancel(); }
    q(s) { return this.querySelector(s); }
    labels() {
      this.q('[data-a="sound"]').textContent = narrate ? '🔊 Narration on' : '🔈 Play with narration';
      this.q('[data-a="pause"]').textContent = paused ? '▶ Play' : '❚❚ Pause';
    }
    speak(text) {
      // stay quiet when another screen (e.g. Maya) is covering the demo
      if (!narrate || !window.speechSynthesis || window.QHMaya?.isOpen()) return;
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    }
    async wait(ms, run) {
      for (let t = 0; t < ms; t += 50) {
        await new Promise((r) => setTimeout(r, 50));
        while (paused && run === this.run) await new Promise((r) => setTimeout(r, 100));
        if (run !== this.run) throw 0;
      }
    }
    step(text, pct) { this.q('.qd-step').textContent = text; this.q('.qd-bar i').style.width = `${pct}%`; }
    async type(sel, text, ms, run) {
      const el = this.q(`${sel} span`);
      this.q(sel).classList.add('on');
      for (let i = 1; i <= text.length; i++) { el.textContent = text.slice(0, i); await this.wait(ms, run); }
      this.q(sel).classList.remove('on');
    }
    async press(sel, run) { this.q(sel).classList.add('press'); await this.wait(350, run); this.q(sel).classList.remove('press'); }
    totals(s) {
      // uses the page's own currency and tax settings
      const c = getCountry();
      const fin = computeFinancials(s.items.map(([description, price]) => ({ description, quantity: 1, unit_price: Math.round(price * c.rateScale) })), c.taxRate);
      return fin;
    }
    chapter(n) { this.querySelectorAll('.qd-journey span').forEach((e, i) => { e.className = i < n ? 'done' : i === n ? 'now' : ''; }); }
    // what happens after the request reaches the business: from allocation to closure
    steps(s, total) {
      const first = s.name.split(' ')[0];
      return [
        ['Request received', 'Now', `${first}'s request lands in the team CRM and the team is alerted.`],
        ['Technician assigned', 'When the visit is booked', `A free ${s.trade} technician with the right skills is assigned to the time you pick. Nobody is double booked.`],
        ['Visit confirmed', 'Minutes later', `${first} gets a text and email with the time and an add-to-calendar link.`],
        ['Fixed on site', 'Visit day', 'The technician arrives and completes the job.'],
        ['Paid', 'Same day', `Invoice ${total} is sent and paid.`],
        ['Closed with a review', 'After the job', `${first} leaves a review, and can refer a friend.`]
      ];
    }
    reset() {
      this.q('.qd-flip').classList.remove('flipped');
      this.q('.qd-back').setAttribute('aria-hidden', 'true');
      this.q('.qd-tl').innerHTML = '';
      this.q('.qd-back .qd-bar i').style.width = '0';
      this.q('.qd-bstep').textContent = '';
      this.querySelectorAll('.qd-field span').forEach((e) => { e.textContent = ''; });
      this.q('.qd-lines').innerHTML = '';
      this.q('.qd-total b').textContent = '';
      this.q('.qd-quote').classList.remove('show');
      this.q('.qd-send').textContent = 'Submit request';
      this.q('.qd-send').classList.remove('done');
    }
    addLine(li) {
      const row = document.createElement('div');
      row.className = 'qd-line';
      row.innerHTML = '<span></span><b></b>';
      row.firstChild.textContent = li.description;
      row.lastChild.textContent = formatMoney(li.line_total);
      this.q('.qd-lines').appendChild(row);
    }
    async start() {
      const run = (this.run = (this.run || 0) + 1);
      this.labels();
      try {
        if (still) {
          const s = SCENES[0], fin = this.totals(s);
          this.q('.qd-job span').textContent = s.say; this.q('.qd-name span').textContent = s.name; this.q('.qd-phone span').textContent = s.phone;
          fin.line_items.forEach((li) => this.addLine(li)); this.q('.qd-total b').textContent = formatMoney(fin.total); this.q('.qd-quote').classList.add('show');
          this.chapter(1);
          return;
        }
        for (;;) {
          const s = SCENES[scene % SCENES.length];
          this.reset();
          this.step('1. Say the problem', 6);
          this.chapter(0);
          this.q('.qd-voice').classList.add('talking');
          this.speak(s.say);
          await this.type('.qd-job', s.say, narrate ? 65 : 45, run);
          this.q('.qd-voice').classList.remove('talking');
          await this.wait(600, run);
          this.step('2. Add your details', 14);
          await this.type('.qd-name', s.name, 55, run);
          await this.type('.qd-phone', s.phone, 40, run);
          await this.press('.qd-gen', run);
          this.step('3. See the price', 24);
          this.chapter(1);
          const fin = this.totals(s);
          this.q('.qd-quote').classList.add('show');
          for (const li of fin.line_items) { await this.wait(450, run); this.addLine(li); }
          for (let i = 1; i <= 20; i++) { this.q('.qd-total b').textContent = formatMoney(fin.total * i / 20); await this.wait(40, run); }
          this.speak(`Your estimate is ${formatMoney(fin.total)}.`);
          await this.wait(2200, run);
          this.step('4. Send it to the team', 32);
          await this.press('.qd-send', run);
          this.q('.qd-send').textContent = '✓ Request received';
          this.q('.qd-send').classList.add('done');
          this.step('Request sent', 36);
          this.speak('Request received. The team will follow up.');
          await this.wait(1800, run);
          const steps = this.steps(s, formatMoney(fin.total));
          const list = this.q('.qd-tl');
          list.innerHTML = steps.map(([title, when, line], i) => `<li><span class="dot">${i + 1}</span><div><em>${when}</em><b>${title}</b><small>${line}</small></div></li>`).join('');
          this.q('.qd-flip').classList.add('flipped');
          this.q('.qd-back').setAttribute('aria-hidden', 'false');
          await this.wait(1100, run);
          for (const [i, [title, , line]] of steps.entries()) {
            const li = list.children[i];
            li.classList.add('on');
            li.querySelector('.dot').textContent = '✓';
            this.q('.qd-bstep').textContent = `${i + 1} of ${steps.length}`;
            this.q('.qd-back .qd-bar i').style.width = `${((i + 1) / steps.length) * 100}%`;
            this.speak(`${title}. ${line}`);
            await this.wait(narrate ? 4200 : 2300, run);
          }
          await this.wait(2200, run);
          this.q('.qd-flip').classList.remove('flipped');
          await this.wait(1000, run);
          scene++;
        }
      } catch (e) { if (e !== 0) console.error(e); }
    }
  }
  customElements.define('quote-demo', QuoteDemo);
})();
