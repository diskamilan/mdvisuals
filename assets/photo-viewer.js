(() => {
  'use strict';
  const dialog = document.createElement('dialog');
  dialog.className = 'md-photo-viewer';
  dialog.setAttribute('aria-label', 'Zvětšená fotografie');
  dialog.innerHTML = '<button type="button" class="md-photo-close" aria-label="Zavřít zvětšenou fotografii">×</button><figure><img alt=""><figcaption></figcaption></figure>';
  const image = dialog.querySelector('img');
  const caption = dialog.querySelector('figcaption');
  let opener;
  function init() { document.body.append(dialog); }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init, { once: true });
  function open(photo, trigger) {
    if (!photo?.getAttribute('src')) return;
    opener = trigger;
    image.src = photo.currentSrc || photo.src;
    image.alt = photo.alt || 'Zvětšená fotografie';
    caption.textContent = photo.alt || '';
    dialog.showModal();
    document.documentElement.classList.add('md-photo-viewer-open');
  }
  function enhance(photo) {
    if (photo.closest('.md-photo-preview') || photo.closest('.md-photo-viewer')) return;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'md-photo-preview';
    button.setAttribute('aria-label', 'Zvětšit: ' + (photo.alt || 'fotografii'));
    button.setAttribute('aria-haspopup', 'dialog');
    photo.replaceWith(button); button.append(photo);
  }
  document.addEventListener('click', event => {
    const trigger = event.target.closest('.md-photo-preview');
    if (trigger) open(trigger.querySelector('img'), trigger);
  });
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog || event.target === dialog.querySelector('figure')) dialog.close(); });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('md-photo-viewer-open');
    image.removeAttribute('src');
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  window.MDPhotoViewer = { enhance };
})();
