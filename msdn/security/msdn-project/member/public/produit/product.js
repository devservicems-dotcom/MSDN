(function () {
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var id = (params.get('id') || '').trim();
  var state = $('state');
  var product = null;
  var pollTimer = null, pollStart = 0, chariowPollTimer = null, chariowPollStart = 0, returnReference = params.get('reference') || '';

  function fail(msg) { state.textContent = msg; state.classList.remove('hidden'); }
  function say(msg, isErr) { var m = $('pMsg'); m.textContent = msg; m.classList.remove('hidden'); m.classList.toggle('err', !!isErr); }
  function clearMessage() { $('pMsg').classList.add('hidden'); $('pMsg').textContent = ''; $('pMsg').classList.remove('err'); }
  function keyFor() { return 'msdn_guest_ref_' + id; }
  function saveRef(ref) { try { localStorage.setItem(keyFor(), ref); localStorage.setItem(keyFor() + '_t', String(Date.now())); } catch (e) {} }
  function loadRef() { try { return localStorage.getItem(keyFor()) || ''; } catch (e) { return ''; } }
  function clearRef() { try { localStorage.removeItem(keyFor()); localStorage.removeItem(keyFor() + '_t'); } catch (e) {} }
  function saveChariowRef(ref) { try { localStorage.setItem('msdn_chariow_ref_' + id, String(ref)); localStorage.setItem('msdn_chariow_ref_' + id + '_t', String(Date.now())); } catch (e) {} }
  function loadChariowRef() { try { var t = Number(localStorage.getItem('msdn_chariow_ref_' + id + '_t') || 0); if (!t || Date.now() - t > 7 * 24 * 60 * 60 * 1000) return ''; return localStorage.getItem('msdn_chariow_ref_' + id) || ''; } catch (e) { return ''; } }
  function clearChariowRef() { try { localStorage.removeItem('msdn_chariow_ref_' + id); localStorage.removeItem('msdn_chariow_ref_' + id + '_t'); } catch (e) {} }
  function post(path, body) {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); });
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }
  function stopChariowPolling() { if (chariowPollTimer) { clearInterval(chariowPollTimer); chariowPollTimer = null; } }
  function showChariowPaid(message) {
    clearChariowRef(); stopChariowPolling();
    $('pChariowForm').classList.add('hidden'); $('pChariowLink').classList.add('hidden');
    var box = $('pChariowFiles'); box.textContent = message || 'Achat confirmé par Chariow. Consulte l’e-mail utilisé lors de l’achat ou ta bibliothèque Chariow pour accéder au contenu.'; box.classList.remove('hidden');
    say(message || 'Paiement confirmé par Chariow. La livraison est gérée directement par Chariow.', false);
  }
  function verifyChariow(ref, silent) {
    return post('/fn/chariow-status', { reference: ref }).then(function (r) {
      var j = r.j || {};
      if (j.status === 'paid') { showChariowPaid(j.message); return 'paid'; }
      if (j.status === 'expired') { clearChariowRef(); stopChariowPolling(); $('pChariowForm').classList.remove('hidden'); $('pChariowLink').classList.add('hidden'); say(j.message || 'Paiement Chariow expiré après 30 minutes. Tu peux recommencer.', true); return 'expired'; }
      if (!silent || j.message) say(j.message || 'En attente de confirmation par Chariow. Ne relance pas un deuxième paiement.', j.manualReviewRequired === true || r.status >= 500);
      return 'pending';
    }).catch(function () { say('La vérification Chariow est momentanément indisponible. Ta référence reste enregistrée ; ne repaie pas.', true); return 'error'; });
  }
  function startChariowPolling(ref) {
    stopChariowPolling(); chariowPollStart = Date.now();
    chariowPollTimer = setInterval(function () {
      if (Date.now() - chariowPollStart > 10 * 60 * 1000) { stopChariowPolling(); say('Le suivi Chariow automatique est suspendu. Ta référence est conservée : reviens sur cette fiche pour vérifier à nouveau sans repayer.', false); return; }
      verifyChariow(ref, true).then(function (status) { if (status === 'paid' || status === 'expired') stopChariowPolling(); });
    }, 12000);
  }
  function showPaid(res) {
    clearRef(); stopPolling();
    $('pForm').classList.add('hidden');
    $('pCardPortal').hidden = true;
    $('pDone').classList.remove('hidden');
    if (res.downloadUrl && /^\/fn\/guest-download\?reference=/.test(res.downloadUrl)) {
      var file = $('pFile'); file.href = res.downloadUrl; file.classList.remove('hidden');
    } else if (res.fileUrl && /^https:\/\//i.test(res.fileUrl)) {
      var file2 = $('pFile'); file2.href = res.fileUrl; file2.classList.remove('hidden');
    } else { $('pNoFile').classList.remove('hidden'); }
    say(res.message || 'Paiement confirmé.', false);
  }
  function verify(ref, silent) {
    return post('/fn/guest-status', { reference: ref }).then(function (r) {
      var j = r.j || {};
      if (j.status === 'paid') { showPaid(j); return 'paid'; }
      if (j.status === 'failed' || j.status === 'expired') { clearRef(); stopPolling(); $('pForm').classList.remove('hidden'); $('pCardPortal').hidden = true; $('pPay').disabled = false; say(j.message || (j.status === 'expired' ? 'Paiement expiré après 30 minutes. Tu peux recommencer.' : 'Paiement refusé ou annulé.'), true); return j.status; }
      if (!silent || j.message) say(j.message || 'Paiement en attente de confirmation.', j.manualReviewRequired === true);
      return 'pending';
    }).catch(function () { say('Vérification indisponible. La commande reste enregistrée ; ne repaie pas. Réessaie dans un instant.', true); return 'error'; });
  }
  function startPolling(ref) {
    stopPolling(); pollStart = Date.now();
    pollTimer = setInterval(function () {
      if (Date.now() - pollStart > 10 * 60 * 1000) { stopPolling(); say('Le suivi automatique est suspendu après plusieurs minutes. Ta commande reste enregistrée : vérifie à nouveau sans repayer.', false); return; }
      verify(ref, true).then(function (s) { if (s === 'paid' || s === 'failed' || s === 'expired') stopPolling(); });
    }, 8000);
  }
  function setMethod() {
    var method = $('fMethod').value, card = method === 'bank_card';
    $('fCardFields').hidden = !card;
    $('fCardNumber').required = card; $('fCardExpiry').required = card; $('fCardCvv').required = card;
    $('fMethodHelp').textContent = card
      ? 'Prestataire : KomiPay. La validation bancaire 3-D Secure peut être demandée par ta banque.'
      : 'Tu choisis ton opérateur Mobile Money sur la page de paiement sécurisée.';
    $('pPay').textContent = card ? '🔒 Continuer avec KomiPay' : '🔒 Payer par Mobile Money';
    if (!card) { $('fCardNumber').value = ''; $('fCardExpiry').value = ''; $('fCardCvv').value = ''; }
  }
  function safeChariowUrl(value) {
    try {
      var u = new URL(String(value || ''));
      var trusted = u.hostname === 'chariow.com' || u.hostname.endsWith('.chariow.com');
      var storeHost = '';
      try { storeHost = new URL(product && (product.chariowStoreUrl || product.chariowUrl)).hostname; } catch (e) {}
      return u.protocol === 'https:' && !u.username && !u.password && (trusted || (storeHost && u.hostname === storeHost)) ? u.href : '';
    } catch (e) { return ''; }
  }
  function safeChariowCheckoutUrl(value) {
    var raw = String(value || '');
    if (!raw || raw !== raw.trim()) return '';
    try { var u = new URL(raw); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password ? raw : ''; }
    catch (e) { return ''; }
  }

  if (!/^[A-Za-z0-9_-]{6,160}$/.test(id)) { fail('Lien produit invalide.'); return; }
  fetch('/fn/public-product?id=' + encodeURIComponent(id), { headers: { accept: 'application/json' } })
    .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
    .then(function (res) {
      if (!res.ok) { fail(res.j && res.j.message ? res.j.message : 'Produit introuvable.'); return; }
      var p = res.j; product = p;
      document.title = p.title + ' · MS Digital Network';
      if (p.image) { var img = $('pImg'); img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.alt = p.title; img.onload = function () { img.classList.remove('hidden'); }; img.onerror = function () { if (!img.dataset.retry) { img.dataset.retry = '1'; img.removeAttribute('referrerpolicy'); img.src = p.image; return; } img.classList.add('hidden'); }; img.src = p.image; if (img.complete && img.naturalWidth) img.classList.remove('hidden'); }
      if (p.category) { $('pCat').textContent = p.category; $('pCat').classList.remove('hidden'); }
      $('pTitle').textContent = p.title;
      $('pPrice').textContent = p.priceLabel || (p.isFree === true ? 'Gratuit' : (Number.isFinite(Number(p.price)) && p.price !== null ? Number(p.price).toLocaleString('fr-FR') + ' FCFA' : 'Prix à confirmer sur Chariow'));
      var provider = String(p.paymentProvider || (p.price <= 0 ? 'free' : (p.chariowUrl ? 'chariow' : 'komipay'))).toLowerCase();
      var isChariow = provider === 'chariow';
      if ($('pProvider')) {
        $('pProvider').textContent = p.isMarketplace === true ? 'Commande et paiement sur MS CHOP' : isChariow ? 'Paiement direct par Chariow' : provider === 'moneyfusion' ? 'Paiement direct MSDN · Mobile Money' : provider === 'komipay' ? 'Paiement direct MSDN · KomiPay' : 'Ressource gratuite';
        $('pProvider').classList.remove('hidden');
      }
      $('pDesc').textContent = p.description || 'Aucune description.';
      $('pSeller').textContent = (p.author ? 'Auteur : ' + p.author + ' · ' : '') + 'Vendu par ' + p.sellerName;
      if (p.sellerVerified === true) $('pVerified').classList.remove('hidden');
      $('pSignup').classList.remove('hidden');

      if (p.isMarketplace === true) {
        $('pForm').classList.add('hidden'); $('pChariow').classList.add('hidden'); $('pFree').classList.add('hidden');
        $('pDone').classList.add('hidden'); $('pCardPortal').hidden = true;
        var shopUrl = 'https://msdigitalnetwork.site/shop/?produit=' + encodeURIComponent(id);
        $('pShopBuy').href = shopUrl;
        $('pShopPurchase').classList.remove('hidden');
        if ($('pMsg')) { $('pMsg').textContent = 'Le panier, la commande et le paiement de ce produit sont centralisés dans MS CHOP.'; $('pMsg').classList.remove('hidden'); }
        $('pDesc').textContent = (p.description || 'Aucune description.') + '\n\nAchetez directement sur MS CHOP : les catégories, le stock, les options de livraison et le paiement sont gérés dans la boutique officielle.';
      } else if (isChariow) {
        $('pForm').classList.add('hidden'); $('pChariow').classList.remove('hidden');
        if (p.apiId && p.sellerUid) {
          $('pChariowForm').classList.remove('hidden'); $('pChariowLink').classList.add('hidden');
        } else if (p.chariowUrl && safeChariowUrl(p.chariowUrl)) {
          $('pChariowForm').classList.add('hidden'); $('pChariowLink').href = safeChariowUrl(p.chariowUrl); $('pChariowLink').classList.remove('hidden');
          $('pChariowMsg').textContent = 'La fiche ne dispose pas encore de checkout API synchronisé. La boutique Chariow officielle du vendeur va s’ouvrir ; termine l’achat sur Chariow.';
          $('pChariowMsg').classList.remove('hidden');
        } else {
          $('pChariowForm').classList.add('hidden'); $('pChariowLink').classList.add('hidden');
          $('pDesc').textContent = (p.description || '') + '\n\nLa boutique Chariow n’a pas encore été synchronisée. Le vendeur doit actualiser son catalogue depuis les paramètres MSDN.';
        }
        $('pDesc').textContent = (p.description || 'Aucune description.') + '\n\nLe règlement est traité directement par Chariow. MSDN ne collecte pas ce paiement et ne confirme la transaction qu’après vérification auprès de Chariow.';
      } else if (p.isFree === true || (p.price !== null && p.price !== undefined && Number(p.price) === 0)) {
        $('pForm').classList.add('hidden'); $('pChariow').classList.add('hidden');
        if (p.fileUrl && /^https:\/\//i.test(p.fileUrl)) { $('pFreeFile').href = p.fileUrl; $('pFree').classList.remove('hidden'); }
        else if (String(p.accessLevel || 'public').toLowerCase() === 'vip') { $('pDesc').textContent = (p.description || '') + '\n\nCette ressource gratuite est réservée aux membres VIP connectés.'; }
        else { $('pDesc').textContent = (p.description || '') + '\n\nLe téléchargement n’est pas encore disponible. Contacte le vendeur.'; }
      } else if ((provider === 'komipay' || provider === 'moneyfusion') && p.buyable !== false && Number.isSafeInteger(Number(p.price)) && Number(p.price) > 0 && p.sellerUid) {
        $('pChariow').classList.add('hidden'); $('pForm').classList.remove('hidden'); if (provider === 'moneyfusion') $('fMethod').value = 'moneyfusion'; setMethod();
        $('pDesc').textContent = (p.description || 'Aucune description.') + '\n\nPaiement direct dans cette fiche par Mobile Money. La commande n’est confirmée qu’après vérification côté serveur.';
      } else {
        $('pForm').classList.add('hidden'); $('pChariow').classList.add('hidden');
        $('pDesc').textContent = (p.description || 'Aucune description.') + '\n\nLe paiement direct n’est pas encore configuré pour ce produit. Contacte le vendeur avant tout règlement.';
      }

      if (p.sellerWhatsapp) {
        var targetUrl = p.isMarketplace === true ? 'https://msdigitalnetwork.site/shop/?produit=' + encodeURIComponent(id) : location.origin + '/produit/?id=' + encodeURIComponent(id);
        var msg = 'Bonjour, je suis intéressé par « ' + p.title + ' » sur MS Digital Network (' + targetUrl + ').';
        var wa = $('pWa'); wa.href = 'https://wa.me/' + p.sellerWhatsapp + '?text=' + encodeURIComponent(msg); wa.classList.remove('hidden');
      }
      $('product').classList.remove('hidden'); state.classList.add('hidden');

      var chariowReturn = (String(params.get('provider') || '').toLowerCase() === 'chariow' ? returnReference : '') || (isChariow ? loadChariowRef() : '');
      if (isChariow && chariowReturn && /^MSDN-CHW-[A-Za-z0-9_-]{12,100}$/.test(chariowReturn)) {
        saveChariowRef(chariowReturn); $('pChariowForm').classList.add('hidden'); $('pChariowLink').classList.add('hidden');
        say('Retour détecté. Vérification du paiement auprès de Chariow… Ne repaie pas.', false);
        verifyChariow(chariowReturn, false).then(function (status) { if (status === 'pending') startChariowPolling(chariowReturn); });
      } else {
        var saved = String(params.get('provider') || '').toLowerCase() === 'chariow' ? '' : (returnReference || loadRef());
        if (saved) {
          saveRef(saved); $('pForm').classList.add('hidden');
          say('Commande trouvée. Vérification auprès du prestataire correspondant… Ne relance pas le paiement.', false);
          verify(saved, true).then(function (s) { if (s === 'pending') startPolling(saved); });
        }
      }
    })
    .catch(function () { fail('Produit indisponible pour le moment. Réessaie dans un instant.'); });

  $('fMethod').addEventListener('change', setMethod);

  $('pChariowForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!product || product.paymentProvider !== 'chariow' || !product.apiId || !product.sellerUid) { $('pChariowMsg').textContent = 'Les informations de la boutique Chariow sont incomplètes.'; $('pChariowMsg').classList.remove('hidden'); $('pChariowMsg').classList.add('err'); return; }
    var button = $('pChariowPay'), message = $('pChariowMsg'), first = $('cFirst').value.trim(), last = $('cLast').value.trim(), email = $('cEmail').value.trim(), phone = $('cPhone').value.trim(), country = $('cCountry').value;
    if (!first || !last || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.replace(/\D/g, '').length < 6) { message.textContent = 'Renseigne un prénom, un nom, un e-mail valide et un téléphone.'; message.classList.remove('hidden'); message.classList.add('err'); return; }
    button.disabled = true; message.textContent = 'Connexion sécurisée à Chariow…'; message.classList.remove('hidden', 'err');
    post('/fn/chariow-checkout', { productId: product.apiId, sellerUid: product.sellerUid, firstName: first, lastName: last, email: email, phone: phone, countryCode: country, returnTo: 'public' }).then(function (r) {
      var j = r.j || {};
      if (r.status < 200 || r.status >= 300 || j.ok !== true) throw new Error(j.message || 'Checkout Chariow indisponible.');
      if (j.step === 'payment' || j.step === 'storefront') {
        if (j.reference) saveChariowRef(j.reference);
        var target = j.step === 'payment' ? safeChariowCheckoutUrl(j.checkoutUrl) : safeChariowUrl(j.url);
        if (!target) throw new Error('Chariow n’a pas fourni de lien de paiement ou de boutique HTTPS reconnu. Aucun paiement n’a été lancé. Contacte le vendeur.');
        message.textContent = j.step === 'storefront' ? 'Ce type de produit se règle sur la boutique Chariow du vendeur. Redirection sécurisée…' : 'Page de paiement Chariow reçue. Redirection sécurisée…';
        window.location.assign(target); return;
      }
      if (j.step === 'pending' && j.reference) {
        saveChariowRef(j.reference); $('pChariowForm').classList.add('hidden'); $('pChariowLink').classList.add('hidden');
        message.textContent = j.message || 'Commande enregistrée pour vérification Chariow. Ne repaie pas.';
        verifyChariow(j.reference, false).then(function (status) { if (status === 'pending') startChariowPolling(j.reference); });
        return;
      }
      if (j.step === 'completed' || j.step === 'already_purchased') {
        clearChariowRef(); stopChariowPolling();
        var files = (j.files || []).filter(function (f) { return safeChariowUrl(f.url); }), box = $('pChariowFiles');
        box.innerHTML = (files.length ? files.map(function (f) { return '<a class="btn buy" target="_blank" rel="noopener noreferrer" href="' + String(f.url).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">Télécharger · ' + String(f.name || 'Fichier').replace(/[<>]/g, '') + '</a>'; }).join('') : '<p class="seller">' + String(j.message || 'Achat déjà enregistré. Ouvre ta bibliothèque Chariow pour récupérer le fichier.').replace(/[<>]/g, '') + '</p>');
        box.classList.remove('hidden'); message.textContent = j.message || 'Réponse reçue de Chariow.'; return;
      }
      throw new Error('Étape Chariow inconnue.');
    }).catch(function (error) { message.textContent = error.message || 'Paiement Chariow indisponible.'; message.classList.add('err'); button.disabled = false; });
  });

  $('pForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!product) return;
    var btn = $('pPay'), method = $('fMethod').value, moneyFusionTab = null;
    var firstName = $('fFirst').value.trim(), lastName = $('fLast').value.trim(), email = $('fEmail').value.trim(), phone = $('fPhone').value.trim();
    if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.replace(/\D/g, '').length < 8) return say('Renseigne ton prénom, ton nom, un e-mail valide et un numéro avec indicatif.', true);
    var card = null;
    if (method === 'bank_card') {
      card = { number: $('fCardNumber').value.replace(/\s|-/g, ''), expiry: $('fCardExpiry').value.trim(), cvv: $('fCardCvv').value.trim() };
      if (!/^\d{13,19}$/.test(card.number) || !/^(0[1-9]|1[0-2])\/(\d{2}|\d{4})$/.test(card.expiry) || !/^\d{3,4}$/.test(card.cvv)) return say('Vérifie le numéro de carte, la date d’expiration et le CVV.', true);
    }
    clearMessage(); btn.disabled = true; btn.textContent = method === 'bank_card' ? 'Connexion sécurisée à KomiPay…' : 'Ouverture de la page de paiement…';
    if (method === 'moneyfusion') { try { moneyFusionTab = window.open('about:blank', '_blank'); if (moneyFusionTab) moneyFusionTab.document.title = 'Paiement sécurisé MS Digital Network'; } catch (e) {} }
    post('/fn/guest-checkout', {
      productId: id, firstName: firstName, lastName: lastName, email: email, payerName: firstName + ' ' + lastName, payerPhone: phone,
      paymentMethod: method, card: card, browserInfo: { screenWidth: screen.width, screenHeight: screen.height, TZ: -new Date().getTimezoneOffset() / 60 },
    }).then(function (r) {
      var j = r.j || {};
      var portalBtn = function (url, prov) { var old = document.getElementById('pPortalBtn'); if (old) old.remove(); var b = document.createElement('a'); b.id = 'pPortalBtn'; b.className = 'btn buy'; b.href = url; b.target = '_blank'; b.rel = 'noopener noreferrer'; b.textContent = prov === 'moneyfusion' ? '➡️ Aller à la page de paiement MoneyFusion' : '💳 Aller à la page de paiement par carte'; $('pMsg').insertAdjacentElement('afterend', b); };
      $('fCardNumber').value = ''; $('fCardExpiry').value = ''; $('fCardCvv').value = ''; card = null;
      if (!j.reference || (!j.ok && j.status !== 'pending')) throw new Error(j.message || 'La demande de paiement n’a pas été créée.');
      saveRef(j.reference); $('pForm').classList.add('hidden');
      if (j.provider === 'komipay' && j.redirectUrl && /^https:\/\//i.test(j.redirectUrl)) {
        $('pCardPortal').hidden = false; $('pCardPortalFrame').src = j.redirectUrl; $('pCardPortalFallback').href = j.redirectUrl;
        say(j.message || 'Termine le contrôle 3-D Secure KomiPay. Le statut sera vérifié par MSDN.', false); portalBtn(j.redirectUrl, 'komipay');
      } else if (j.provider === 'moneyfusion' && j.redirectUrl && /^https:\/\//i.test(j.redirectUrl)) {
        say(j.message || 'Termine le paiement sur la page sécurisée. MSDN vérifie ensuite la confirmation.', false);
        if (moneyFusionTab && !moneyFusionTab.closed) { moneyFusionTab.location.replace(j.redirectUrl); }
        portalBtn(j.redirectUrl, 'moneyfusion');
      } else {
        if (moneyFusionTab && !moneyFusionTab.closed) moneyFusionTab.close();
        say(j.message || 'Commande enregistrée pour vérification. Ne repaie pas.', j.manualReviewRequired === true);
      }
      startPolling(j.reference);
    }).catch(function (error) {
      $('fCardNumber').value = ''; $('fCardExpiry').value = ''; $('fCardCvv').value = ''; card = null;
      if (moneyFusionTab && !moneyFusionTab.closed) moneyFusionTab.close();
      say(error.message || 'Paiement indisponible. Ne repaie pas si une référence a déjà été créée.', true); btn.disabled = false; setMethod();
    });
  });

  $('pShare').addEventListener('click', function () {
    var url = product && product.isMarketplace === true
      ? 'https://msdigitalnetwork.site/shop/?produit=' + encodeURIComponent(id)
      : location.origin + '/produit/?id=' + encodeURIComponent(id);
    if (navigator.share) { navigator.share({ title: document.title, url: url }).catch(function () {}); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(url).then(function () { $('pShare').textContent = '✓ Lien copié'; }).catch(function () { window.prompt('Copie ce lien :', url); }); }
    else { window.prompt('Copie ce lien :', url); }
  });
})();
