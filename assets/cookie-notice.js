(() => {
  const script = document.currentScript;
  const detailsUrl = new URL('../cookies.html', script.src).href;
  const storageKey = 'mdvisuals-cookie-notice-v1';
  const notice = document.createElement('section');
  notice.className = 'md-cookie-notice';
  notice.setAttribute('aria-labelledby', 'md-cookie-notice-title');
  notice.innerHTML = '<h2 id="md-cookie-notice-title">Cookies a soukromí</h2>' +
    '<p>Pro fungování webu používáme úložiště prohlížeče, například k zapamatování této informace. <a>Více o cookies a soukromí</a>.</p>' +
    '<button type="button">Rozumím</button>';
  notice.querySelector('a').href = detailsUrl;
  document.body.appendChild(notice);

  let acknowledged = false;
  try { acknowledged = localStorage.getItem(storageKey) === 'acknowledged'; } catch (_) { /* Storage may be unavailable. */ }
  notice.hidden = acknowledged;
  const acknowledge = notice.querySelector('button');
  acknowledge.addEventListener('click', () => {
    try { localStorage.setItem(storageKey, 'acknowledged'); } catch (_) { /* Hide for this page even without storage. */ }
    notice.hidden = true;
  });
  document.querySelectorAll('[data-cookie-notice-open]').forEach((button) => {
    button.hidden = false;
    button.addEventListener('click', () => {
      notice.hidden = false;
      acknowledge.focus();
    });
  });
})();
