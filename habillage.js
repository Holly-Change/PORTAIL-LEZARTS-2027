/* ================================================================
   HABILLAGE du Portail Festival (formulaire, Portail, manuel)
   - Les 3 couleurs, le logo et les noms viennent des réglages du client
     (Administration > Habillage), envoyés par le script dans config.habillage.
   - Les nuances (clair, foncé, pastel) sont calculées ici, avec un contrôle
     de contraste : un texte ou un bouton reste toujours lisible.
   - La dernière version est gardée dans le navigateur, pour que la page
     s'affiche tout de suite aux bonnes couleurs (et pour le manuel, qui
     n'appelle pas le script).
   - Couleurs du Portail par défaut : rien n'est changé, la feuille de style
     de la page s'applique telle quelle.
   ================================================================ */
(function () {
  'use strict';
  var DEFAUT = { principale: '#6B2C91', secondaire: '#0A7A8F', accent: '#E0A93B' };
  // m2.29 : une mémoire par Portail (plusieurs Portails sur le même site github.io ne se mélangent pas)
  var DOSSIER = ((typeof location !== 'undefined' && location.pathname) || '/').replace(/[^\/]*$/, '');
  var CLE = 'portail_habillage_v1:' + DOSSIER;

  /* ---------- Petits outils de couleur ---------- */
  function hexSur(v, d) { v = String(v || '').trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : d; }
  function enRvb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function enHex(c) { return '#' + c.map(function (x) { x = Math.max(0, Math.min(255, Math.round(x))); return (x < 16 ? '0' : '') + x.toString(16); }).join('').toUpperCase(); }
  // Mélange une couleur avec une autre (t = part de la seconde, de 0 à 1).
  function melange(a, b, t) { var x = enRvb(a), y = enRvb(b); return enHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; })); }
  // Luminance et contraste (règles WCAG).
  function lum(h) { return enRvb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (s, v, i) { return s + v * [0.2126, 0.7152, 0.0722][i]; }, 0); }
  function contraste(a, b) { var l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
  // Fonce la couleur juste assez pour atteindre le contraste demandé contre le fond.
  function lisible(c, fond, mini) { var x = c, n = 0; while (contraste(x, fond) < mini && n < 40) { x = melange(x, '#000000', 0.06); n++; } return x; }
  function rgba(h, a) { var c = enRvb(h); return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a + ')'; }

  /* ---------- Les variables de chaque page ---------- */
  function variables(page, c) {
    var P = c.principale, S = c.secondaire, A = c.accent, B = '#FFFFFF';
    // m2.38 : une couleur trop claire pour porter du texte blanc (or, jaune…) devenait boueuse une fois foncée : on prend alors la couleur principale.
    var porteuse = function (x) { return contraste(x, B) >= 3 ? lisible(x, B, 4.5) : lisible(P, B, 4.5); };
    var pastel = function (x, t) { return melange(x, B, t); };
    if (page === 'formulaire') {
      // Formulaire public : boutons en couleur principale, détails en secondaire et accent.
      return {
        '--magenta': lisible(P, B, 4.5), '--violet': lisible(melange(P, S, 0.35), B, 4.5),
        '--turquoise': S, '--or': A, '--corail': melange(A, P, 0.35)
      };
    }
    // Portail et manuel : même décor.
    var pv = pastel(P, 0.88), ps = pastel(S, 0.85), pa = pastel(A, 0.82), pr = pastel(A, 0.88);
    return {
      '--violet': lisible(P, B, 4.5), '--magenta': porteuse(A),
      '--turquoise': porteuse(S), '--turquoise-vif': S, '--turquoise-clair': pastel(S, 0.55),
      '--rose-clair': pastel(A, 0.75), '--or': A,
      '--p-violet': pv, '--p-violet-t': lisible(P, pv, 7),
      '--p-turq': ps, '--p-turq-t': lisible(S, ps, 7),
      '--p-or': pa, '--p-or-t': lisible(A, pa, 7),
      '--p-rose': pr, '--p-rose-t': lisible(A, pr, 7),
      // m2.39 : bandeau d'accueil dans la couleur principale seule (mélanger les trois couleurs donnait du fluo ou de la boue)
      '--bouton': lisible(P, B, 4.5), '--cd-bleu': lisible(P, B, 4.5), '--cd-bleu-clair': pastel(P, 0.9),   // m2.39 : boutons principaux (texte blanc) toujours lisibles, dans la couleur principale
      '--hero-a': melange(P, '#000000', 0.1), '--hero-b': melange(P, B, 0.25), '--hero-c': melange(P, B, 0.45)
    };
  }

  /* ---------- Toutes les autres couleurs de la feuille de style ----------
     Les couleurs vives écrites dans le CSS sont devenues var(--hc-xxxxxx, #xxxxxx) (et rgba(var(--hcr-xxxxxx, r, g, b), a)).
     Chacune est rangée dans une famille (violet-rose : principale, bleu-turquoise : secondaire, or-orange : accent)
     et prend la teinte de la couleur du client, en gardant sa clarté : un pastel reste un pastel, un foncé reste foncé.
     Les gris, le bleu nuit du texte, le rouge des erreurs et le vert des statuts ne bougent pas. */
  function enTsl(h) { var c = enRvb(h).map(function (v) { return v / 255; }), mx = Math.max.apply(null, c), mn = Math.min.apply(null, c), l = (mx + mn) / 2, s = 0, t = 0, d = mx - mn;
    if (d) { s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); t = mx === c[0] ? (c[1] - c[2]) / d + (c[1] < c[2] ? 6 : 0) : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4; t *= 60; }
    return [t, s, l]; }
  function deTsl(t, s, l) { t = ((t % 360) + 360) % 360 / 360; function f(p, q, x) { if (x < 0) x += 1; if (x > 1) x -= 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; }
    if (!s) return enHex([l * 255, l * 255, l * 255]); var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; return enHex([f(p, q, t + 1 / 3) * 255, f(p, q, t) * 255, f(p, q, t - 1 / 3) * 255]); }
  function famille(h) { var x = enTsl(h); if (x[1] < 0.18 || x[2] < 0.22 || x[2] > 0.97) return null; if (x[0] >= 250 && x[0] < 350) return 'principale'; if (x[0] >= 160 && x[0] < 250) return 'secondaire'; if (x[0] >= 20 && x[0] < 70) return 'accent'; return null; }
  function recolorer(orig, c) {
    var f = famille(orig); if (!f) return orig;
    var o = enTsl(orig), base = enTsl(DEFAUT[f]), cl = enTsl(c[f]);
    var dt = ((o[0] - base[0] + 540) % 360) - 180;                    // petit écart de teinte d'origine, gardé au tiers
    var s = Math.max(0, Math.min(1, base[1] ? o[1] * cl[1] / base[1] : cl[1]));
    // m2.38 : la clarté suit la couleur du client (avant : celle du modèle, d'où un vert fluo pour un vert foncé).
    // La couleur de base du modèle devient exactement celle du client ; plus clair reste plus clair, plus foncé reste plus foncé.
    var l = o[2] <= base[2] ? (base[2] ? o[2] * cl[2] / base[2] : cl[2]) : cl[2] + (o[2] - base[2]) * (1 - cl[2]) / (1 - base[2] || 1);
    if (l > 0.45) s = Math.min(s, 0.6);   // les tons clairs restent doux (pas de fluo)
    return deTsl(cl[0] + dt * 0.3, s, Math.max(0, Math.min(1, l)));
  }
  var JETONS = null;
  function jetons() {
    if (JETONS) return JETONS;
    var vus = {}; JETONS = [];
    Array.prototype.forEach.call(document.querySelectorAll('style'), function (st) {
      var re = /--hc(r?)-([0-9a-f]{6})/g, m;
      while ((m = re.exec(st.textContent || ''))) { var k = m[1] + m[2]; if (!vus[k]) { vus[k] = 1; JETONS.push({ rgb: !!m[1], hex: '#' + m[2].toUpperCase() }); } }
    });
    return JETONS;
  }

  function estDefaut(c) { return c.principale === DEFAUT.principale && c.secondaire === DEFAUT.secondaire && c.accent === DEFAUT.accent; }

  function nettoyer(h) {
    h = h || {};
    var c = h.couleurs || {};
    return {
      couleurs: { principale: hexSur(c.principale, DEFAUT.principale), secondaire: hexSur(c.secondaire, DEFAUT.secondaire), accent: hexSur(c.accent, DEFAUT.accent) },
      logo: String(h.logo || ''), image: String(h.image || ''),
      nom_festival: String(h.nom_festival || ''), nom_edition: String(h.nom_edition || ''), nom_app: String(h.nom_app || ''), ligne_festival: String(h.ligne_festival || '').slice(0, 140)
    };
  }

  // Applique l'habillage à la page. page : 'formulaire', 'portail' ou 'manuel'.
  function appliquer(h, page) {
    h = nettoyer(h);
    var racine = document.documentElement, vars = variables(page, h.couleurs);
    jetons().forEach(function (j) {
      var k = (j.rgb ? '--hcr-' : '--hc-') + j.hex.slice(1).toLowerCase();
      var v = recolorer(j.hex, h.couleurs);
      vars[k] = j.rgb ? enRvb(v).join(', ') : v;
    });
    Object.keys(vars).forEach(function (k) {
      if (estDefaut(h.couleurs)) racine.style.removeProperty(k); else racine.style.setProperty(k, vars[k]);
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', estDefaut(h.couleurs) ? (meta.getAttribute('data-defaut') || meta.getAttribute('content')) : lisible(h.couleurs.principale, '#FFFFFF', 4.5));
    if (meta && !meta.getAttribute('data-defaut')) meta.setAttribute('data-defaut', meta.getAttribute('content'));
    // Les éléments marqués data-habillage reçoivent un nom (texte) ou le logo (image).
    document.querySelectorAll('[data-habillage]').forEach(function (el) {
      var k = el.getAttribute('data-habillage'), v = h[k];
      if (k === 'logo') { if (v) { el.src = v; el.hidden = false; } return; }
      if (v) { el.textContent = v; if (el.hidden && el.hasAttribute('data-habillage-cache')) el.hidden = false; }   // m2.15 : une ligne vide reste cachée
    });
    // m2.15 : le titre de l'onglet porte le nom du festival
    try { if (h.nom_edition && document.body && document.body.dataset.titrePage) document.title = document.body.dataset.titrePage + ' | ' + h.nom_edition; } catch (e) { /* sans importance */ }
    return h;
  }

  function memoriser(h) { try { localStorage.setItem(CLE, JSON.stringify(nettoyer(h))); } catch (e) { /* navigateur sans stockage : pas grave */ } }
  function memorise() { try { var t = localStorage.getItem(CLE); return t ? JSON.parse(t) : null; } catch (e) { return null; } }

  /* ---------- m2.28 : l'application installée (téléphone, ordinateur) prend le logo et le nom du festival ----------
     L'icône (réglage « icone_app », faite dans la Mise en route) et un manifeste fabriqué ici.
     Ainsi deux Portails installés (deux festivals) ne se ressemblent plus. Gardé dans le navigateur pour être là dès l'ouverture. */
  var CLE_ICONE = 'portail_icone_v1:' + DOSSIER;
  function carre(img, taille, marge, fond, arrondi) {
    var c = document.createElement('canvas'); c.width = c.height = taille; var x = c.getContext('2d');
    if (arrondi && x.roundRect) { x.beginPath(); x.roundRect(0, 0, taille, taille, taille * 0.22); x.clip(); }   // m2.39 : coins arrondis (ordinateur) ; l'icône « maskable » reste pleine, le téléphone la découpe
    if (fond !== 'transparent') { x.fillStyle = fond; x.fillRect(0, 0, taille, taille); }
    var place = taille * (1 - 2 * marge), r = Math.min(place / img.naturalWidth, place / img.naturalHeight);
    var w = img.naturalWidth * r, h = img.naturalHeight * r;
    x.drawImage(img, (taille - w) / 2, (taille - h) / 2, w, h);
    return c.toDataURL('image/png');
  }
  function poserIcone(o) {
    if (!o || !o.i192) return;
    try {
      var base = location.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
      var nom = String(o.nom || 'Portail').slice(0, 45), court = nom.length > 12 ? nom.slice(0, 12).trim() : nom;
      var man = { id: base + 'equipe.html', name: 'Portail ' + nom, short_name: court, start_url: base + 'equipe.html', scope: base, display: 'standalone',
        background_color: '#FFFFFF', theme_color: o.couleur || '#6B2C91', lang: 'fr',
        icons: [{ src: o.i192, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: o.i512, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: o.m512, sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
      var lien = document.querySelector('link[rel="manifest"]');
      if (lien && lien.getAttribute('data-client') === '1') lien = null;   // m2.34 : un Portail qui a ses propres icônes garde son manifeste (le changer en route empêche Chrome de proposer l'installation)
      if (lien) lien.href = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: 'application/manifest+json' }));
      var pomme = document.querySelector('link[rel="apple-touch-icon"]'); if (pomme) pomme.href = o.i192;
      var fav = document.querySelector('link[rel="icon"]'); if (fav) { fav.type = 'image/png'; fav.href = o.i192; }
      var t = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (t) t.content = court;
    } catch (e) { /* facultatif */ }
  }
  // L'icône vient du réglage « icone_app » (un PNG carré de 192 px fait dans la Mise en route), lu à part sur le script.
  function iconeApp(h, urlScript) {
    if (!urlScript) return;
    fetch(urlScript + '?action=icone_app').then(function (r) { return r.json(); }).then(function (r) {
      if (!r || !r.ok || !r.data) { try { localStorage.removeItem(CLE_ICONE); } catch (e) { /* rien */ } return; }
      var nom = (h && (h.nom_app || h.nom_edition)) || '', fond = r.fond || '#FFFFFF';
      try { var m = JSON.parse(localStorage.getItem(CLE_ICONE) || 'null'); if (m && m.src === r.data && m.nom === nom && m.fond === fond) return; } catch (e) { /* rien */ }
      var img = new Image();
      img.onload = function () {
        try {
          var o = { src: r.data, nom: nom, fond: fond, couleur: h && h.couleurs && h.couleurs.principale,
            i192: carre(img, 192, 0, fond, true), i512: carre(img, 512, 0, fond, true), m512: carre(img, 512, 0, fond) };   // m2.30 : le fond est posé ici
          try { localStorage.setItem(CLE_ICONE, JSON.stringify(o)); } catch (e) { /* stockage plein : l'icône vaut pour cette visite */ }
          poserIcone(o);
        } catch (e) { /* facultatif */ }
      };
      img.src = r.data;
    }).catch(function () {});
  }
  try { poserIcone(JSON.parse(localStorage.getItem(CLE_ICONE) || 'null')); } catch (e) { /* rien */ }

  window.Habillage = {
    icone: iconeApp,
    DEFAUT: DEFAUT,
    appliquer: appliquer,
    // À appeler quand le script a répondu : applique et garde pour la prochaine fois.
    recu: function (h, page) { if (!h) return null; memoriser(h); return appliquer(h, page); },
    // Au chargement : la dernière version connue, avant même la réponse du script.
    depuisMemoire: function (page) { var h = memorise(); return h ? appliquer(h, page) : null; },
    // Pour l'aperçu de l'Administration : rien n'est gardé.
    apercu: function (h, page) { return appliquer(h, page); },
    outils: { melange: melange, contraste: contraste, lisible: lisible, rgba: rgba, recolorer: recolorer, famille: famille }
  };
})();
