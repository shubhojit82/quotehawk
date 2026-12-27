// Remembers referral links and shows customer reviews on a rotating 3D glass pentagon.
// Real, approved reviews are used when there are any; until then clearly labelled samples are shown.
(() => {
  const ref = new URLSearchParams(location.search).get('ref');
  if (/^QH-[A-F0-9]{8}$/.test(ref || '')) sessionStorage.setItem('qh-ref', ref);

  const SAMPLES = [
    { name: 'Priya Raman', rating: 5, text: 'Typed the problem, had a fair price in a minute, and the electrician arrived on the day Maya booked. No chasing.' },
    { name: 'Marcus Bell', rating: 5, text: 'The estimate matched the final invoice to the dollar. That never happens with plumbers.' },
    { name: 'Elena Garcia', rating: 4, text: 'Fast AC repair. I liked seeing who was assigned and when they would arrive.' },
    { name: 'Tom Okafor', rating: 5, text: 'Called, spoke to Maya, and a painter was booked before I hung up. Very smooth.' },
    { name: 'Hannah Weiss', rating: 5, text: 'Clear itemised quote, easy to approve on my phone, and the team kept me updated at every step.' },
    { name: 'Sam Whitfield', rating: 4, text: 'Good value and honest pricing. The calendar link made it easy to plan around the visit.' }
  ];
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  // a simple portrait (no photos are collected), coloured from the name
  const avatar = (name) => { const h = hue(name), skin = 38 + (h % 5) * 8; return `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="hsl(${h} 55% 32%)"/><path d="M10 64c0-14 9-22 22-22s22 8 22 22z" fill="hsl(${(h + 40) % 360} 65% 58%)"/><circle cx="32" cy="26" r="11" fill="hsl(28 45% ${skin + 20}%)"/><path d="M21 25c0-9 6-13 11-13s11 4 11 13c-3-5-7-6-11-6s-8 1-11 6z" fill="hsl(${h % 40} 35% 18%)"/></svg>`; };
  const stars = (n) => `<span class="qh-rv-stars" role="img" aria-label="${n} out of 5 stars">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;

  const build = (list, sample) => {
    const n = list.length, FACES = 5, STEP = 360 / FACES;
    const box = el('section', 'qh-reviews no-print');
    box.innerHTML = '<h2>What our customers say</h2>';
    const sub = el('p', 'qh-rv-sub'); sub.textContent = sample ? 'Sample reviews, shown until customers publish their own.' : 'Real reviews from customers who allowed us to share them.';
    const stage = el('div', 'qh-rv-stage'), prism = el('div', 'qh-rv-prism');
    stage.tabIndex = 0; stage.setAttribute('role', 'group'); stage.setAttribute('aria-roledescription', 'carousel'); stage.setAttribute('aria-label', 'Customer reviews');
    const faces = Array.from({ length: FACES }, (_, i) => { const f = el('figure', 'qh-rv-face'); f.style.setProperty('--i', i); prism.appendChild(f); return f; });
    const fill = (f, r) => {
      f.innerHTML = `<div class="qh-rv-head"><span class="qh-rv-ava">${avatar(r.name)}</span><div><b></b>${stars(r.rating)}</div></div><blockquote></blockquote>${sample ? '<small class="qh-rv-tag">Sample</small>' : ''}`;
      f.querySelector('b').textContent = r.name; f.querySelector('blockquote').textContent = r.text;
    };
    const mod = (a, m) => ((a % m) + m) % m;
    let k = 0;
    const go = (to) => {
      k = to;
      for (const d of [-2, -1, 0, 1, 2]) fill(faces[mod(k + d, FACES)], list[mod(k + d, n)]); // faces at the back change while hidden
      prism.style.transform = `translateZ(calc(var(--r) * -1)) rotateY(${-STEP * k}deg)`;
      faces.forEach((f, i) => { f.setAttribute('aria-hidden', String(i !== mod(k, FACES))); f.dataset.pos = mod(i - k + 2, FACES) - 2; }); // -2..2 around the front face; used by the wide layout
    };
    const nav = el('div', 'qh-rv-nav');
    for (const [label, sign, text] of [['Previous review', -1, '‹'], ['Next review', 1, '›']]) {
      const b = el('button'); b.type = 'button'; b.setAttribute('aria-label', label); b.textContent = text;
      b.addEventListener('click', () => go(k + sign));
      nav.appendChild(b);
    }
    stage.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(k - 1); if (e.key === 'ArrowRight') go(k + 1); });
    let hold = false;
    for (const ev of ['mouseenter', 'focusin', 'touchstart']) box.addEventListener(ev, () => { hold = true; });
    for (const ev of ['mouseleave', 'focusout']) box.addEventListener(ev, () => { hold = false; });
    stage.appendChild(prism);
    box.append(sub, stage, nav);
    go(0);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => { if (!hold && !document.hidden && !box.hidden) go(k + 1); }, 4500);
    return box;
  };

  const show = (box) => () => { box.hidden = !['', '#home'].includes(location.hash) && Boolean(document.getElementById('site-footer')); };
  const mount = (list, sample) => {
    const link = el('link'); link.rel = 'stylesheet'; link.href = '/reviews.css'; document.head.appendChild(link);
    const box = build(list, sample);
    const before = document.getElementById('site-footer') || document.querySelector('footer');
    before.parentNode.insertBefore(box, before);
    addEventListener('hashchange', show(box));
    show(box)();
  };
  fetch('/api/reviews').then((r) => (r.ok ? r.json() : [])).catch(() => []).then((list) => (list.length ? mount(list, false) : mount(SAMPLES, true)));
})();
