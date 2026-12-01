(() => {
  'use strict';
  const script = document.currentScript;
  const detailsUrl = new URL('../cookies.html', script.src).href;
  const measurementId = 'G-Y1VLP6F1SJ';
  const storageKey = 'mdvisuals-consent-v2';
  const lifetime = 180 * 24 * 60 * 60 * 1000;
  const publicPaths = /^\/(?:index(?:\.html)?|cookies(?:\.html)?|dog-shows(?:\.html)?|kategorie\/(?:produkty|sport|zvirata|snowparky|grafika)(?:\.html)?)?\/?$/;
  const measurable = location.hostname === 'mdvisuals.cz' && publicPaths.test(location.pathname);
  let choice = null;
  let tagStarted = false;
  let returnFocus = null;

  function readChoice(value) {
    try {
      const saved = JSON.parse(value);
      if (saved?.version === 2 && typeof saved.analytics === 'boolean' && Number.isFinite(saved.updatedAt)
          && saved.updatedAt <= Date.now() && Date.now() - saved.updatedAt < lifetime) return saved;
    } catch (_) { /* Missing or invalid consent never permits measurement. */ }
    return null;
  }
  try {
    choice = readChoice(localStorage.getItem(storageKey));
    localStorage.removeItem('mdvisuals-cookie-notice-v1');
  } catch (_) { /* The visitor can still choose for the current page. */ }

  function clearAnalyticsCookies() {
    for (const cookie of document.cookie.split(';')) {
      const name = cookie.split('=')[0].trim();
      if (!/^_ga(?:_|$)|^_gid$|^_gat(?:_|$)/.test(name)) continue;
      for (const domain of ['', location.hostname, '.' + location.hostname]) {
        document.cookie = name + '=; Max-Age=0; Path=/; SameSite=Lax; Secure' + (domain ? '; Domain=' + domain : '');
      }
    }
  }
  function disableAnalytics() {
    window['ga-disable-' + measurementId] = true;
    document.getElementById('md-analytics-tag')?.remove();
    clearAnalyticsCookies();
  }
  function startAnalytics() {
    if (!measurable || !choice?.analytics || tagStarted) return;
    tagStarted = true;
    window['ga-disable-' + measurementId] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    const denied = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' };
    window.gtag('consent', 'default', denied);
    window.gtag('consent', 'update', { ...denied, analytics_storage: 'granted' });
    window.gtag('js', new Date());
    let referrer = '';
    try { if (document.referrer) referrer = new URL(document.referrer).origin + '/'; } catch (_) { /* No referrer. */ }
    // Measure public page views only. Query strings, fragments, form contents and job data are excluded.
    window.gtag('config', measurementId, {
      send_page_view: false,
      page_location: location.origin + location.pathname,
      page_referrer: referrer,
      page_title: document.title,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: lifetime / 1000,
      cookie_update: false,
      cookie_flags: 'SameSite=Lax;Secure'
    });
    window.gtag('event', 'page_view', { page_location: location.origin + location.pathname, page_referrer: referrer, page_title: document.title });
    const tag = document.createElement('script');
    tag.id = 'md-analytics-tag';
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
    document.head.appendChild(tag);
  }

  const notice = document.createElement('section');
  notice.className = 'md-cookie-notice';
  notice.setAttribute('role', 'region');
  notice.setAttribute('aria-labelledby', 'md-cookie-notice-title');
  notice.innerHTML = '<h2 id="md-cookie-notice-title">Cookies a soukromí</h2>' +
    '<p>Nezbytné úložiště zajišťuje fungování webu. S vaším souhlasem používáme také Google Analytics pro statistiky návštěvnosti. Volbu můžete kdykoli změnit v patičce. <a>Více o cookies a soukromí</a>.</p>' +
    '<div class="md-cookie-actions"><button type="button" data-consent="accept">Přijmout vše</button><button type="button" data-consent="reject">Odmítnout volitelné</button></div>' +
    '<button type="button" class="md-cookie-settings" aria-expanded="false" aria-controls="md-cookie-preferences">Nastavení</button>' +
    '<div id="md-cookie-preferences" hidden><label class="md-cookie-option"><input type="checkbox" checked disabled> Nezbytné — vždy zapnuté</label>' +
    '<label class="md-cookie-option"><input type="checkbox" id="md-cookie-analytics"> Statistiky návštěvnosti — Google Analytics</label>' +
    '<p>Statistiky jsou dobrovolné. Marketingové ani reklamní sledování nezapínáme.</p><button type="button" data-consent="save">Uložit výběr</button></div>';
  notice.querySelector('a').href = detailsUrl;
  document.body.appendChild(notice);
  const analyticsOption = notice.querySelector('#md-cookie-analytics');
  const preferences = notice.querySelector('#md-cookie-preferences');
  const settings = notice.querySelector('.md-cookie-settings');
  const announce = document.createElement('span');
  announce.className = 'md-cookie-status';
  announce.setAttribute('role', 'status');
  document.body.appendChild(announce);
  function showPreferences() {
    preferences.hidden = false;
    settings.setAttribute('aria-expanded', 'true');
    analyticsOption.checked = choice?.analytics === true;
  }
  function saveConsent(analytics) {
    const wasRunning = tagStarted;
    choice = { version: 2, analytics, updatedAt: Date.now() };
    try { localStorage.setItem(storageKey, JSON.stringify(choice)); } catch (_) { /* Consent applies only to this page if storage is blocked. */ }
    notice.hidden = true;
    if (analytics) startAnalytics();
    else disableAnalytics();
    announce.textContent = analytics ? 'Nastavení uloženo. Statistiky jsou povolené.' : 'Nastavení uloženo. Volitelné statistiky jsou vypnuté.';
    returnFocus?.focus();
    // A reload terminates all previously loaded Google handlers when consent is withdrawn.
    if (!analytics && wasRunning) location.reload();
  }
  settings.addEventListener('click', () => {
    if (preferences.hidden) { showPreferences(); analyticsOption.focus(); }
    else { preferences.hidden = true; settings.setAttribute('aria-expanded', 'false'); }
  });
  for (const button of notice.querySelectorAll('[data-consent]')) {
    button.addEventListener('click', () => saveConsent(button.dataset.consent === 'accept' || (button.dataset.consent === 'save' && analyticsOption.checked)));
  }
  for (const button of document.querySelectorAll('[data-cookie-notice-open]')) {
    button.hidden = false;
    button.textContent = 'Nastavení cookies';
    button.addEventListener('click', () => {
      returnFocus = button;
      showPreferences();
      notice.hidden = false;
      notice.querySelector('[data-consent="reject"]').focus();
    });
  }
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    choice = readChoice(event.newValue);
    if (!choice?.analytics && tagStarted) { disableAnalytics(); location.reload(); return; }
    notice.hidden = !!choice;
    analyticsOption.checked = choice?.analytics === true;
    if (choice?.analytics) startAnalytics(); else disableAnalytics();
  });
  notice.hidden = !!choice;
  analyticsOption.checked = choice?.analytics === true;
  if (choice?.analytics) startAnalytics(); else disableAnalytics();
})();
