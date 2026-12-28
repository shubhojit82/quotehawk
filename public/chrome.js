// One header, breadcrumb and footer for every public page.
// Set on <body>: data-crumb="Page name" (shown after Home) and data-region (adds the country switcher on the home page).
(() => {
  const body = document.body, here = location.pathname.replace(/index\.html$/, '');
  const hasRegion = 'region' in body.dataset;
  const crumb = body.dataset.crumb;
  const NAV = [['nav-home', '/', 'Home'], ['nav-create', '/instant', 'Get an estimate'], ['nav-maya', '/#maya', 'Ask Maya'], ['nav-account', '/account/', 'Track my request'], ['nav-pricing', '/pricing', 'Pricing']];
  const isActive = (href) => (href === '/' ? here === '/' : !href.includes('#') && here.startsWith(href));
  const signedIn = Boolean(localStorage.getItem('qh-cust'));
  const me = (() => { try { return JSON.parse(localStorage.getItem('qh-me')) || {}; } catch { return {}; } })();
  const first = (me.name || 'Account').split(' ')[0];
  const link = ([id, href, label]) => `<a id="${id}" class="${isActive(href) ? 'active' : ''}" href="${href}">${label}</a>`;
  const region = hasRegion ? '<button type="button" class="qh-btn qh-region" id="qh-region" title="Country and language"><span id="hdr-flag">🇺🇸</span> <span id="hdr-country">US · USD</span></button>' : '';

  const header = document.getElementById('qh-header');
  if (header) {
    header.outerHTML = `<header id="site-header" class="qh-header no-print">
      <div class="qh-wrap qh-bar">
        <a class="qh-brand" href="/"><span class="qh-mark"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#04101c" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></span><span><b>QuoteHawk</b><small id="hdr-tagline">Say the problem. See the price.</small></span></a>
        <nav class="qh-nav" aria-label="Main">${NAV.map(link).join('')}</nav>
        <div class="qh-actions">${region}<button type="button" class="qh-btn" id="qh-call" title="Talk to customer service">📞 Call us</button>${signedIn ? `<div class="qh-user"><button type="button" class="qh-btn qh-profile" id="qh-profile" aria-haspopup="menu" aria-expanded="false" title="Your profile"><span class="qh-av" data-me="av">${first[0].toUpperCase()}</span><span data-me="first">${first.replace(/[<>&]/g, '')}</span> ▾</button><div class="qh-menu hidden" id="qh-menu" role="menu"><div class="qh-menu-head"><b data-me="name">${(me.name || 'Your account').replace(/[<>&]/g, '')}</b><small data-me="email">${(me.email || '').replace(/[<>&]/g, '')}</small></div><a role="menuitem" href="/account/">My account</a><a role="menuitem" href="/instant">New estimate</a><button type="button" role="menuitem" id="qh-out">Sign out</button></div></div>` : '<a class="qh-cta" href="/account/">Sign in / Register</a>'}<button type="button" class="qh-btn qh-burger" id="qh-burger" aria-label="Menu" aria-expanded="false">☰</button></div>
      </div>
      <div id="mobile-drawer" class="qh-drawer hidden">${NAV.map(link).join('')}<button type="button" id="qh-call-m"><span>📞 Call customer service</span></button>${signedIn ? `<div class="qh-dwho">Signed in as <b data-me="name">${(me.name || 'your account').replace(/[<>&]/g, '')}</b></div><a href="/account/">My account</a><a href="/instant">New estimate</a><button type="button" id="qh-out-m"><span>Sign out</span></button>` : '<a href="/account/">Sign in / Register</a>'}${hasRegion ? '<button type="button" id="qh-region-m"><span>Country &amp; language</span><span id="mob-country-label">🇺🇸 US</span></button>' : ''}</div>
      <nav class="qh-crumbs" aria-label="Breadcrumb"><div class="qh-wrap"><ol><li>${crumb ? '<a href="/">Home</a>' : '<span aria-current="page">Home</span>'}</li>${crumb ? `<li aria-current="page">${crumb.replace(/[<>&]/g, '')}</li>` : ''}</ol></div></nav>
    </header>`;
    const drawer = document.getElementById('mobile-drawer'), burger = document.getElementById('qh-burger');
    burger.addEventListener('click', () => { const open = drawer.classList.toggle('hidden') === false; burger.setAttribute('aria-expanded', open); });
    for (const id of ['qh-call', 'qh-call-m']) document.getElementById(id).addEventListener('click', () => { drawer.classList.add('hidden'); if (window.QHMaya) window.QHMaya.call(); else location.href = '/#maya'; });
    for (const id of ['qh-region', 'qh-region-m']) document.getElementById(id)?.addEventListener('click', () => { drawer.classList.add('hidden'); window.openCountryModal?.(); });
    for (const id of ['qh-out', 'qh-out-m']) document.getElementById(id)?.addEventListener('click', () => { localStorage.removeItem('qh-cust'); localStorage.removeItem('qh-me'); location.href = '/account/'; });
    const prof = document.getElementById('qh-profile'), menu = document.getElementById('qh-menu');
    if (prof) {
      const shut = () => { menu.classList.add('hidden'); prof.setAttribute('aria-expanded', 'false'); };
      prof.addEventListener('click', (e) => { e.stopPropagation(); const open = menu.classList.toggle('hidden') === false; prof.setAttribute('aria-expanded', open); });
      document.addEventListener('click', (e) => { if (!menu.contains(e.target)) shut(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') shut(); });
      // Signed in before the name was remembered (or the session ended): ask the server once
      if (!me.name) fetch('/api/account/me', { headers: { authorization: `Bearer ${localStorage.getItem('qh-cust')}` } }).then(async (r) => {
        if (r.status === 401) { localStorage.removeItem('qh-cust'); localStorage.removeItem('qh-me'); location.reload(); return; }
        const u = await r.json(); if (!r.ok || !u.name) return;
        localStorage.setItem('qh-me', JSON.stringify({ name: u.name, email: u.email }));
        const set = { name: u.name, email: u.email, first: u.name.split(' ')[0], av: u.name[0].toUpperCase() };
        document.querySelectorAll('[data-me]').forEach((n) => { n.textContent = set[n.dataset.me]; });
      }).catch(() => {});
    }
    // On the home page the links switch views without reloading
    if (here === '/') {
      document.getElementById('nav-home').addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', '/'); window.navigateTo?.('home'); window.scrollTo({ top: 0 }); });
    }
  }

  const footer = document.getElementById('qh-footer');
  if (footer) {
    footer.outerHTML = `<footer id="site-footer" class="qh-footer no-print">
      <div class="qh-wrap qh-foot-grid">
        <div><h4>QuoteHawk</h4><p>Say the problem, see the price. Instant home-service estimates for AC, plumbing, electrical and painting.</p><p>Estimates are confirmed after inspection.</p></div>
        <div><h4>Customers</h4><a href="/instant">Get an estimate</a><a href="/#maya">Ask Maya</a><a href="/account/">Track my request</a><a href="/account/">Invoices</a></div>
        <div><h4>Company</h4><a href="/#home">Overview</a><a href="/about">About us</a><a href="/pricing">Pricing for businesses</a><a href="/about#mission">Vision &amp; mission</a></div>
        <div>${hasRegion ? '<h4>Region</h4><div id="footer-countries"></div>' : '<h4>In an emergency</h4><p>If you smell gas or see fire, sparks or flooding, get to safety and call emergency services first.</p>'}</div>
      </div>
      <div class="qh-wrap qh-foot-base"><span>© 2026 QuoteHawk. Your details are visible only to you and our team.</span><span>Customer accounts · Secure quotes</span></div>
    </footer>`;
  }

  // The Ask Maya popup is available on every public page
  const maya = document.createElement('link');
  maya.rel = 'stylesheet'; maya.href = '/maya.css';
  document.head.appendChild(maya);
  const mayaJs = document.createElement('script');
  mayaJs.src = '/maya.js';
  document.body.appendChild(mayaJs);
})();
