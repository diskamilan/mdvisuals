'use strict';
const form = document.getElementById('odstoupeni');
const status = document.getElementById('stav');
const button = form.querySelector('button');
form.hidden = false;
form.addEventListener('submit',async event => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = 'Odesílám odstoupení…';
  try {
    const response = await fetch('/api/dog-withdrawal',{
      method:'POST',
      headers:{'content-type':'application/json'},
      body:JSON.stringify(Object.fromEntries(new FormData(form)))
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || 'Podání se nepodařilo potvrdit.');
    const received = new Date(data.received).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'});
    status.textContent = 'Odstoupení jsme přijali '+received+'. '+(data.emailSent?'Potvrzení jsme předali k doručení na váš e-mail.':'Potvrzení je připravené k odeslání na váš e-mail.');
    form.hidden = true;
  } catch (error) {
    status.textContent = error.message || 'Přijetí nelze potvrdit. Zkuste to znovu.';
  } finally {
    button.disabled = false;
    status.focus();
  }
});
