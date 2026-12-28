// Ask Maya: a popup on every public page. The customer chooses to chat (type) or talk (speak and listen). She collects the job, prices it and sends the request to the team.
(() => {
  if (window.QHMaya) return;
  const KEY = 'qh-maya';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canTalk = Boolean(SR && window.speechSynthesis);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const money = (n, q) => new Intl.NumberFormat(q.locale, { style: 'currency', currency: q.currency }).format(n);
  function standing(uid) {
      return `
      <svg viewBox="0 0 180 265" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Maya 3D Standing Concierge">
        <defs>
          <radialGradient id="${uid}-skin" cx="42%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#FFE0C2"/>
            <stop offset="65%" stop-color="#F1BC93"/>
            <stop offset="100%" stop-color="#D79468"/>
          </radialGradient>
          <linearGradient id="${uid}-hair" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#4A2E26"/>
            <stop offset="50%" stop-color="#2B1915"/>
            <stop offset="100%" stop-color="#1A0E0C"/>
          </linearGradient>
          <linearGradient id="${uid}-blazer" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#1E4363"/>
            <stop offset="55%" stop-color="#0F2537"/>
            <stop offset="100%" stop-color="#081521"/>
          </linearGradient>
          <linearGradient id="${uid}-terracotta" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#EE6D4A"/>
            <stop offset="100%" stop-color="#B83E1E"/>
          </linearGradient>
          <linearGradient id="${uid}-blouse" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#FFFDF9"/>
            <stop offset="100%" stop-color="#EFE7DC"/>
          </linearGradient>
          <linearGradient id="${uid}-tablet" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#38BDF8"/>
            <stop offset="50%" stop-color="#0EA5E9"/>
            <stop offset="100%" stop-color="#10B981"/>
          </linearGradient>
          <radialGradient id="${uid}-disc" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95"/>
            <stop offset="65%" stop-color="#E8F1F8" stop-opacity="0.72"/>
            <stop offset="100%" stop-color="#D9532F" stop-opacity="0.28"/>
          </radialGradient>
          <filter id="${uid}-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.5" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
  
        <ellipse cx="90" cy="245" rx="58" ry="13" fill="rgba(15,37,55,0.16)"/>
        <ellipse cx="90" cy="240" rx="56" ry="12" fill="url(#${uid}-disc)" stroke="rgba(255,255,255,0.9)" stroke-width="1.8"/>
        <ellipse cx="90" cy="240" rx="38" ry="7" fill="none" stroke="rgba(217,83,47,0.35)" stroke-width="1.2"/>
  
        <ellipse cx="75" cy="238" rx="10" ry="4.8" fill="#1A1F2C"/>
        <ellipse cx="105" cy="238" rx="10" ry="4.8" fill="#1A1F2C"/>
  
        <path d="M68 158 L87 158 L84 235 L69 235 Z" fill="#132D42"/>
        <path d="M93 158 L112 158 L111 235 L96 235 Z" fill="#0F2537"/>
        <path d="M71 162 L75 232" stroke="rgba(255,255,255,0.14)" stroke-width="2" stroke-linecap="round"/>
  
        <g class="maya-hand-wave">
          <path d="M120 100 C138 98 148 84 152 68" fill="none" stroke="url(#${uid}-blazer)" stroke-width="14" stroke-linecap="round"/>
          <circle cx="153" cy="64" r="8.5" fill="url(#${uid}-skin)"/>
          <path d="M150 56 L151 49 M154 55 L156 48 M158 58 L161 52" stroke="#E5A87D" stroke-width="2.4" stroke-linecap="round"/>
        </g>
  
        <path d="M60 94 C60 83 74 79 90 79 C106 79 120 83 120 94 L117 162 L63 162 Z" fill="url(#${uid}-blazer)"/>
        <path d="M63 96 C66 85 76 82 90 82" fill="none" stroke="rgba(255,255,255,0.3)" stroke-width="2" stroke-linecap="round"/>
        <path d="M77 80 L90 124 L103 80 Z" fill="url(#${uid}-blouse)"/>
        <path d="M75 80 L89 122 L80 120 L69 92 Z" fill="url(#${uid}-terracotta)"/>
        <path d="M105 80 L91 122 L100 120 L111 92 Z" fill="url(#${uid}-terracotta)"/>
        <rect x="64" y="138" width="52" height="5" rx="2.5" fill="url(#${uid}-terracotta)"/>
        <circle cx="90" cy="140.5" r="3" fill="#FFFDF9"/>
  
        <path d="M62 98 C48 112 48 128 60 134" fill="none" stroke="url(#${uid}-blazer)" stroke-width="14" stroke-linecap="round"/>
        <g transform="rotate(-10 56 126)">
          <rect x="36" y="108" width="34" height="44" rx="5" fill="#0F2537" stroke="rgba(255,255,255,0.45)" stroke-width="1.2"/>
          <rect x="39" y="112" width="28" height="36" rx="3" fill="url(#${uid}-tablet)" filter="url(#${uid}-glow)"/>
          <path d="M43 122 H63 M43 128 H59 M43 134 H55" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.9"/>
        </g>
        <circle cx="62" cy="134" r="7" fill="url(#${uid}-skin)"/>
  
        <rect x="82" y="67" width="16" height="16" rx="6" fill="#E3A57C"/>
        <path d="M58 50 C56 22 72 12 90 12 C108 12 124 22 122 50 C123 68 116 80 109 84 L71 84 C64 80 57 68 58 50 Z" fill="url(#${uid}-hair)"/>
        <ellipse cx="90" cy="48" rx="24" ry="27" fill="url(#${uid}-skin)"/>
        <path d="M65 44 C68 22 86 16 106 24 C113 28 116 36 115 44 C105 32 88 28 74 36 Z" fill="url(#${uid}-hair)"/>
        <ellipse cx="75" cy="54" rx="4.5" ry="2.6" fill="#E67A6B" opacity="0.35"/>
        <ellipse cx="105" cy="54" rx="4.5" ry="2.6" fill="#E67A6B" opacity="0.35"/>
        <g class="maya-eye-blink">
          <ellipse cx="80" cy="46" rx="3.1" ry="3.5" fill="#0F2537"/>
          <circle cx="81.2" cy="44.8" r="1.1" fill="#FFFFFF"/>
          <ellipse cx="100" cy="46" rx="3.1" ry="3.5" fill="#0F2537"/>
          <circle cx="101.2" cy="44.8" r="1.1" fill="#FFFFFF"/>
        </g>
        <path d="M75 39 Q80 36.5 85 39" fill="none" stroke="#3B231C" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M95 39 Q100 36.5 105 39" fill="none" stroke="#3B231C" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M81 56 Q90 65 99 56" fill="#FFFFFF" stroke="#B65542" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    }
  // head and shoulders of the same character, for the chat header
  const headshot = (uid) => standing(uid).replace('viewBox="0 0 180 265"', 'viewBox="36 4 108 108"');
  const GREETING = "Hi! I'm Maya ✨ Welcome to QuoteHawk. I'll build your itemized quote in under 60 seconds! First, what's your name?";
  const TAG = "Hi! I'm Maya ✨ Need a fast quote? Click to talk or chat!";
  const CHIPS = {
    name: [],
    job: ['HVAC — AC not cooling', 'Plumbing — Kitchen sink leak', 'Electrical — Breaker panel', 'Painting — 2-room repaint'],
    scope: ['3-ton unit needs gas refill & coil clean', 'Replace brass shutoff valve & P-trap', 'Swap 3 faulty AFCI breakers'],
    where: [],
    confirm: ['Send to the team', 'Not now'],
    done: ['Start a new request']
  };

  const fresh = (open = false, mode = '') => ({ open, mode, step: 'name', data: {}, rec: null, msgs: [{ from: 'bot', text: GREETING }] });
  let st;
  try { st = { ...fresh(), ...JSON.parse(sessionStorage.getItem(KEY)) }; } catch { st = fresh(); }
  if (!(st.step in CHIPS)) st = fresh(st.open);
  if (!st.mode && st.msgs.length > 1) st.mode = 'chat'; // a conversation already in progress
  let busy = false, pickerOpen = false, callOpen = false, contact = { phone: '' };
  const choosing = () => !st.mode || pickerOpen;
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch {} };

  const root = document.createElement('div');
  root.id = 'qh-maya';
  root.className = 'no-print';
  root.innerHTML = `
    <button type="button" class="qm-launch" id="qm-launch" aria-label="Chat with Maya">
      <span class="qm-pill"><span class="qm-pill-head"><i class="qm-dot"></i>Maya ✨</span><span class="qm-pill-text" id="qm-tag">${TAG}</span></span>
      <span class="qm-figure">${standing('qm-fig')}</span>
    </button>
    <section class="qm-panel" id="qm-panel" role="dialog" aria-label="Chat with Maya">
      <header class="qm-head"><span class="qm-ava">${headshot('qm-head')}<i></i></span><div><b>Maya</b><small>Online · Personal Quote Concierge</small></div><button type="button" class="qm-x wide" id="qm-mode"></button><button type="button" class="qm-x" id="qm-callbtn" title="Call us" aria-label="Call us">📞</button><button type="button" class="qm-x" id="qm-new" title="New chat" aria-label="New chat">↺</button><button type="button" class="qm-x" id="qm-close" aria-label="Close">✕</button></header>
      <div class="qm-body" id="qm-body" aria-live="polite"></div>
      <div class="qm-chips" id="qm-chips"></div>
      <div class="qm-status" id="qm-status" role="status" hidden></div>
      <form class="qm-form" id="qm-form" autocomplete="off">
        <input class="qm-hp" id="qm-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
        <button type="button" class="qm-mic" id="qm-mic" title="Speak" aria-label="Speak">🎙</button>
        <input id="qm-input" maxlength="800" placeholder="Type your message..." aria-label="Message">
        <button class="qm-send" id="qm-send" aria-label="Send">➤</button>
      </form>
      <p class="qm-note">We save what you share so the team can follow up.</p>
    </section>`;
  document.body.appendChild(root);
  const $ = (id) => document.getElementById(id);

  const bubble = (m) => {
    if (m.kind === 'estimate' && st.rec) {
      const q = st.rec.quote;
      return `<div class="qm-row"><div class="qm-card"><h4>Your estimate</h4>${q.items.map((i) => `<div class="qm-line"><span>${esc(i.description)}${i.qty > 1 ? ` × ${i.qty}` : ''}</span><span>${money(i.total, q)}</span></div>`).join('')}<div class="qm-line"><span>${esc(q.taxLabel)} ${q.taxRate}%</span><span>${money(q.tax, q)}</span></div><div class="qm-total"><span>Total</span><b>${money(q.total, q)}</b></div></div></div>`;
    }
    if (m.kind === 'sent' || m.kind === 'draft') {
      const id = esc(st.rec?.id), tok = esc(st.rec?.token);
      return `<div class="qm-row"><div class="qm-card"><p>${m.kind === 'sent' ? `<b>✓ All set, ${esc(st.data.name.split(/\s+/)[0])}! Thank you.</b> Your reference is <b>${id}</b>. Our team will contact you to confirm.` : `No problem. Your estimate <b>${id}</b> is saved as a draft. You can send it later.`}</p><div class="qm-links"><a class="qm-link" href="/quote#${id}.${tok}">View your quote</a><a class="qm-link primary" href="/account/#claim=${id}.${tok}">Track this request</a></div></div></div>`;
    }
    return `<div class="qm-row ${m.from}"><div class="qm-msg ${m.from}">${esc(m.text)}</div></div>`;
  };

  const chooser = () => `<div class="qm-choose"><div class="qm-row bot"><div class="qm-msg bot">Hi! I'm Maya ✨ How would you like to talk?</div></div>
    <button type="button" class="qm-opt" data-mode="chat"><b>💬 Chat</b><small>Type your answers. Quiet and private.</small></button>
    <button type="button" class="qm-opt" data-mode="talk" ${canTalk ? '' : 'disabled'}><b>🎙 Talk</b><small>${canTalk ? 'Speak with me and hear my replies. Your browser will ask to use the microphone.' : 'Not supported in this browser. Please chat instead.'}</small></button>
    <button type="button" class="qm-opt" data-call="1"><b>📞 Call</b><small>Our customer service (Maya) talks through the problem, books your visit and assigns a technician.</small></button>
    ${callOpen ? `<div class="qm-call">${contact.phone ? `<a class="qm-link primary" href="tel:${esc(contact.phone.replace(/[^\d+]/g, ''))}">📞 Call ${esc(contact.phone)}</a><p>or have Maya call you:</p>` : '<p>Enter your number and Maya will call you now:</p>'}
      <form id="qm-callme"><input name="name" maxlength="80" placeholder="Your name" aria-label="Your name" autocomplete="name"><input name="phone" type="tel" maxlength="30" required placeholder="Your phone, e.g. +1 555 123 4567" aria-label="Your phone number" autocomplete="tel"><input class="qm-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><button class="qm-link primary">Have Maya call me</button></form><p class="qm-callres" id="qm-callres" role="status"></p></div>` : ''}</div>`;
  function render() {
    const body = $('qm-body');
    $('qm-panel').classList.toggle('choosing', choosing());
    $('qm-mode').textContent = st.mode === 'talk' ? '💬 Switch to chat' : '🎙 Talk instead';
    $('qm-mode').hidden = !canTalk || choosing();
    if (choosing()) { body.innerHTML = chooser(); $('qm-chips').innerHTML = ''; return; }
    body.innerHTML = st.msgs.map(bubble).join('') + (busy ? '<div class="qm-row"><div class="qm-msg bot qm-typing"><i></i><i></i><i></i></div></div>' : '');
    $('qm-chips').innerHTML = busy ? '' : (CHIPS[st.step] || []).map((c) => `<button type="button" class="qm-chip">${esc(c)}</button>`).join('');
    $('qm-send').disabled = busy;
    body.scrollTop = body.scrollHeight; // after the chips, which change the height of the list
  }

  const push = (m) => { st.msgs.push(m); save(); render(); if (m.from === 'bot') speak(spoken(m)); };
  const spoken = (m) => m.text || (m.kind === 'estimate' ? `Your estimate comes to ${money(st.rec.quote.total, st.rec.quote)}.` : m.kind === 'sent' ? `All set, ${st.data.name.split(/\s+/)[0]}. Your reference is on the screen and the team will contact you to confirm.` : 'No problem. Your estimate is saved as a draft.');

  // Talk mode: Maya speaks every reply, then listens for the answer. Typing still works.
  let rec = null, queued = 0;
  const status = (t) => { $('qm-status').textContent = t; $('qm-status').hidden = !t; };
  const hush = () => { if (rec) { const r = rec; rec = null; try { r.abort(); } catch {} } $('qm-mic')?.classList.remove('on'); };
  let clip = null; // the shared server voice, when TTS_API_KEY is set (the same voice as the phone agent)
  function stopVoice() { queued = 0; hush(); try { speechSynthesis.cancel(); } catch {} if (clip) { clip.onended = clip.onerror = null; clip.pause(); clip = null; } status(''); }
  // the friendliest female voice this device has, in the visitor's language
  const SWEET = /Aria|Jenny|Ava\b|Samantha|Allison|Serena|Karen|Moira|Tessa|Zira|Google US English|Google UK English Female|Female/i, MALE = /\b(Male|David|Mark|Alex|Daniel|Fred|Tom|Guy|Ryan)\b/i;
  function sweetVoice() {
    const lang = (navigator.language || 'en-US').slice(0, 2).toLowerCase();
    const all = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang) && !MALE.test(v.name));
    return all.find((v) => /Natural|Neural|Online/i.test(v.name) && SWEET.test(v.name)) || all.find((v) => SWEET.test(v.name)) || all[0];
  }
  try { speechSynthesis.getVoices(); } catch {} // starts loading the voice list
  function speak(text, backup) {
    text = text && text.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').trim(); // no emoji read aloud
    if (!canTalk || st.mode !== 'talk' || !st.open || !text) return;
    hush();
    const done = () => { if (--queued <= 0) { queued = 0; listen(); } };
    if (!backup && contact?.tts && text.length <= 400) { // Maya's own voice, the same as on the phone; the browser voice is the backup
      queued++; status('Maya is speaking…');
      const a = (clip = new Audio(`/api/tts?text=${encodeURIComponent(text)}`));
      a.onended = () => { if (clip === a) { clip = null; done(); } };
      a.onerror = () => { if (clip === a) { clip = null; queued--; speak(text, true); } };
      a.play().catch(() => a.onerror?.());
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    const v = sweetVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    u.pitch = 1.15; u.rate = 0.95; // a little higher and slower: warm and friendly
    queued++; status('Maya is speaking…');
    u.onend = u.onerror = () => { if (--queued <= 0) { queued = 0; listen(); } };
    speechSynthesis.speak(u);
  }
  // people say "john at example dot com"
  const heard = (t) => (/\sdot\s/i.test(t) ? t.replace(/\s+at\s+/gi, '@').replace(/\s+dot\s+/gi, '.') : t);
  function listen() {
    if (!canTalk || st.mode !== 'talk' || !st.open || busy || queued || st.step === 'done') return;
    hush();
    const r = (rec = new SR());
    let got = false;
    r.lang = navigator.language || 'en-US';
    $('qm-mic').classList.add('on'); status('🎙 Listening… speak now');
    r.onresult = (e) => { got = true; say(heard(e.results[0][0].transcript)); };
    r.onend = r.onerror = () => { if (rec !== r) return; rec = null; $('qm-mic').classList.remove('on'); status(got ? '' : 'I did not hear you. Tap the microphone when you are ready.'); };
    try { r.start(); } catch { rec = null; status('Tap the microphone to answer.'); }
  }
  function setMode(mode) {
    stopVoice(); pickerOpen = false; st.mode = mode; save(); render();
    if (mode === 'talk') { const last = st.msgs.filter((m) => m.from === 'bot').at(-1); if (last) speak(spoken(last)); else listen(); setTimeout(() => $('qm-input').focus(), 0); }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function bot(text, kind) {
    busy = true; render();
    await sleep(450);
    busy = false;
    push(kind ? { from: 'bot', kind } : { from: 'bot', text });
  }

  async function api(path, body) {
    const customer = localStorage.getItem('qh-cust');
    const res = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(customer && { authorization: `Bearer ${customer}` }) }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Cannot reach the server. Try again.');
    return data;
  }
  const region = () => {
    const pick = document.getElementById('region')?.value;
    if (pick) return pick;
    try { return state.countryCode || 'US'; } catch { return 'US'; }
  };

  async function price() {
    const d = st.data;
    busy = true; render();
    try {
      const r = await api('quotes', { name: d.name, phone: d.phone, email: d.email, job: `${d.job}. ${d.scope}`.slice(0, 800), region: region(), ref: sessionStorage.getItem('qh-ref') });
      st.rec = { id: r.id, token: r.token, quote: r.quote };
      st.step = 'confirm';
      busy = false;
      push({ from: 'bot', kind: 'estimate' });
      await bot('Here is your quick estimate! Shall I send it to the team so they can confirm the visit and the final price?');
    } catch (e) {
      busy = false;
      await bot(`${e.message} You can send your details again.`);
    }
  }

  async function submit() {
    busy = true; render();
    try {
      await api(`quotes/${st.rec.id}/submit`, { token: st.rec.token, address: st.data.where, website: $('qm-hp').value });
      st.step = 'done';
      busy = false;
      push({ from: 'bot', kind: 'sent' });
    } catch (e) {
      busy = false;
      await bot(`${e.message} Say "send" to try again.`);
    }
  }

  async function advance(text) {
    const d = st.data;
    if (st.step === 'name') {
      d.name = text.slice(0, 80); st.step = 'job';
      return bot(`Nice to meet you, ${d.name.split(/\s+/)[0]}! What trade or issue can we help you with today?`);
    }
    if (st.step === 'job') {
      d.job = text; st.step = 'scope';
      return bot(`Got it — "${text}". Could you share a few quick job details so I can itemize parts and labor accurately?`);
    }
    if (st.step === 'scope') {
      d.scope = text; st.step = 'where';
      return bot('Almost done! What is your location or preferred timing, plus your email (required, we send your confirmation there) and, if you like, a phone number for text updates?');
    }
    if (st.step === 'where') {
      const email = text.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0] || '';
      const phone = text.replace(email, '').match(/\+?\d[\d\s\-().]{6,}\d/)?.[0].trim() || '';
      if (!email) return bot('I still need your email address so I can send your confirmation. You can add a phone number too.');
      d.where = text.replace(email, '').replace(phone, '').replace(/^[\s,;—-]+|[\s,;—-]+$/g, '').slice(0, 200);
      Object.assign(d, { email, phone });
      return price();
    }
    if (st.step === 'confirm') {
      if (/^(send|yes|y\b|ok|sure|please)/i.test(text)) return submit();
      st.step = 'done';
      return bot('', 'draft');
    }
  }

  async function say(raw) {
    const text = raw.trim();
    if (!text || busy) return;
    if (st.step === 'done') st = fresh(true, st.mode);
    push({ from: 'user', text });
    await advance(text);
  }

  function open() {
    st.open = true; save();
    $('qm-panel').classList.add('open');
    $('qm-launch').classList.add('hide');
    document.getElementById('nav-maya')?.classList.add('active');
    render();
    setTimeout(() => $('qm-input').focus(), 250);
  }
  // the "Call us" buttons in the page header open the popup straight on the call options
  function callUs() { stopVoice(); pickerOpen = true; callOpen = true; open(); setTimeout(() => document.querySelector('.qm-call')?.scrollIntoView({ block: 'nearest' }), 300); }
  function close() {
    stopVoice();
    st.open = false; save();
    $('qm-panel').classList.remove('open');
    $('qm-launch').classList.remove('hide');
    document.getElementById('nav-maya')?.classList.remove('active');
  }

  $('qm-launch').addEventListener('click', open);
  $('qm-close').addEventListener('click', close);
  $('qm-new').addEventListener('click', () => { if (busy) return; stopVoice(); st = fresh(true, st.mode); save(); render(); if (st.mode === 'talk') speak(GREETING); });
  $('qm-mode').addEventListener('click', () => setMode(st.mode === 'talk' ? 'chat' : 'talk'));
  $('qm-body').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b && !b.disabled) return setMode(b.dataset.mode);
    if (e.target.closest('[data-call]')) { callOpen = !callOpen; render(); }
  });
  $('qm-callbtn').addEventListener('click', () => { stopVoice(); pickerOpen = true; callOpen = true; render(); });
  $('qm-body').addEventListener('submit', async (e) => {
    if (e.target.id !== 'qm-callme') return;
    e.preventDefault();
    const f = e.target, out = $('qm-callres'), btn = f.querySelector('button');
    btn.disabled = true; out.textContent = 'One moment…';
    try {
      const r = await api('call-me', { name: f.name.value, phone: f.phone.value, website: f.website.value });
      out.textContent = r.status === 'calling' ? 'Calling you now. Please pick up: Maya will book your visit and assign a technician.' : 'Thank you. We have your number and a team member will call you back shortly.';
    } catch (x) { out.textContent = x.message; btn.disabled = false; }
    out.scrollIntoView({ block: 'nearest' });
  });
  $('qm-chips').addEventListener('click', (e) => { const b = e.target.closest('.qm-chip'); if (b) say(b.textContent); });
  $('qm-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('qm-input'), v = input.value;
    input.value = '';
    say(v);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st.open) close(); });
  // every "Ask Maya" link opens the popup instead of changing page
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href="/#maya"], a[href="#maya"]');
    if (!a) return;
    e.preventDefault();
    document.getElementById('mobile-drawer')?.classList.add('hidden');
    open();
  });

  if (!SR) $('qm-mic').remove();
  else $('qm-mic').addEventListener('click', () => {
    if (rec) return hush(); // tap again to stop listening
    try { speechSynthesis.cancel(); } catch {}
    queued = 0;
    const r = (rec = new SR()), mic = $('qm-mic');
    r.lang = navigator.language || 'en-US';
    mic.classList.add('on');
    r.onresult = (e) => say(heard(e.results[0][0].transcript));
    r.onend = r.onerror = () => { if (rec === r) rec = null; mic.classList.remove('on'); status(''); };
    r.start();
  });

  fetch('/api/contact').then((r) => r.json()).then((c) => { contact = c; if (choosing()) render(); }).catch(() => {});
  try { $('qm-tag').textContent = getT().mayaTag; } catch {} // the home page translates the greeting
  window.QHMaya = { open, close, call: callUs, isOpen: () => st.open };
  render();
  if (st.open || location.hash === '#maya') open();
})();
