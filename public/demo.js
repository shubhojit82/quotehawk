// Looping product demo in the hero: speak the job, form fills, quote builds, request is sent.
(() => {
  const SCENES = [
    { say: 'My AC upstairs is blowing warm air.', name: 'David Chen', phone: '(555) 774-2091', items: [['Refrigerant top-up and pressure check', 165], ['Evaporator coil chemical clean', 120]] },
    { say: 'Kitchen sink is leaking, please replace the valve.', name: 'Sarah Jenkins', phone: '(555) 390-1180', items: [['Shut-off valve replacement', 115], ['Leak repair and pressure test', 95]] },
    { say: 'A breaker keeps tripping in the bedroom.', name: 'Marcus Rivera', phone: '(555) 482-9104', items: [['AFCI breaker replacement', 95], ['Electrical panel inspection', 145]] }
  ];
  let scene = 0, narrate = false, paused = false;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  class QuoteDemo extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `
        <div class="qd" role="img" aria-label="Demo: a customer describes a problem and gets an itemized quote">
          <div class="qd-top"><span class="qd-live">● Demo</span><span class="qd-step"></span></div>
          <div class="qd-voice"><div class="qd-orb"></div><div class="qd-wave">${'<i></i>'.repeat(18)}</div></div>
          <div class="qd-field qd-job"><small>The job</small><span></span></div>
          <div class="qd-row"><div class="qd-field qd-name"><small>Name</small><span></span></div><div class="qd-field qd-phone"><small>Phone</small><span></span></div></div>
          <div class="qd-btn qd-gen">Generate quote</div>
          <div class="qd-quote"><div class="qd-lines"></div><div class="qd-total"><span>Total incl. tax</span><b></b></div></div>
          <div class="qd-btn qd-send">Submit request</div>
          <div class="qd-bar"><i></i></div>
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
      if (!narrate || !window.speechSynthesis || window.state?.mayaOpen) return;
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
    reset() {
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
          return;
        }
        for (;;) {
          const s = SCENES[scene % SCENES.length];
          this.reset();
          this.step('1. Say the problem', 10);
          this.q('.qd-voice').classList.add('talking');
          this.speak(s.say);
          await this.type('.qd-job', s.say, narrate ? 65 : 45, run);
          this.q('.qd-voice').classList.remove('talking');
          await this.wait(600, run);
          this.step('2. Add your details', 35);
          await this.type('.qd-name', s.name, 55, run);
          await this.type('.qd-phone', s.phone, 40, run);
          await this.press('.qd-gen', run);
          this.step('3. See the price', 60);
          const fin = this.totals(s);
          this.q('.qd-quote').classList.add('show');
          for (const li of fin.line_items) { await this.wait(450, run); this.addLine(li); }
          for (let i = 1; i <= 20; i++) { this.q('.qd-total b').textContent = formatMoney(fin.total * i / 20); await this.wait(40, run); }
          this.speak(`Your estimate is ${formatMoney(fin.total)}.`);
          await this.wait(2200, run);
          this.step('4. Send it to the team', 85);
          await this.press('.qd-send', run);
          this.q('.qd-send').textContent = '✓ Request received';
          this.q('.qd-send').classList.add('done');
          this.step('Done. The team follows up.', 100);
          this.speak('Request received. The team will follow up.');
          await this.wait(3000, run);
          scene++;
        }
      } catch (e) { if (e !== 0) console.error(e); }
    }
  }
  customElements.define('quote-demo', QuoteDemo);
})();
