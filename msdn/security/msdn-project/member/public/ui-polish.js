/* MS Digital Network — UI polish controller v21 */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;
  const animations = {
    loading: '/animations/loading.json',
    empty: '/animations/empty.json',
    success: '/animations/success.json'
  };
  const canLottie = () => !reduced && window.lottie && typeof window.lottie.loadAnimation === 'function';
  const mount = (host, name='empty', loop=false) => {
    if (!host || host.querySelector('.msdn-lottie')) return;
    const box = document.createElement('span'); box.className = 'msdn-lottie'; box.setAttribute('aria-hidden','true'); host.prepend(box);
    if (canLottie()) window.lottie.loadAnimation({container: box, renderer:'svg', loop, autoplay:true, path:animations[name] || animations.empty});
    else box.textContent = name === 'success' ? '✓' : '•••';
  };
  const enhance = (scope=document) => {
    root.classList.add('msdn-polished');
    scope.querySelectorAll('.loading').forEach(x => mount(x,'loading',true));
    scope.querySelectorAll('.empty,.empty-state,.yt-empty,.live-noembed,.video-placeholder').forEach(x => mount(x,'empty',true));
    scope.querySelectorAll('.modal-backdrop').forEach(x => { x.setAttribute('role','presentation'); x.querySelector('.modal')?.setAttribute('role','dialog'); });
    scope.querySelectorAll('form').forEach(form => {
      if (form.dataset.polished) return; form.dataset.polished='1';
      form.addEventListener('submit', () => { const b=form.querySelector('button[type="submit"],button:not([type])'); if(b && !b.disabled){ b.dataset.originalText=b.textContent; b.classList.add('is-busy'); b.setAttribute('aria-busy','true'); } }, {capture:true});
    });
    scope.querySelectorAll('img').forEach(img => { if (!img.hasAttribute('loading') && !img.closest('.logo')) img.setAttribute('loading','lazy'); });
  };
  const observer = new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => n.nodeType===1 && enhance(n))));
  const start = () => { enhance(document); observer.observe(document.body,{childList:true,subtree:true}); };
  window.MSDNUI = {mount, enhance, success: host => mount(host,'success',false)};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})();
