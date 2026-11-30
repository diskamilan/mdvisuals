(() => {
  'use strict';
  const script = document.currentScript;
  const assetBase = new URL('.', script.src);
  const pageBase = new URL('../', assetBase);
  const endpoint = 'https://formsubmit.co/ajax/diskamilan@gmail.com';
  const privacyUrl = new URL('cookies.html#kontaktni-formular', pageBase).href;
  let opener = null;
  let sending = false;

  const dialog = document.createElement('dialog');
  dialog.id = 'mdContactDialog';
  dialog.className = 'md-contact-dialog';
  dialog.setAttribute('aria-labelledby', 'mdContactTitle');
  dialog.innerHTML = `
    <div class="md-contact-head">
      <div><p class="md-contact-eyebrow">MD Visuals</p><h2 id="mdContactTitle">Napište mi</h2></div>
      <button class="md-contact-close" type="button" aria-label="Zavřít kontaktní formulář">×</button>
    </div>
    <p class="md-contact-intro">Co pro vás můžu nafotit nebo připravit? Popište mi svou představu a ozvu se vám.</p>
    <form class="md-contact-form">
      <label for="mdContactName">Vaše jméno</label>
      <input id="mdContactName" name="name" type="text" autocomplete="name" minlength="2" maxlength="100" required>
      <label for="mdContactEmail">Váš e-mail</label>
      <input id="mdContactEmail" name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required>
      <label for="mdContactMessage">Váš dotaz nebo představa</label>
      <textarea id="mdContactMessage" name="message" rows="5" minlength="10" maxlength="5000" required></textarea>
      <div class="md-contact-trap" aria-hidden="true"><label for="mdContactWebsite">Toto pole nevyplňujte</label><input id="mdContactWebsite" name="website" type="text" tabindex="-1" autocomplete="off"></div>
      <p class="md-contact-privacy">Jméno, e-mail a zprávu použiji k vyřízení vašeho dotazu. <a href="${privacyUrl}">Jak nakládám s osobními údaji</a>.</p>
      <p class="md-contact-status" role="status" aria-live="polite" aria-atomic="true"></p>
      <button class="md-contact-submit" type="submit">Odeslat zprávu</button>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const status = dialog.querySelector('.md-contact-status');
  const submit = dialog.querySelector('[type="submit"]');
  const close = dialog.querySelector('.md-contact-close');

  function isContactLink(link) {
    if (link.hasAttribute('data-contact-open')) return true;
    const raw = link.getAttribute('href') || '';
    if (/^mailto:diskamilan@gmail\.com(?:\?|$)/i.test(raw)) return true;
    try {
      const url = new URL(raw, location.href);
      return url.hash === '#kontakt' && (url.origin === location.origin || (url.protocol === 'file:' && location.protocol === 'file:'));
    } catch { return false; }
  }
  for (const link of document.querySelectorAll('a[href]')) {
    if (isContactLink(link)) { link.setAttribute('aria-haspopup', 'dialog'); link.setAttribute('aria-controls', dialog.id); }
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href],[data-contact-open]');
    if (!link || !isContactLink(link)) return;
    event.preventDefault();
    opener = link;
    status.textContent = '';
    status.removeAttribute('data-error');
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add('md-contact-open');
    dialog.scrollTop = 0;
    dialog.querySelector('[name="name"]').focus({ preventScroll: true });
  });
  close.addEventListener('click', () => { if (!sending) dialog.close(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog || sending) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  dialog.addEventListener('cancel', event => { if (sending) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('md-contact-open');
    opener?.focus();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending || !form.reportValidity()) return;
    const fields = new FormData(form);
    const payload = { name: String(fields.get('name') || '').trim(), email: String(fields.get('email') || '').trim(), message: String(fields.get('message') || '').trim(), website: String(fields.get('website') || '') };
    if (payload.name.length < 2 || payload.message.length < 10) { status.dataset.error = 'true'; status.textContent = 'Vyplňte prosím své jméno a zprávu alespoň o 10 znacích.'; return; }
    sending = true;
    close.disabled = true;
    submit.disabled = true;
    submit.textContent = 'Odesílám…';
    form.setAttribute('aria-busy', 'true');
    status.removeAttribute('data-error');
    status.textContent = 'Odesílám vaši zprávu…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams({ name: payload.name, email: payload.email, message: payload.message, _honey: payload.website, _subject: 'Nový dotaz z webu MD Visuals', _template: 'table', _url: 'https://mdvisuals.cz/' }), signal: controller.signal });
      let result;
      try { result = await response.json(); } catch { throw new Error('Odeslání se nepodařilo potvrdit. Zkuste to prosím později.'); }
      if (!response.ok || ![true, 'true'].includes(result?.success)) throw new Error('Zprávu se nepodařilo odeslat. Zkuste to prosím později.');
      if (/activat|confirm.*(?:email|form)/i.test(String(result.message || ''))) throw new Error('Odesílání zpráv ještě není aktivované. Zkuste to prosím později.');
      form.reset();
      status.textContent = 'Děkuji, zpráva byla přijata. Odpovím vám na uvedený e-mail.';
      submit.textContent = 'Odeslat další zprávu';
    } catch (error) {
      status.dataset.error = 'true';
      status.textContent = error.name === 'AbortError' ? 'Odeslání trvá příliš dlouho a nepodařilo se ho potvrdit. Vyplněný text zůstal zachovaný.' : error.message;
      submit.textContent = 'Zkusit odeslat znovu';
    } finally {
      clearTimeout(timeout);
      sending = false;
      close.disabled = false;
      submit.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
})();
