/* MS Digital Network — sélecteur de langue. La traduction est fournie par Google Translate. */
(function(){
  if (window.__msdnTr) return;
  window.__msdnTr = 1;
  var LANGS = [['fr','Français','FR'],['en','English','EN'],['ha','Hausa','HA'],['ar','العربية','AR'],['pt','Português','PT'],['es','Español','ES'],['sw','Kiswahili','SW'],['yo','Yorùbá','YO'],['ig','Igbo','IG'],['de','Deutsch','DE'],['it','Italiano','IT'],['zh-CN','中文（简体）','ZH'],['tr','Türkçe','TR'],['ru','Русский','RU']];
  var loaded = false, btn, menu, box;
  function getCookie(name) {
    var match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : '';
  }
  function setCookie(value, expire) {
    var host = location.hostname;
    var cookie = 'googtrans=' + value + ';path=/;SameSite=Lax' + (expire ? ';expires=Thu, 01 Jan 1970 00:00:00 GMT' : '');
    document.cookie = cookie;
    if (host.indexOf('.') > 0) document.cookie = cookie + ';domain=.' + host;
  }
  function validLanguage(language) {
    return LANGS.some(function(item){ return item[0] === language; }) ? language : 'fr';
  }
  function current() {
    var match = getCookie('googtrans').match(/^\/fr\/([a-z-]+)$/i);
    if (match) return validLanguage(match[1]);
    try { return validLanguage(localStorage.getItem('msdn_lang') || 'fr'); } catch (_) { return 'fr'; }
  }
  function toast(message) {
    var el = document.createElement('div');
    el.className = 'msdn-tr-toast notranslate';
    el.setAttribute('translate','no');
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(function(){ el.remove(); }, 3500);
  }
  function label(language) {
    for (var i=0;i<LANGS.length;i++) if (LANGS[i][0] === language) return LANGS[i][2];
    return 'FR';
  }
  function refresh() {
    if (btn) btn.querySelector('b').textContent = label(current());
    if (menu) Array.prototype.forEach.call(menu.querySelectorAll('button'), function(item){
      item.classList.toggle('on', item.dataset.l === current());
      item.setAttribute('aria-current', item.dataset.l === current() ? 'true' : 'false');
    });
  }
  function applyCurrentLanguage(tries) {
    var combo = document.querySelector('select.goog-te-combo');
    var language = current();
    if (combo) {
      if (combo.value !== language) combo.value = language;
      combo.dispatchEvent(new Event('change', { bubbles: true }));
      refresh();
      return;
    }
    if (tries < 20) {
      setTimeout(function(){ applyCurrentLanguage(tries + 1); }, 250);
    } else if (language !== 'fr') {
      toast('Le module de traduction ne répond pas. Vérifie ta connexion puis réessaie.');
    }
  }
  function loadGoogle() {
    if (loaded) return;
    loaded = true;
    window.googleTranslateElementInit = function() {
      try {
        new google.translate.TranslateElement({ pageLanguage:'fr', includedLanguages:'en,ha,ar,pt,es,sw,yo,ig,de,it,zh-CN,tr,ru', autoDisplay:false }, 'msdn_gt');
        applyCurrentLanguage(0);
      } catch (_) {
        loaded = false;
        toast('Traduction indisponible pour le moment.');
      }
    };
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    script.onerror = function(){ loaded = false; toast('Traduction indisponible : vérifie ta connexion.'); };
    document.head.appendChild(script);
  }
  function choose(language) {
    language = validLanguage(language);
    try { localStorage.setItem('msdn_lang', language); } catch (_) {}
    if (language === 'fr') {
      setCookie('', true);
    } else {
      setCookie('/fr/' + language, false);
    }
    if (box) box.classList.remove('open');
    refresh();
    // Recharge la page pour que les écrans rendus dynamiquement soient aussi traduits.
    location.reload();
  }
  function build() {
    if (document.getElementById('msdnLang')) return;
    var style = document.createElement('style');
    style.textContent =
      '#msdnLang{display:block!important;position:fixed;z-index:120;left:12px;right:auto;bottom:18px;font:600 13px system-ui,sans-serif}'+
      '#msdnLang.settings-open{display:block!important}'+
      '@media(max-width:650px){#msdnLang{bottom:calc(86px + env(safe-area-inset-bottom,0px))}}'+
      '#msdnLang>button.main{display:flex;align-items:center;gap:6px;border:1px solid #B9D4F8;background:#FFFFFF;color:#0B1F44;border-radius:999px;padding:9px 13px;box-shadow:0 6px 20px #0B1F4426;cursor:pointer}'+
      '#msdnLang .menu{display:none;position:absolute;left:0;right:auto;bottom:calc(100% + 8px);min-width:150px;max-height:min(70vh,520px);overflow:auto;background:#FFFFFF;border:1px solid #B9D4F8;border-radius:14px;box-shadow:0 10px 30px #0B1F442e;padding:6px}'+
      '#msdnLang.open .menu{display:block}'+
      '#msdnLang .menu button{display:block;width:100%;text-align:left;border:0;background:none;padding:10px 12px;border-radius:9px;font:inherit;color:#0B1F44;cursor:pointer}'+
      '#msdnLang .menu button.on,#msdnLang .menu button:hover{background:#F1F5FC}'+
      '#msdn_gt{position:absolute;left:-9999px;top:0;height:0;overflow:hidden}'+
      '.skiptranslate iframe,.goog-te-banner-frame{display:none!important}body{top:0!important}'+
      '#goog-gt-tt,.goog-tooltip,.goog-te-balloon-frame{display:none!important}'+
      '.goog-text-highlight{background:none!important;box-shadow:none!important}'+
      '#msdnLang{display:none!important}'+
      '.msdn-tr-toast{position:fixed;z-index:2147483001;left:50%;bottom:150px;transform:translateX(-50%);background:#0B1F44;color:#FFFFFF;padding:11px 16px;border-radius:12px;font:13px system-ui,sans-serif;max-width:calc(100% - 30px)}';
    document.head.appendChild(style);
    box = document.createElement('div');
    box.id = 'msdnLang';
    box.className = 'notranslate';
    box.setAttribute('translate','no');
    box.innerHTML = '<div class="menu" role="menu">' + LANGS.map(function(item){ return '<button type="button" data-l="'+item[0]+'" role="menuitem">'+item[1]+'</button>'; }).join('') + '</div><button type="button" class="main" aria-label="Langue / Language" aria-expanded="false">🌐 <b>FR</b></button>';
    document.body.appendChild(box);
    var translate = document.createElement('div');
    translate.id = 'msdn_gt';
    document.body.appendChild(translate);
    btn = box.querySelector('.main');
    menu = box.querySelector('.menu');
    btn.addEventListener('click', function(event){
      event.stopPropagation();
      var opened = box.classList.toggle('open');
      btn.setAttribute('aria-expanded', opened ? 'true' : 'false');
    });
    menu.addEventListener('click', function(event){
      var item = event.target.closest('button[data-l]');
      if (!item) return;
      event.stopPropagation();
      choose(item.dataset.l);
    });
    document.addEventListener('click', function(event){
      if (!box.contains(event.target)) {
        box.classList.remove('open');
        btn.setAttribute('aria-expanded','false');
      }
    });
    var language = current();
    try { localStorage.setItem('msdn_lang', language); } catch (_) {}
    refresh();
    if (language !== 'fr') loadGoogle();
  }
  window.msdnSetLanguage = choose;
  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build, { once:true });
})();
