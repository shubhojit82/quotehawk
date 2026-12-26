// Remembers referral links and shows real, approved customer reviews.
(() => {
  const ref = new URLSearchParams(location.search).get('ref');
  if (/^QH-[A-F0-9]{8}$/.test(ref || '')) sessionStorage.setItem('qh-ref', ref);
  fetch('/api/reviews').then((r) => (r.ok ? r.json() : [])).then((list) => {
    if (!list.length) return;
    const box = document.createElement('section');
    box.className = 'qh-reviews no-print';
    const title = document.createElement('h2');
    title.textContent = 'What our customers say';
    const grid = document.createElement('div');
    for (const r of list) {
      const card = document.createElement('figure');
      for (const [tag, text] of [['b', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)], ['blockquote', r.text], ['figcaption', r.name]]) {
        const el = document.createElement(tag);
        el.textContent = text;
        card.appendChild(el);
      }
      grid.appendChild(card);
    }
    box.append(title, grid);
    const before = document.getElementById('site-footer') || document.querySelector('footer');
    before.parentNode.insertBefore(box, before);
    const show = () => { box.hidden = !['', '#home'].includes(location.hash) && Boolean(document.getElementById('site-footer')); };
    addEventListener('hashchange', show);
    show();
  }).catch(() => {});
})();
