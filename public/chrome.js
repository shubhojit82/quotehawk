// One header, breadcrumb and footer for every public page.
// Set on <body>: data-crumb="Page name" (shown after Home) and data-region (adds the country switcher on the home page).
(() => {
  const body = document.body, here = location.pathname.replace(/index\.html$/, '');
  const hasRegion = 'region' in body.dataset;
  const crumb = body.dataset.crumb;
  const NAV = [['nav-home', '/', 'Home'], ['nav-create', '/instant', 'Get an estimate'], ['nav-maya', '/#maya', 'Ask Maya'], ['nav-account', '/account/', 'Track my request']];
  const isActive = (href) => (href === '/' ? here === '/' : !href.includes('#') && here.startsWith(href));
  const signedIn = Boolean(localStorage.getItem('qh-cust'));
  const link = ([id, href, label]) => `<a id="${id}" class="${isActive(href) ? 'active' : ''}" href="${href}">${label}</a>`;
  const region = hasRegion ? '<button type="button" class="qh-btn qh-region" id="qh-region" title="Country and language"><span id="hdr-flag">🇺🇸</span> <span id="hdr-country">US · USD</span></button>' : '';

  const header = document.getElementById('qh-header');
  if (header) {
    header.outerHTML = `<header id="site-header" class="qh-header no-print">
      <div class="qh-wrap qh-bar">
        <a class="qh-brand" href="/"><span class="qh-mark"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#04101c" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></span><span><b>QuoteHawk</b><small id="hdr-tagline">Say the problem. See the price.</small></span></a>
        <nav class="qh-nav" aria-label="Main">${NAV.map(link).join('')}</nav>
        <div class="qh-actions">${region}<button type="button" class="qh-btn" id="qh-call" title="Talk to customer service">📞 Call us</button><a class="qh-cta" href="/account/">${signedIn ? 'My account' : 'Sign in'}</a><button type="button" class="qh-btn qh-burger" id="qh-burger" aria-label="Menu" aria-expanded="false">☰</button></div>
      </div>
      <div id="mobile-drawer" class="qh-drawer hidden">${NAV.map(link).join('')}<button type="button" id="qh-call-m"><span>📞 Call customer service</span></button><a href="/account/">${signedIn ? 'My account' : 'Sign in or register'}</a>${hasRegion ? '<button type="button" id="qh-region-m"><span>Country &amp; language</span><span id="mob-country-label">🇺🇸 US</span></button>' : ''}</div>
      <nav class="qh-crumbs" aria-label="Breadcrumb"><div class="qh-wrap"><ol><li>${crumb ? '<a href="/">Home</a>' : '<span aria-current="page">Home</span>'}</li>${crumb ? `<li aria-current="page">${crumb.replace(/[<>&]/g, '')}</li>` : ''}</ol></div></nav>
    </header>`;
    const drawer = document.getElementById('mobile-drawer'), burger = document.getElementById('qh-burger');
    burger.addEventListener('click', () => { const open = drawer.classList.toggle('hidden') === false; burger.setAttribute('aria-expanded', open); });
    for (const id of ['qh-call', 'qh-call-m']) document.getElementById(id).addEventListener('click', () => { drawer.classList.add('hidden'); if (window.QHMaya) window.QHMaya.call(); else location.href = '/#maya'; });
    for (const id of ['qh-region', 'qh-region-m']) document.getElementById(id)?.addEventListener('click', () => { drawer.classList.add('hidden'); window.openCountryModal?.(); });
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
        <div><h4>Company</h4><a href="/#home">Overview</a><a href="/about">About us</a><a href="/about#mission">Vision &amp; mission</a></div>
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
