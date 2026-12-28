// Dream-world layer for the landing page: illustrated scenes, scroll reveals, 3D tilt, story chapters, a gliding hawk.
// It only decorates what the page already renders (and re-applies itself after every re-render), so the content and
// behaviour of the page are untouched. If this file fails to load, the page simply looks as it did before.
(() => {
  const root = document.getElementById('app-root');
  if (!root) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const q = (s, r = root) => r.querySelector(s), qa = (s, r = root) => [...r.querySelectorAll(s)];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

  /* ---------- illustrations (inline SVG, animated with CSS in dream.css) ---------- */
  const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="dzg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3ee7ff"/><stop offset="1" stop-color="#9d6bff"/></linearGradient>
    <linearGradient id="dzg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3df2a4"/><stop offset="1" stop-color="#3ee7ff"/></linearGradient>
    <linearGradient id="dzg3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc857"/><stop offset="1" stop-color="#ff6b4a"/></linearGradient>
    <linearGradient id="dzg4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6b4a"/><stop offset="1" stop-color="#ff3d71"/></linearGradient>
  </defs></svg>`;
  const svg = (vb, body, cls = '') => `<svg class="sv ${cls}" viewBox="${vb}" aria-hidden="true">${body}</svg>`;
  const SCENE = {
    ac: svg('0 0 120 90', `<rect class="ac-body" x="12" y="10" width="96" height="32" rx="10"/><rect class="ac-slot" x="22" y="32" width="76" height="5" rx="2.5"/><circle class="ac-led" cx="98" cy="20" r="2.5"/>
      <g class="ac-wind"><path d="M24 52q12-8 24 0t24 0t24 0"/><path d="M30 64q12-8 24 0t24 0t16 0"/><path d="M24 76q12-8 24 0t24 0t24 0"/></g>
      <g transform="translate(34 50)"><g class="fl f1"><path d="M0-4v8M-3.5-2l7 4M-3.5 2l7-4"/></g></g><g transform="translate(62 52)"><g class="fl f2"><path d="M0-4v8M-3.5-2l7 4M-3.5 2l7-4"/></g></g><g transform="translate(88 50)"><g class="fl f3"><path d="M0-4v8M-3.5-2l7 4M-3.5 2l7-4"/></g></g>`),
    plumbing: svg('0 0 120 90', `<path class="pl-pipe" d="M8 22h58a14 14 0 0 1 14 14v6"/><rect class="pl-nozzle" x="72" y="42" width="16" height="9" rx="3"/><rect class="pl-knob" x="28" y="8" width="4" height="12"/><circle class="pl-knob" cx="30" cy="8" r="6"/>
      <circle class="pl-drop d1" cx="80" cy="56" r="3"/><circle class="pl-drop d2" cx="80" cy="56" r="3"/><circle class="pl-drop d3" cx="80" cy="56" r="3"/><ellipse class="pl-pool" cx="80" cy="82" rx="24" ry="4"/><ellipse class="pl-rip" cx="80" cy="82" rx="8" ry="2"/>`),
    electrical: svg('0 0 120 90', `<circle class="el-glow" cx="60" cy="38" r="32"/><path class="el-bulb" d="M60 10a24 24 0 0 0-12 44v8h24v-8a24 24 0 0 0-12-44z"/><path class="el-bolt" d="M64 18L48 44h11l-4 20 17-28H61z"/><rect class="el-base" x="50" y="64" width="20" height="6" rx="2"/><rect class="el-base" x="53" y="72" width="14" height="5" rx="2"/>
      <g class="el-sparks"><path d="M16 30l9 4M104 28l-9 5M18 58l10-3M104 56l-10-2"/></g>`),
    painting: svg('0 0 120 90', `<rect class="pt-wall" x="8" y="10" width="104" height="62" rx="7"/><rect class="pt-stripe" x="8" y="32" width="104" height="18" rx="3"/>
      <g class="pt-roller"><rect class="pt-r" x="6" y="24" width="34" height="14" rx="6"/><path class="pt-h" d="M40 31h10v14"/><rect class="pt-grip" x="46" y="45" width="7" height="20" rx="3"/></g><circle class="pt-dr" cx="90" cy="58" r="2.6"/>`)
  };
  const OLD = svg('0 0 260 120', `<path class="o-moon" d="M44 14a15 15 0 1 0 0 24a12 12 0 1 1 0-24z"/><circle class="o-star s1" cx="78" cy="14" r="1.6"/><circle class="o-star s2" cx="96" cy="30" r="1.2"/><circle class="o-star s3" cx="24" cy="52" r="1.3"/>
    <g transform="translate(78 44)"><g class="o-paper p1"><rect x="0" y="0" width="46" height="58" rx="5"/><path d="M8 14h30M8 24h24M8 34h28"/></g></g>
    <g transform="translate(116 52)"><g class="o-paper p2"><rect x="0" y="0" width="42" height="52" rx="5"/><path d="M7 14h26M7 24h20"/></g></g>
    <g transform="translate(170 22)"><g class="o-chat c1"><rect width="58" height="24" rx="12"/><circle cx="19" cy="12" r="2.4"/><circle cx="29" cy="12" r="2.4"/><circle cx="39" cy="12" r="2.4"/></g></g>
    <g transform="translate(186 54)"><g class="o-chat c2"><rect width="56" height="22" rx="11"/><path d="M12 11h30"/></g></g>
    <g transform="translate(212 98)"><g class="o-stamp"><rect x="-34" y="-12" width="68" height="24" rx="5"/><text x="0" y="6" text-anchor="middle">UNPAID</text></g></g>`, 'wide');
  const NEW = svg('0 0 260 120', `<path class="n-line" d="M58 60H202"/>
    <g class="n-node a"><circle cx="36" cy="60" r="24"/><rect x="31" y="46" width="10" height="18" rx="5"/><path d="M26 58a10 10 0 0 0 20 0M36 68v6"/></g>
    <g class="n-node b"><circle cx="98" cy="60" r="24"/><rect x="85" y="46" width="26" height="28" rx="4"/><path d="M91 55h14M91 62h14M91 69h8"/></g>
    <g class="n-node c"><circle cx="160" cy="60" r="24"/><path d="M160 44l14 5v10c0 9-6 15-14 18c-8-3-14-9-14-18V49z"/><path class="n-check" d="M153 60l5 5 9-10"/></g>
    <g class="n-node d"><circle cx="222" cy="60" r="24"/><circle cx="222" cy="60" r="12"/><text x="222" y="65" text-anchor="middle">$</text></g>`, 'wide');
  const STEP = [
    svg('0 0 200 100', `<g class="st-bars">${Array.from({ length: 9 }, (_, i) => `<rect x="${24 + i * 8}" y="40" width="4" height="20" rx="2" style="--k:${i}"/>`).join('')}</g><g class="st-mic"><rect x="90" y="22" width="20" height="36" rx="10"/><path d="M82 48a18 18 0 0 0 36 0M100 66v12M90 78h20"/></g><circle class="st-ring r1" cx="100" cy="40" r="18"/><circle class="st-ring r2" cx="100" cy="40" r="18"/>`),
    svg('0 0 200 100', `<rect class="st-phone" x="72" y="6" width="56" height="88" rx="11"/><rect class="st-screen" x="78" y="16" width="44" height="68" rx="5"/><path class="st-sign" d="M84 62c6-14 9 8 15-4s7 8 13-2 5 6 9 1"/><path d="M84 70h32" class="st-lineS"/><g class="st-ok"><circle cx="118" cy="26" r="8"/><path d="M114 26l3 3 5-6"/></g>`),
    svg('0 0 200 100', `<rect class="st-doc" x="62" y="8" width="76" height="84" rx="8"/><path class="st-lineS" d="M74 26h52M74 38h40M74 50h46"/><circle class="st-coin" cx="100" cy="2" r="9"/><g transform="translate(120 70)"><g class="st-paid"><rect x="-22" y="-10" width="44" height="20" rx="4"/><text x="0" y="5" text-anchor="middle">PAID</text></g></g>`)
  ];
  const HAWK = `<svg viewBox="0 0 100 64" aria-hidden="true"><defs><linearGradient id="dzh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3ee7ff"/><stop offset="1" stop-color="#9d6bff"/></linearGradient></defs>
    <g class="hk-wl"><path d="M50 32C36 14 14 14 1 26C16 25 28 31 41 41Z" fill="url(#dzh)"/></g><g class="hk-wr"><path d="M50 32C64 14 86 14 99 26C84 25 72 31 59 41Z" fill="url(#dzh)"/></g>
    <ellipse cx="50" cy="38" rx="7" ry="13" fill="#eaf2ff"/><circle cx="50" cy="23" r="6" fill="#eaf2ff"/><path d="M50 24l-3 5h6z" fill="#ffc857"/><path d="M44 49l6 13 6-13z" fill="url(#dzh)"/><circle cx="48" cy="22" r="1.2" fill="#05070f"/><circle cx="52" cy="22" r="1.2" fill="#05070f"/></svg>`;
  const PHONE = svg('0 0 80 80', `<g class="ph"><path d="M24 14c4-3 8 0 10 5l2 5c1 3-1 5-3 7c2 6 7 12 13 15c2-2 4-4 7-3l5 2c5 2 8 6 5 10c-4 6-10 8-17 6C27 58 14 42 12 28c-1-6 3-12 12-14z"/></g><path class="ph-w w1" d="M52 16a22 22 0 0 1 14 14"/><path class="ph-w w2" d="M50 6a32 32 0 0 1 24 24"/>`);

  /* ---------- one-time layers: aurora, sparkles, rail, hawk ---------- */
  function ambience() {
    if (document.getElementById('dz-sky')) return;
    document.body.append(el(DEFS));
    const sky = el(`<div id="dz-sky" aria-hidden="true"><i class="au a1"></i><i class="au a2"></i><i class="au a3"></i><div class="dz-sparks"></div></div>`);
    sky.querySelector('.dz-sparks').innerHTML = Array.from({ length: calm ? 0 : 26 }, () => `<i style="left:${rnd(0, 100).toFixed(1)}%;width:${rnd(2, 5).toFixed(1)}px;height:${rnd(2, 5).toFixed(1)}px;animation-duration:${rnd(14, 34).toFixed(1)}s;animation-delay:-${rnd(0, 30).toFixed(1)}s"></i>`).join('');
    document.getElementById('scene')?.after(sky) || document.body.prepend(sky);
    if (!calm) document.body.append(el(`<div id="dz-hawk" aria-hidden="true">${HAWK}</div>`));
    document.body.append(el(`<nav id="dz-rail" aria-label="Page story"><i class="dz-track"><b></b></i></nav>`));
  }

  const targets = () => {
    const secs = qa(':scope > .section'), h2 = qa('.hx > h2');
    return [[q('.hero-section'), 'Say it'], [h2[0], 'Pick your fix'], [h2[1], 'The legwork'], [q('.hx-two'), 'Talk to us'], [secs[0], 'Why switch'], [secs[1], 'How it works'], [secs[2], 'Worldwide'], [q('#compare-section'), 'Compare'], [secs[4], 'Your turn'], [document.querySelector('.qh-reviews'), 'Reviews']]
      .filter(([e]) => e);
  };
  function buildRail() {
    const rail = document.getElementById('dz-rail'); if (!rail) return;
    rail.querySelectorAll('a').forEach((a) => a.remove());
    targets().forEach(([, label], i) => {
      const a = el(`<a href="#" data-i="${i}"><i></i><span>${label}</span></a>`);
      a.addEventListener('click', (e) => { e.preventDefault(); targets()[i]?.[0].scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' }); });
      rail.append(a);
    });
  }

  /* ---------- decorating the page ---------- */
  const mark = (e) => { if (!e || e.dataset.dz) return false; e.dataset.dz = '1'; return true; };
  const chapter = (before, n, text) => { if (before && !before.previousElementSibling?.classList.contains('dz-chap')) before.before(el(`<div class="dz-chap dz-rv"><span>${n}</span><i></i><b>${text}</b></div>`)); };
  function bubbles(sec) { if (!calm && mark(sec)) { sec.classList.add('dz-sec'); sec.insertAdjacentHTML('afterbegin', `<div class="dz-bub" aria-hidden="true">${Array.from({ length: 5 }, () => `<i style="left:${rnd(0, 96).toFixed(0)}%;top:${rnd(0, 90).toFixed(0)}%;width:${rnd(40, 150).toFixed(0)}px;height:${rnd(40, 150).toFixed(0)}px;animation-duration:${rnd(14, 26).toFixed(1)}s;animation-delay:-${rnd(0, 20).toFixed(1)}s"></i>`).join('')}</div>`); } else if (sec) sec.classList.add('dz-sec'); }

  function enhance() {
    const home = q('.hero-section');
    document.body.classList.toggle('dz-home', Boolean(home));
    if (!home) return;
    const secs = qa(':scope > .section'), ex = q('home-extras');
    if (ex) bubbles(ex);

    // services: an animated picture for each trade
    qa('a.hx-service').forEach((a) => {
      const b = a.querySelector('b'); if (!b || b.dataset.dz) return; b.dataset.dz = '1';
      const t = a.querySelector('h3').textContent.toLowerCase();
      const key = /ac|heat/.test(t) ? 'ac' : /plumb/.test(t) ? 'plumbing' : /elec/.test(t) ? 'electrical' : 'painting';
      b.outerHTML = `<div class="dz-scene sc-${key}">${SCENE[key]}</div>`;
    });
    // the legwork: floating glowing icons
    qa('.hx-grid > div.hx-card').forEach((c, i) => { const b = c.querySelector('b'); if (b && mark(b)) { b.className = 'dz-orb'; b.innerHTML = `<span style="animation-delay:-${(i * 0.7).toFixed(1)}s">${b.textContent}</span>`; } });
    // callback and questions
    const cb = q('.hx-two form.hx-card'); if (cb && mark(cb)) cb.prepend(el(`<div class="dz-ring">${PHONE}</div>`));
    const faq = q('.hx-two > div.hx-card'); if (faq && mark(faq)) faq.insertAdjacentHTML('afterbegin', '<div class="dz-qs" aria-hidden="true"><i>?</i><i>?</i><i>?</i></div>');
    // story chapters
    const h2 = qa('.hx > h2');
    chapter(h2[0], '02', 'Pick your fix'); chapter(h2[1], '03', 'We do the legwork'); chapter(q('.hx-two'), '04', 'Talk to a real person');
    chapter(secs[0], '05', 'Why trades switch'); chapter(secs[1], '06', 'How it works'); chapter(secs[2], '07', 'Anywhere in the world'); chapter(q('#compare-section'), '08', 'Why we win'); chapter(secs[4], '09', 'Your turn');

    secs.forEach(bubbles);
    // old way -> new way
    const g2 = secs[0]?.querySelector('.grid-2');
    if (g2 && mark(g2)) {
      g2.classList.add('dz-split');
      const [old, neu] = g2.children;
      old.insertAdjacentHTML('afterbegin', `<div class="dz-scene sc-old">${OLD}</div>`); neu.insertAdjacentHTML('afterbegin', `<div class="dz-scene sc-new">${NEW}</div>`);
      g2.append(el('<div class="dz-portal" aria-hidden="true"><i></i><i></i><b>→</b></div>'));
    }
    // three steps joined by a travelling light
    const g3 = secs[1]?.querySelector('.grid-3');
    if (g3 && mark(g3)) { g3.classList.add('dz-steps'); [...g3.children].forEach((c, i) => c.insertAdjacentHTML('afterbegin', `<div class="dz-scene sc-step">${STEP[i]}</div>`)); g3.append(el('<div class="dz-path" aria-hidden="true"><i></i></div>')); }
    // a turning globe with currencies
    const wc = secs[2]?.querySelector('.card');
    if (wc && mark(wc)) {
      wc.classList.add('dz-world');
      wc.append(el(`<div class="dz-globe" aria-hidden="true"><div class="gl"><i></i><i></i><i></i><i></i></div><div class="orb o1">$</div><div class="orb o2">€</div><div class="orb o3">£</div><div class="orb o4">₹</div></div>`));
    }
    // comparison: our column glows
    qa('#compare-section tr').forEach((tr) => tr.children[1]?.classList.add('dz-hl'));
    qa('#compare-section td').forEach((td) => /^no$/i.test(td.textContent.trim()) && td.classList.add('dz-no'));
    // call to action
    const band = q('.navy-band');
    if (band && mark(band)) band.append(el('<div class="dz-cubes" aria-hidden="true"><div class="cube c1"><s></s><s></s><s></s><s></s><s></s><s></s></div><div class="cube c2"><s></s><s></s><s></s><s></s><s></s><s></s></div><div class="cube c3"><s></s><s></s><s></s><s></s><s></s><s></s></div><i class="dz-halo"></i></div>'));

    reveal(); buildRail(); tick();
  }

  /* ---------- scroll reveals ---------- */
  const io = 'IntersectionObserver' in window && !calm ? new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      if (!isIntersecting) continue;
      target.classList.add('dz-in'); io.unobserve(target);
      setTimeout(() => target.classList.remove('dz-rv', 'dz-in'), 1800);
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }) : null;
  function reveal() {
    if (!io) return;
    qa('.hx > h2, .hx-card, .hx-two > *, .section-header, .section .card, .table-wrap, .navy-band, #compare-section tbody tr, .dz-chap').forEach((e) => {
      if (e.dataset.rv) return; e.dataset.rv = '1';
      const sibs = e.parentElement ? [...e.parentElement.children] : [e];
      e.style.setProperty('--i', Math.min(7, Math.max(0, sibs.indexOf(e))));
      e.classList.add('dz-rv'); io.observe(e);
    });
  }

  /* ---------- 3D tilt with a moving highlight (mouse only) ---------- */
  let hot = null, ptr = null;
  const TILT = '.hx-card, .dz-split > div, .dz-steps > div, .dz-world, .navy-band';
  document.addEventListener('pointermove', (e) => {
    if (calm || e.pointerType !== 'mouse') return;
    ptr = e;
    const t = e.target.closest?.(TILT);
    if (hot && hot !== t) { hot.style.removeProperty('--rx'); hot.style.removeProperty('--ry'); hot = null; }
    if (!t || !root.contains(t)) return;
    hot = t;
    const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    t.classList.add('dz-t');
    t.style.setProperty('--rx', `${((0.5 - y) * 9).toFixed(2)}deg`); t.style.setProperty('--ry', `${((x - 0.5) * 11).toFixed(2)}deg`);
    t.style.setProperty('--gx', `${(x * 100).toFixed(0)}%`); t.style.setProperty('--gy', `${(y * 100).toFixed(0)}%`);
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (hot) { hot.style.removeProperty('--rx'); hot.style.removeProperty('--ry'); hot = null; } }, true);

  /* ---------- scroll: rail progress, parallax sky, gliding hawk ---------- */
  let hx = 0.7, hy = 0.25, ha = 0, queued = false;
  function tick() {
    if (queued) return; queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const y = scrollY, max = Math.max(1, document.documentElement.scrollHeight - innerHeight), p = Math.min(1, y / max);
      document.documentElement.style.setProperty('--sy', y.toFixed(0));
      const rail = document.getElementById('dz-rail');
      if (rail) {
        rail.style.setProperty('--p', (p * 100).toFixed(1) + '%');
        const ts = targets(); let on = 0;
        ts.forEach(([e], i) => { if (e.getBoundingClientRect().top < innerHeight * 0.45) on = i; });
        rail.querySelectorAll('a').forEach((a, i) => a.classList.toggle('on', i === on));
      }
      const hawk = document.getElementById('dz-hawk');
      if (hawk && document.body.classList.contains('dz-home')) {
        const tx = 0.5 + 0.4 * Math.sin(p * 9), ty = 0.3 + 0.2 * Math.cos(p * 6), dx = tx - hx;
        hx += dx * 0.12; hy += (ty - hy) * 0.12; ha += ((dx > 0 ? 14 : -14) - ha) * 0.1;
        hawk.style.transform = `translate3d(${(hx * (innerWidth - 90)).toFixed(0)}px,${(hy * (innerHeight - 70)).toFixed(0)}px,0) rotate(${ha.toFixed(1)}deg) scaleX(${dx >= 0 ? 1 : -1})`;
        if (Math.abs(dx) > 0.001) tick();
      }
    });
  }
  addEventListener('scroll', tick, { passive: true }); addEventListener('resize', tick);

  /* ---------- start, and re-apply whenever the page re-renders ---------- */
  ambience();
  let pending = false;
  new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; enhance(); }); }).observe(root, { childList: true, subtree: true });
  enhance();
})();
