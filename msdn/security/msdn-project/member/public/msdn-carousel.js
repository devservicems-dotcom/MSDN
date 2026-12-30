/* MSDN blue content carousel — no third-party dependency. */
(() => {
  'use strict';
  const selectors = [
    '.card-grid', '.ebook-library-grid', '.video-grid', '.social-grid',
    '.ad-list', '.promo-pack-grid', '.plan-grid', '.features', '.feature-grid',
    '.content-hub-grid', '.quick-grid', '.team-card-grid', '.product-grid',
    '.mission-grid', '.formation-grid', '.tutorial-grid', '.testimonial-grid',
    '.proof-grid', '.result-grid', '.campaign-grid'
  ];
  const reduced = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const live = new Set();
  const directCards = track => [...track.children].filter(el => el.nodeType === 1 && !el.matches('.empty,.empty-state,[hidden],[data-carousel-ui]'));
  function closestIndex(track, items) {
    const center = track.getBoundingClientRect().left + track.clientWidth / 2;
    let best = 0, distance = Infinity;
    items.forEach((item, index) => {
      const rect = item.getBoundingClientRect();
      const d = Math.abs(rect.left + rect.width / 2 - center);
      if (d < distance) { best = index; distance = d; }
    });
    return best;
  }
  function update(info) {
    const { shell, track } = info;
    const items = directCards(track);
    const status = shell.querySelector('.msdn-carousel-status');
    const prev = shell.querySelector('[data-msdn-prev]');
    const next = shell.querySelector('[data-msdn-next]');
    if (!items.length) { if (status) status.textContent = 'Aucun élément'; return; }
    const active = closestIndex(track, items);
    items.forEach((item, i) => {
      item.toggleAttribute('data-msdn-active', i === active);
      item.toggleAttribute('data-msdn-near', Math.abs(i - active) === 1);
      item.setAttribute('aria-current', i === active ? 'true' : 'false');
    });
    if (prev) prev.disabled = items.length < 2;
    if (next) next.disabled = items.length < 2;
    if (status) status.textContent = `${active + 1} / ${items.length}`;
    info.active = active;
  }
  function goTo(info, index) {
    const items = directCards(info.track);
    if (!items.length) return;
    const normalized = ((index % items.length) + items.length) % items.length;
    const item = items[normalized];
    const track = info.track;
    const rect = item.getBoundingClientRect();
    const trackRect = track.getBoundingClientRect();
    const left = track.scrollLeft + rect.left - trackRect.left - (track.clientWidth - rect.width) / 2;
    track.scrollTo({ left: Math.max(0, left), behavior: reduced() ? 'auto' : 'smooth' });
    info.active = normalized;
    window.setTimeout(() => update(info), reduced() ? 0 : 260);
  }
  function pause(info) {
    info.paused = true;
    if (info.timer) window.clearInterval(info.timer);
    info.timer = 0;
  }
  function resume(info) {
    if (reduced() || document.hidden || info.paused) return;
    if (info.timer) window.clearInterval(info.timer);
    if (directCards(info.track).length < 2) return;
    info.timer = window.setInterval(() => {
      if (!info.paused && !document.hidden) goTo(info, (info.active + 1) % directCards(info.track).length);
    }, 5200);
  }
  function enhance(track) {
    if (track.dataset.msdnCarouselReady === '1') return;
    const items = directCards(track);
    if (items.length < 2 || track.closest('.msdn-carousel-shell')) return;
    track.dataset.msdnCarouselReady = '1';
    const shell = document.createElement('section');
    shell.className = 'msdn-carousel-shell';
    shell.setAttribute('aria-label', 'Carrousel de contenus MSDN');
    const controls = document.createElement('div');
    controls.className = 'msdn-carousel-controls';
    controls.dataset.carouselUi = 'true';
    controls.innerHTML = '<span class="msdn-carousel-status" aria-live="polite"></span><button type="button" data-msdn-prev aria-label="Contenu précédent">‹</button><button type="button" data-msdn-next aria-label="Contenu suivant">›</button>';
    track.parentNode.insertBefore(shell, track);
    shell.append(controls, track);
    const info = { shell, track, active: 0, timer: 0, paused: false };
    live.add(info);
    const move = direction => { pause(info); goTo(info, info.active + direction); resume(info); };
    controls.querySelector('[data-msdn-prev]').addEventListener('click', () => move(-1));
    controls.querySelector('[data-msdn-next]').addEventListener('click', () => move(1));
    ['pointerdown', 'touchstart', 'focusin', 'mouseenter'].forEach(type => shell.addEventListener(type, () => pause(info), { passive: true }));
    ['pointerup', 'touchend', 'focusout', 'mouseleave'].forEach(type => shell.addEventListener(type, () => { info.paused = false; resume(info); }, { passive: true }));
    track.addEventListener('scroll', () => update(info), { passive: true });
    window.addEventListener('resize', () => update(info), { passive: true });
    document.addEventListener('visibilitychange', () => document.hidden ? pause(info) : resume(info));
    update(info);
    requestAnimationFrame(() => goTo(info, 0));
    if (!reduced()) resume(info);
  }
  function scan(root = document) {
    for (const selector of selectors) {
      if (root.matches?.(selector)) enhance(root);
      root.querySelectorAll?.(selector).forEach(enhance);
    }
    for (const info of live) update(info);
  }
  let scheduled = false;
  const observer = new MutationObserver(records => {
    if (scheduled || !records.some(r => [...r.addedNodes].some(n => n.nodeType === 1))) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; scan(); });
  });
  // Désactivé : les contenus s'affichent en colonnes, sans défilement horizontal.
  const ENABLED = false;
  function start() { if (!ENABLED) return; scan(); observer.observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.addEventListener('pagehide', () => { for (const info of live) pause(info); });
})();
