(() => {
  'use strict';
  const dialog = document.createElement('dialog');
  dialog.className = 'md-photo-viewer';
  dialog.setAttribute('aria-label', 'Zvětšená fotografie');
  dialog.innerHTML = `<button type="button" class="md-photo-close" aria-label="Zavřít zvětšenou fotografii">×</button>
    <button type="button" class="md-photo-nav md-photo-prev" aria-label="Předchozí fotografie" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 5-7 7 7 7"/></svg></button>
    <figure><img alt=""><figcaption></figcaption></figure>
    <button type="button" class="md-photo-nav md-photo-next" aria-label="Další fotografie" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7"/></svg></button>
    <span class="md-photo-count" role="status" aria-live="polite" aria-atomic="true" hidden></span>`;
  const image = dialog.querySelector('img');
  const caption = dialog.querySelector('figcaption');
  const previous = dialog.querySelector('.md-photo-prev');
  const next = dialog.querySelector('.md-photo-next');
  const counter = dialog.querySelector('.md-photo-count');
  let opener;
  let photos = [];
  let activeIndex = 0;
  function init() { document.body.append(dialog); }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init, { once: true });
  function source(photo) { return photo.currentSrc || photo.src; }
  function collectPhotos(photo) {
    const gallery = photo.closest('.gallery');
    const categoryGallery = photo.matches('.heroimg') ? document.querySelector('.gallery') : null;
    const adminGrid = photo.closest('.site-photo-grid');
    let candidates = gallery ? [...gallery.querySelectorAll('.tile img')] : categoryGallery ? [...categoryGallery.querySelectorAll('.tile img')] : adminGrid ? [...adminGrid.querySelectorAll('.md-photo-preview img')] : [photo];
    candidates = candidates.filter(item => item.getAttribute('src') && !item.closest('[hidden]'));
    if (!candidates.some(item => source(item) === source(photo))) candidates.unshift(photo);
    const seen = new Set();
    return candidates.filter(item => { const url = source(item); if (seen.has(url)) return false; seen.add(url); return true; });
  }
  function showPhoto(index) {
    if (!photos.length) return;
    activeIndex = (index + photos.length) % photos.length;
    const photo = photos[activeIndex];
    image.src = source(photo);
    image.alt = photo.alt || 'Zvětšená fotografie';
    caption.textContent = photo.alt || '';
    previous.hidden = next.hidden = counter.hidden = photos.length < 2;
    counter.textContent = `${activeIndex + 1} / ${photos.length}`;
    counter.setAttribute('aria-label', `Fotografie ${activeIndex + 1} z ${photos.length}`);
  }
  function open(photo, trigger) {
    if (!photo?.getAttribute('src')) return;
    opener = trigger;
    photos = collectPhotos(photo);
    showPhoto(photos.findIndex(item => source(item) === source(photo)));
    if (!dialog.open) dialog.showModal();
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
  previous.addEventListener('click', () => showPhoto(activeIndex - 1));
  next.addEventListener('click', () => showPhoto(activeIndex + 1));
  dialog.addEventListener('keydown', event => {
    if (photos.length < 2 || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showPhoto(activeIndex + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  dialog.querySelector('.md-photo-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog || event.target === dialog.querySelector('figure')) dialog.close(); });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('md-photo-viewer-open');
    image.removeAttribute('src');
    photos = []; activeIndex = 0;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  window.MDPhotoViewer = { enhance };
})();
