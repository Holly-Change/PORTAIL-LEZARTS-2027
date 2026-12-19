/**
 * PORTAIL FESTIVAL : connexion par mot de passe partagé + liste des candidatures.
 *
 * - Le mot de passe est la ligne « mot_de_passe_equipe » de l'onglet Réglages.
 * - Vide = l'espace équipe est fermé. Le changer déconnecte tout le monde.
 * - 5 essais ratés = connexion bloquée 15 minutes pour tout le monde
 *   (impossible de savoir qui essaie, donc le blocage est global).
 * - Le mode TEST/REEL n'est jamais modifiable depuis l'espace équipe.
 */
const EQ_SESSION_SECONDES = 21600; // 6 h, maximum de CacheService
const EQ_MAX_ECHECS = 5;
const EQ_BLOCAGE_SECONDES = 900;   // 15 min

function eqHash_(texte) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mantra-equipe|' + String(texte)));
}

function eqMotDePasse_() {
  return String(lireReglages_().mot_de_passe_equipe || '').trim();
}

// =====================================================================
// COMPTES ET RÔLES
// - Administrateur : toi. Mot de passe à part (menu Portail du Sheet), ouvre Administration, les sauvegardes et la restauration.
// - Organisatrice principale (rôle « maitre ») : voit et fait tout, IBAN compris, sauf Administration.
// - Référente : ne voit que son ou ses pôles (listes, fiches, emails, photos, statistiques, réglages de son pôle). Pas d'IBAN.
// Chaque compte a son propre code. Le code de départ est tiré au hasard, montré une seule fois à l'administrateur, et la personne doit
// le remplacer par le sien dès sa première connexion. Les codes ne sont jamais écrits en clair : seule leur empreinte est gardée
// (dans les propriétés du script, pas dans le Sheet). Le serveur refuse ce qu'un compte n'a pas le droit de faire : cacher un bouton ne suffit pas.
// Le mot de passe commun d'avant (« mot_de_passe_equipe ») reste valable comme compte « Équipe » avec tous les droits, jusqu'à ce
// que l'administrateur le vide une fois les comptes créés.
// =====================================================================
let EQ_AUTEUR = '';
const EQ_OPS_ADMIN = ['demo_creer', 'demo_supprimer', 'demo_etat', 'expediteur_lire', 'expediteur_ecrire', 'expediteur_tester', 'options_lire', 'options_ecrire', 'licence_lire', 'licence_ecrire', 'edition_creer', 'edition_statut', 'admin_lire', 'admin_ecrire', 'nouvelle_edition_apercu', 'nouvelle_edition', 'sauvegardes_lire', 'sauvegarde_faire', 'sauvegarde_detail', 'sauvegarde_restaurer', 'sauvegarde_supprimer', 'sauvegarde_auto', 'iban_lire', 'comptes_lire', 'compte_creer', 'compte_modifier', 'compte_reinitialiser', 'compte_supprimer', 'compte_inviter', 'profil_supprimer', 'corbeille_lire', 'profil_restaurer', 'reglages_exporter', 'import_apercu', 'import_appliquer', 'import_annuler', 'edition_cloturer', 'donnees_effacer_apercu', 'donnees_effacer'];   // ces opérations ont leur propre mot de passe (administrateur)
const EQ_ROLES = ['maitre', 'referente'];
const EQ_POLE_PLANNING_BEN = 'Planning bénévoles';   // m2.25 (comme MJ v3.103) : sous-référente d'une ou plusieurs équipes de bénévoles
function eqPolesAssignables_() { return CATEGORIES.concat(['Bénévoles', EQ_POLE_PLANNING_BEN]); }
function eqComptesLire_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('comptes') || '[]'); } catch (err) { return []; }
}
function eqComptesEcrire_(liste) {
  const texte = JSON.stringify(liste);
  if (texte.length > 8500) throw new Error('Trop de comptes pour la mémoire du Portail (limite de Google : 9 Ko). Supprime les comptes qui ne servent plus.');
  PropertiesService.getScriptProperties().setProperty('comptes', texte);
}
function eqCompteHash_(code, sel) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mantra-compte|' + sel + '|' + String(code)));
}
function eqCodeAleatoire_() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sans 0/O ni 1/I/L : pas de confusion à la lecture
  const source = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  let code = '';
  for (let i = 0; i < 10; i++) code += alphabet.charAt(parseInt(source.substr(i * 3, 3), 16) % alphabet.length);
  return code;
}
function eqCompteAdminHash_() { return PropertiesService.getScriptProperties().getProperty('admin_hash') || ''; }
function eqCompteVue_(c) { return { id: c.id, nom: c.nom, role: c.role, poles: c.role === 'maitre' ? [] : (c.poles || []), equipes: c.role === 'maitre' ? [] : (c.equipes || []), doit_changer: !!c.doit_changer }; }
function eqComptePublic_(sess) { return { nom: sess.nom, role: sess.role, poles: sess.poles, equipes: sess.equipes || [], doit_changer: !!sess.doit_changer, commun: sess.id === 'commun' }; }   // m2.21 : commun = l'accès avec le mot de passe commun (l'administratrice)

// La session d'un jeton : le compte (relu à chaque fois, donc un changement de droits ou de code agit tout de suite), ou null.
function eqSessionLire_(jeton) {
  if (!/^[a-f0-9]{64}$/.test(jeton || '')) return null;
  const brut = CacheService.getScriptCache().get('eq_jeton_' + jeton);
  if (!brut) return null;
  let s = null;
  try { s = JSON.parse(brut); } catch (err) { s = null; }
  const commun = eqMotDePasse_();
  const equipe = { id: 'commun', nom: 'Orga', role: 'maitre', poles: [], doit_changer: false };
  if (!s || typeof s !== 'object') return (commun && brut === eqHash_(commun)) ? equipe : null;   // jeton d'avant les comptes
  if (s.c === 'commun') return (commun && s.h === eqHash_(commun)) ? equipe : null;
  if (s.c === 'demo') return demoPubliqueActive_() ? { id: 'demo', nom: 'Visiteur démo', role: 'maitre', poles: [], doit_changer: false, demo: true } : null;   // m2.64 : démo en ligne
  const compte = eqComptesLire_().filter(function (c) { return c.id === s.c; })[0];
  if (!compte || compte.hash !== s.h) return null;
  return eqCompteVue_(compte);
}
function eqSessionValide_(jeton) { return !!eqSessionLire_(jeton); }
function eqNouveauJeton_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

function eqConnexion_(code) {
  const comptes = eqComptesLire_();
  const commun = eqMotDePasse_();
  if (!commun && !comptes.length) return { ok: false, error: "Le Portail Festival est fermé : aucun mot de passe n'est défini dans Réglages." };
  const cache = CacheService.getScriptCache();
  if (cache.get('eq_bloque')) return { ok: false, bloque: true, error: 'Trop d\'essais. Réessaie dans 15 minutes.' };
  let compte = null, estCommun = false;
  if (code) {
    compte = comptes.filter(function (c) { return eqCompteHash_(code, c.sel) === c.hash; })[0] || null;
    if (!compte && commun && eqHash_(code) === eqHash_(commun)) estCommun = true;
  }
  if (compte && compte.role !== 'maitre' && !optionActive_('connexion_pole')) return { ok: false, error: 'La connexion par pôle n’est pas activée pour ce Portail. Utilise le compte de l’organisatrice principale.' };
  if (compte || estCommun) {
    cache.remove('eq_echecs');
    const jeton = eqNouveauJeton_();
    cache.put('eq_jeton_' + jeton, JSON.stringify(compte ? { c: compte.id, h: compte.hash } : { c: 'commun', h: eqHash_(commun) }), EQ_SESSION_SECONDES);
    eqJournaliserConnexion_(jeton);
    return { ok: true, token: jeton, compte: compte ? eqCompteVue_(compte) : { nom: 'Orga', role: 'maitre', poles: [], doit_changer: false, commun: true } };
  }
  Utilities.sleep(1000);
  const echecs = Number(cache.get('eq_echecs') || 0) + 1;
  if (echecs >= EQ_MAX_ECHECS) {
    cache.put('eq_bloque', '1', EQ_BLOCAGE_SECONDES);
    cache.remove('eq_echecs');
    return { ok: false, bloque: true, error: 'Trop d\'essais. Réessaie dans 15 minutes.' };
  }
  cache.put('eq_echecs', String(echecs), EQ_BLOCAGE_SECONDES);
  return { ok: false, error: 'Mot de passe incorrect.' };
}

// Un code ne peut servir qu'à un seul compte (sinon on ne saurait pas qui se connecte). On ne dit jamais QUEL compte l'utilise.
function eqCodeLibre_(code, sauf) {
  if (eqComptesLire_().some(function (c) { return c.id !== sauf && eqCompteHash_(code, c.sel) === c.hash; })) return false;
  const commun = eqMotDePasse_();
  if (commun && eqHash_(code) === eqHash_(commun)) return false;
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('admin_hash') && eqAdminHash_(code, props.getProperty('admin_sel') || '') === props.getProperty('admin_hash')) return false;
  return true;
}
// Choisir son propre code. Le code de départ cesse de marcher, les autres sessions du compte aussi, et la session en cours reçoit un nouveau jeton.
function eqMonCodeChanger_(sess, jeton, ancien, nouveau) {
  if (sess.id === 'commun') return { ok: false, error: "Le mot de passe commun se change dans Administration. Crée plutôt un compte pour chaque personne." };
  const cache = CacheService.getScriptCache();
  const cle = 'eq_cc_' + sess.id;
  if (Number(cache.get(cle) || 0) >= EQ_MAX_ECHECS) return { ok: false, error: "Trop d'essais. Réessaie dans 15 minutes." };
  const faute = function (msg) { cache.put(cle, String(Number(cache.get(cle) || 0) + 1), EQ_BLOCAGE_SECONDES); return { ok: false, error: msg }; };
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(sess.id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  if (eqCompteHash_(String(ancien || ''), comptes[i].sel) !== comptes[i].hash) return faute('Le code actuel est incorrect.');
  const v = String(nouveau || '').trim();
  if (v.length < 8) return { ok: false, error: 'Ton nouveau code doit avoir au moins 8 caractères.' };
  if (v.length > 64) return { ok: false, error: 'Ton nouveau code est trop long (64 caractères au maximum).' };
  if (v === String(ancien || '').trim()) return { ok: false, error: 'Choisis un code différent de l\'actuel.' };
  if (!eqCodeLibre_(v, sess.id)) return faute("Ce code ne peut pas être utilisé. Choisis-en un autre.");
  const sel = Utilities.getUuid();
  comptes[i].sel = sel; comptes[i].hash = eqCompteHash_(v, sel); comptes[i].doit_changer = false;
  eqComptesEcrire_(comptes);
  cache.remove('eq_jeton_' + jeton);
  const neuf = eqNouveauJeton_();
  cache.put('eq_jeton_' + neuf, JSON.stringify({ c: comptes[i].id, h: comptes[i].hash }), EQ_SESSION_SECONDES);
  eqJournalReglage_(sess.nom, 'Code personnel changé', '', sess.nom);
  return { ok: true, token: neuf, compte: eqCompteVue_(comptes[i]) };
}

// ---- Gestion des comptes (administrateur seulement)
function eqComptesAdminLire_() {
  return { ok: true, comptes: eqComptesLire_().map(function (c) { return Object.assign(eqCompteVue_(c), { cree: c.cree || '', email: c.email || '', invite_le: c.invite_le || '' }); }), poles_possibles: eqPolesAssignables_(), equipes_possibles: bplanEquipes_(), mot_de_passe_commun: !!eqMotDePasse_() };
}
function eqCompteEmailOk_(m) { const v = String(m || '').trim(); return v === '' || (v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)); }
function eqComptesValider_(nom, role, poles, email, equipes) {
  if (!eqCompteEmailOk_(email)) return { ok: false, error: 'Cette adresse email ne semble pas valide.' };
  const n = String(nom || '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 40) return { ok: false, error: 'Le nom du compte est obligatoire (40 caractères au maximum).' };
  if (EQ_ROLES.indexOf(role) < 0) return { ok: false, error: 'Rôle inconnu.' };
  let p = [];
  if (role === 'referente') {
    p = (Array.isArray(poles) ? poles : []).map(String).filter(function (x, k, a) { return eqPolesAssignables_().indexOf(x) >= 0 && a.indexOf(x) === k; });
    if (!p.length) return { ok: false, error: 'Choisis au moins un pôle pour une référente.' };
  }
  // m2.25 : « Planning bénévoles » = sous-référente, limitée à ses équipes (sans équipe cochée, elle ne verrait rien : on le demande)
  let eq = [];
  if (role === 'referente' && p.indexOf(EQ_POLE_PLANNING_BEN) >= 0 && p.indexOf('Bénévoles') < 0) {
    eq = (Array.isArray(equipes) ? equipes : []).map(function (x) { return String(x).trim().slice(0, 80); }).filter(function (x, k, a) { return x && a.indexOf(x) === k; }).slice(0, 12);
    if (!eq.length) return { ok: false, error: 'Choisis au moins une équipe pour une sous-référente du planning des bénévoles.' };
  }
  return { ok: true, nom: n, role: role, poles: p, email: String(email || '').trim(), equipes: eq };
}
function eqCompteCreer_(nom, role, poles, email, equipes) {
  const v = eqComptesValider_(nom, role, poles, email, equipes);
  if (!v.ok) return v;
  if (v.role !== 'maitre' && !optionActive_('connexion_pole')) return { ok: false, error: 'La connexion par pôle n’est pas activée pour ce Portail (option premium).' };
  const comptes = eqComptesLire_();
  if (comptes.length >= 30) return { ok: false, error: 'Trop de comptes (30 au maximum).' };
  let id = String(v.nom).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'compte';
  while (comptes.some(function (c) { return c.id === id; })) id += '-' + Math.floor(Math.random() * 90 + 10);
  let code = eqCodeAleatoire_();
  while (!eqCodeLibre_(code, '')) code = eqCodeAleatoire_();
  const sel = Utilities.getUuid();
  const compte = { id: id, nom: v.nom, role: v.role, poles: v.poles, equipes: v.equipes, email: v.email, sel: sel, hash: eqCompteHash_(code, sel), doit_changer: true, cree: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') };
  comptes.push(compte);
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Compte créé', '', v.nom + ' (' + (v.role === 'maitre' ? 'organisatrice principale' : 'référente : ' + v.poles.join(', ')) + ')');
  return Object.assign(eqComptesAdminLire_(), { code_initial: code, compte_id: id });
}
function eqCompteModifier_(id, nom, role, poles, email, equipes) {
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  const v = eqComptesValider_(nom, role, poles, email, equipes);
  if (!v.ok) return v;
  const avant = comptes[i].nom + ' (' + comptes[i].role + ' : ' + (comptes[i].poles || []).join(', ') + ')';
  comptes[i].nom = v.nom; comptes[i].role = v.role; comptes[i].poles = v.poles; comptes[i].equipes = v.equipes; comptes[i].email = v.email;
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Compte modifié', avant, v.nom + ' (' + v.role + ' : ' + v.poles.join(', ') + ')');
  return eqComptesAdminLire_();
}
function eqCompteReinitialiser_(id) {
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  let code = eqCodeAleatoire_();
  while (!eqCodeLibre_(code, id)) code = eqCodeAleatoire_();
  const sel = Utilities.getUuid();
  comptes[i].sel = sel; comptes[i].hash = eqCompteHash_(code, sel); comptes[i].doit_changer = true;
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Code réinitialisé', '', comptes[i].nom);
  return Object.assign(eqComptesAdminLire_(), { code_initial: code, compte_id: id });
}
// Invitation : l'email contient le lien du Portail et un NOUVEAU code de départ (il ne sert qu'une fois : la personne choisit le sien à la première connexion).
function eqCompteInviter_(id) {
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  if (!comptes[i].email) return { ok: false, error: "Ajoute d'abord l'adresse email de cette personne (bouton Modifier)." };
  const r = lireReglages_();
  const base = String(r.lien_formulaire_final || '').trim();
  if (!/^https:\/\//.test(base) || /script\.google\.com/.test(base)) return { ok: false, error: "Le lien du formulaire public n'est pas bien renseigné (Mise en route, « Tester et ouvrir ») : le lien du Portail s'en déduit." };
  const portail = base.replace(/index\.html$/, '').replace(/\/?$/, '/') + 'equipe.html';
  let code = eqCodeAleatoire_();
  while (!eqCodeLibre_(code, id)) code = eqCodeAleatoire_();
  // m2.28 (Holly, 9 déc) : l'invitation d'un compte de l'équipe part TOUJOURS à la vraie adresse, même en mode TEST :
  // c'est un email interne, demandé à la main, et l'équipe doit pouvoir entrer dans le Portail avant l'ouverture.
  const reel = true;
  const destinataire = comptes[i].email;
  const edition = r.edition || FESTIVAL;
  const dossierBase = portail.replace(/equipe\.html$/, '');
  const poles = comptes[i].role === 'maitre' ? 'tous les pôles' : (comptes[i].poles || []).map(nomAffiche_).join(', ');
  const corps = '![Portail Festival](' + dossierBase + 'assets/LOTUS%20PORTAL%20LOGO.png)\nBonjour ' + comptes[i].nom + ',\n\nTon accès au Portail du ' + edition + ' est prêt.\n' + (poles ? 'Tes pôles : **' + poles + '**.\n' : '') + '\n[Ouvrir le Portail](' + portail + ')\n\nTon code de départ : **' + code + '**\nIl ne sert qu’une fois : à ta première connexion, tu choisis ton propre code (8 caractères au moins).\n\n**📱 Installer le Portail comme une application**\n**Android (Chrome) :** ouvre le Portail, puis touche « Installer l’application ».\n**iPhone (Safari) :** touche le bouton Partager, puis « Sur l’écran d’accueil ».\n[Voir le mode d’emploi]('+ dossierBase + 'manual.html#installer)\n\nÀ bientôt,\nL’équipe ' + edition;
  try {
    envoyerMail_({ to: destinataire, subject: (reel ? '' : '[TEST pour ' + comptes[i].email + '] ') + 'Ton accès au Portail ' + edition, body: enleverGras_(corps), htmlBody: versHtml_(corps), name: r.nom_expediteur || FESTIVAL });
  } catch (err) { return { ok: false, error: "L'email n'a pas pu partir : " + String(err && err.message ? err.message : err).slice(0, 140) }; }
  const sel = Utilities.getUuid();
  comptes[i].sel = sel; comptes[i].hash = eqCompteHash_(code, sel); comptes[i].doit_changer = true;
  comptes[i].invite_le = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Invitation envoyée', '', comptes[i].nom + (reel ? '' : ' (mode TEST)'));
  return Object.assign(eqComptesAdminLire_(), { code_initial: code, compte_id: id, envoye_a: destinataire, reel: reel });
}
function eqCompteSupprimer_(id) {
  const comptes = eqComptesLire_();
  const c = comptes.filter(function (x) { return x.id === id; })[0];
  if (!c) return { ok: false, error: 'Compte introuvable.' };
  eqComptesEcrire_(comptes.filter(function (x) { return x.id !== id; }));
  eqJournalReglage_('Administrateur', 'Compte supprimé', c.nom, '');
  return eqComptesAdminLire_();
}

// ---- Supprimer un profil (administrateur) : sert surtout à nettoyer les essais.
// Efface la personne partout où elle apparaît, puis met son dossier Drive et ses fichiers privés à la corbeille du Drive (récupérables environ 30 jours).
// Une sauvegarde du Sheet est faite juste avant (une seule par tranche de 10 minutes, pour pouvoir nettoyer plusieurs essais de suite).
// Fonction et non constante : les noms d'onglets sont définis dans d'autres fichiers, lus plus tard.
function eqProfilOnglets_() {   // [onglet, colonne de l'identifiant (1 = première)]
  return [
    [P_TABS.CANDIDATURES, 2], [P_TABS.SUIVI, 1], [P_TABS.JOURNAL, 2], [P_TABS.CONTRATS, 1], [P_TABS.IBAN, 1], [P_TABS.LIENS, 2],
    [ONGLET_INTERVENTIONS, 1], [ONGLET_CONTRATS_BENEVOLES, 1], [ONGLET_BROUILLONS, 1], [ONGLET_PLANNING, 2]
  ];
}
function eqProfilLignes_(feuille, colonne, id) {
  if (!feuille || feuille.getLastRow() < 2) return [];
  const v = feuille.getRange(2, colonne, feuille.getLastRow() - 1, 1).getValues();
  const lignes = [];
  for (let i = 0; i < v.length; i++) if (String(v[i][0]) === String(id)) lignes.push(i + 2);
  return lignes;
}
function eqProfilIdDrive_(texte) {
  const m = /[-\w]{25,}/.exec(String(texte || ''));
  return m ? m[0] : '';
}
function eqProfilSupprimer_(id, confirmation, opts) {
  const corbeille = !!(opts && opts.corbeille);
  if (!eqIdValide_(id)) return { ok: false, error: 'Profil inconnu.' };
  if (confirmation !== 'SUPPRIMER') return { ok: false, error: 'Suppression non confirmée.' };
  const classeur = classeur_();
  // 1. Où se trouve la personne ? (rien n'est effacé tant qu'on ne l'a pas retrouvée)
  const trouves = [];   // { feuille, nom, lignes }
  eqProfilOnglets_().forEach(function (o) {
    const f = classeur.getSheetByName(o[0]);
    const l = eqProfilLignes_(f, o[1], id);
    if (l.length) trouves.push({ feuille: f, nom: o[0], lignes: l });
  });
  const ongletsPersonnes = Object.keys(TABS).map(function (k) { return TABS[k]; }).concat(['Toutes les inscriptions']);
  ongletsPersonnes.forEach(function (nom) {
    const f = classeur.getSheetByName(nom);
    if (!f || f.getLastRow() < 2) return;
    const col = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].indexOf('Référence d’inscription');
    if (col < 0) return;
    const l = eqProfilLignes_(f, col + 1, id);
    if (l.length) trouves.push({ feuille: f, nom: nom, lignes: l });
  });
  const dansLeSuivi = trouves.some(function (t) { return t.nom === P_TABS.SUIVI || t.nom === P_TABS.CANDIDATURES; });
  const dansUnOnglet = trouves.some(function (t) { return ongletsPersonnes.indexOf(t.nom) >= 0; });
  if (!dansLeSuivi && !dansUnOnglet) return { ok: false, error: 'Profil introuvable : il a peut-être déjà été supprimé.' };

  // 2. Ce qui ira à la corbeille du Drive : le dossier de la personne et ses fichiers privés (contrats)
  const drive = [];
  const candidature = eqCandidature_(id);
  if (candidature && candidature.dossier) { const m = /\/folders\/([^/?#]+)/.exec(candidature.dossier); if (m) drive.push(m[1]); }
  trouves.forEach(function (t) {
    if (t.nom === P_TABS.CONTRATS) t.lignes.forEach(function (r) { drive.push(eqProfilIdDrive_(t.feuille.getRange(r, 4).getValue())); });
    if (t.nom === ONGLET_CONTRATS_BENEVOLES) t.lignes.forEach(function (r) { drive.push(eqProfilIdDrive_(t.feuille.getRange(r, 3).getValue())); });
    if (ongletsPersonnes.indexOf(t.nom) >= 0) {
      const entetes = t.feuille.getRange(1, 1, 1, t.feuille.getLastColumn()).getValues()[0];
      ['Dossier Drive', 'Dossier Médias'].forEach(function (nomCol) {   // m2.5 : le dossier Administratif ET le dossier Médias
        const col = entetes.indexOf(nomCol);
        if (col >= 0) t.lignes.forEach(function (r) { const m = /\/folders\/([^/?#]+)/.exec(String(t.feuille.getRange(r, col + 1).getValue())); if (m) drive.push(m[1]); });
      });
    }
  });
  const aTrasher = drive.filter(function (x, i) { return x && drive.indexOf(x) === i; });

  // 3. Sauvegarde du Sheet juste avant (sauf si une vient d'être faite)
  const cache = CacheService.getScriptCache();
  if (!cache.get('eq_sauvegarde_avant_suppression')) {
    try { eqSauvegardeCreer_('avant suppression'); cache.put('eq_sauvegarde_avant_suppression', '1', 600); }
    catch (err) { return { ok: false, error: 'La sauvegarde de sécurité a échoué, rien n\'a été supprimé : ' + (err && err.message ? err.message : err) }; }
  }

  // 4. Effacer les lignes (de bas en haut, pour ne pas décaler les suivantes)
  let nbLignes = 0;
  const nom = candidature ? (candidature.projet || candidature.nom || '') : '';
  if (corbeille) {   // la copie complète des lignes est gardée dans l'onglet « Corbeille » AVANT d'effacer : rien n'est perdu
    // m2.5 : chaque élément Drive est noté avec son dossier parent, pour être remis exactement à sa place
    const aGarder = aTrasher.map(function (idDrive) {
      let p = '';
      try { let el; try { el = DriveApp.getFolderById(idDrive); el.getName(); } catch (e) { el = DriveApp.getFileById(idDrive); } const it = el.getParents(); if (it.hasNext()) p = it.next().getId(); } catch (err) { /* parent inconnu */ }
      return { id: idDrive, p: p };
    });
    try { eqCorbeilleArchiver_(id, nom, trouves, aGarder); }
    catch (err) { return { ok: false, error: 'La mise à la corbeille a échoué, rien n\'a été effacé : ' + (err && err.message ? err.message : err) }; }
  }
  trouves.forEach(function (t) {
    t.lignes.slice().sort(function (a, b) { return b - a; }).forEach(function (r) { t.feuille.deleteRow(r); nbLignes++; });
  });

  // 5. Corbeille du Drive (un fichier déjà parti n'arrête rien). Mode corbeille : on DÉPLACE dans le dossier « Corbeille », on ne met rien à la corbeille de Google.
  let nbDrive = 0;
  aTrasher.forEach(function (idDrive) {
    try {
      if (corbeille) { eqCorbeilleDeplacer_(idDrive); nbDrive++; }
      else { DriveApp.getFileById(idDrive).setTrashed(true); nbDrive++; }
    } catch (err) { /* déjà supprimé ou plus accessible */ }
  });

  try { memoVider_(); } catch (err) { /* le cache se reconstruit tout seul */ }
  eqJournalReglage_(corbeille ? 'Équipe' : 'Administrateur', corbeille ? 'Profil mis à la corbeille' : 'Profil supprimé', id, nom + ' (' + nbLignes + ' lignes, ' + nbDrive + ' éléments Drive)');
  return { ok: true, lignes: nbLignes, drive: nbDrive };
}

// ---- Droits : de quel pôle parle une demande, et qu'a le droit de faire un compte ?
function eqPoleNom_(nom) { return nom === 'Bénévole' ? 'Bénévoles' : String(nom || ''); }
function eqPoleDeOnglet_(tab) {
  const k = Object.keys(TABS).filter(function (c) { return TABS[c] === tab; })[0];
  return k ? eqPoleNom_(k) : '';
}
// Pôle de la personne dont le dossier Drive est ce lien ('' si introuvable : refusé pour une référente).
function eqPoleDuDossier_(urlDossier) {
  const m = /\/folders\/([^/?#]+)/.exec(String(urlDossier || ''));
  if (!m) return '';
  const classeur = classeur_();
  const tabs = Object.keys(TABS).map(function (k) { return TABS[k]; });
  for (let i = 0; i < tabs.length; i++) {
    const f = classeur.getSheetByName(tabs[i]);
    if (!f || f.getLastRow() < 2) continue;
    const col = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].indexOf('Dossier Drive');
    if (col < 0) continue;
    const valeurs = f.getRange(2, col + 1, f.getLastRow() - 1, 1).getValues();
    for (let r = 0; r < valeurs.length; r++) if (String(valeurs[r][0]).indexOf(m[1]) >= 0) return eqPoleDeOnglet_(tabs[i]);
  }
  return '';
}
function eqPoleDe_(op, data) {
  const id = clean_(data.id), tab = clean_(data.tab), type = clean_(data.type), genre = clean_(data.genre);
  if (op === 'detail_participant' || op === 'contrat_signe_ajouter' || op === 'document_ajouter' || (op === 'fichier_ouvrir' && tab)) return eqPoleDeOnglet_(tab);
  if (op === 'personne_ajouter' || op === 'personne_email_apercu') return eqPoleNom_(clean_(data.pole));
  if (op === 'detail_benevole' || op === 'benevole_contrat_relancer' || op === 'benevole_pole_definitif' || op === 'benevole_marquer') return 'Bénévoles';
  if ((op === 'photos_list' || op === 'photo' || op === 'photo_hd') && type === 'participant') return eqPoleDeOnglet_(tab);
  if ((op === 'photos_list' || op === 'photo' || op === 'photo_hd') && type === 'benevole') return 'Bénévoles';
  if (op === 'creer_suivi' && genre === 'participant') return eqPoleDeOnglet_(tab);
  if (op === 'creer_suivi' && genre === 'benevole') return 'Bénévoles';
  if (op === 'type_atelier_changer' || op === 'langue_emails' || op === 'accueil_modifier' || op === 'profil_corbeille' || op === 'dossier_contenu' || op === 'dossier_modifier' || op === 'pdf_refaire') return eqPoleDePersonne_(id);   // m2.54 : dossier modifié par l'équipe
  if (!eqIdValide_(id)) return '';
  const s = trouverSuivi_(id);
  if (s) return eqPoleNom_(s['Pôle']);
  try {   // candidature sans ligne de suivi
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (f && f.getLastRow() >= 2) {
      const H = CANDIDATURES_HEADERS, l = f.getRange(2, 1, f.getLastRow() - 1, H.length).getValues();
      for (let i = 0; i < l.length; i++) if (String(l[i][H.indexOf('id')]) === id) return String(l[i][H.indexOf('Pôle')]);
    }
  } catch (err) { /* inconnu : refusé pour une référente */ }
  return '';
}
// Le pôle d'une personne d'après son id : suivi, candidature, puis les onglets des participants et des bénévoles. Vide si inconnue (refusé pour une référente).
function eqPoleDePersonne_(id) {
  if (!eqIdValide_(id)) return '';
  const s = trouverSuivi_(id);
  if (s) return eqPoleNom_(s['Pôle']);
  try {
    const classeur = classeur_();
    const onglets = eqOngletsParticipants_().concat([TABS['Bénévole']]);
    for (let i = 0; i < onglets.length; i++) {
      const f = classeur.getSheetByName(onglets[i]);
      if (!f || f.getLastRow() < 2) continue;
      const col = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].indexOf('Référence d’inscription');
      if (col >= 0 && eqProfilLignes_(f, col + 1, id).length) return eqPoleDeOnglet_(onglets[i]);
    }
    const c = classeur.getSheetByName(P_TABS.CANDIDATURES);
    if (c && c.getLastRow() >= 2) {
      const H = CANDIDATURES_HEADERS, l = c.getRange(2, 1, c.getLastRow() - 1, H.length).getValues();
      for (let i = 0; i < l.length; i++) if (String(l[i][H.indexOf('id')]) === id) return eqPoleNom_(String(l[i][H.indexOf('Pôle')]));
    }
  } catch (err) { /* inconnue : refusé pour une référente */ }
  return '';
}
const EQ_REGLAGES_REFERENTE_BENEV = ['liste_doree', 'liste_noire', 'email_benevoles', 'lien_whatsapp_benevoles', 'benevoles_ouverts', 'message_ferme_benevoles', 'infos_benevoles'];
function eqPeutPole_(sess, pole) { return sess.role === 'maitre' || (!!pole && sess.poles.indexOf(pole) >= 0); }
// Retourne null si c'est permis, sinon la réponse d'erreur à renvoyer.
function eqPermission_(sess, op, data) {
  if (sess.role === 'maitre') return null;
  const interdit = function (msg) { return { ok: false, interdit: true, error: msg || "Ton compte n'a pas accès à cette partie." }; };
  if (op === 'fiche_pdf') return eqPeutPole_(sess, eqPoleDuDossier_(clean_(data.dossier))) ? null : interdit("Cette fiche n'est pas dans ton pôle.");   // v3.78 : la fiche PDF suit la règle du pôle comme le reste
  if (['list', 'list_participants', 'list_inscriptions', 'list_benevoles', 'stats', 'reglages_lire', 'mon_code_changer', 'admin_login', 'editions_lire', 'quota_lire', 'emails_manques'].indexOf(op) >= 0) return null;
  // m2.24 (comme MJ v3.101) : une référente du pôle Bénévoles règle SES réglages (ouverture, email des réponses, groupe WhatsApp, infos, listes dorée et noire) et les 4 emails des bénévoles ; rien d'autre.
  if (op === 'reglages_ecrire' && sess.poles.indexOf('Bénévoles') >= 0 && data.valeurs && typeof data.valeurs === 'object' && Object.keys(data.valeurs).length && Object.keys(data.valeurs).every(function (k) { return EQ_REGLAGES_REFERENTE_BENEV.indexOf(k) >= 0; })) return null;
  if (op === 'texte_ecrire' && !data.pole && /^benevole_/.test(clean_(data.cle)) && sess.poles.indexOf('Bénévoles') >= 0) return null;
  // m2.25 : toutes les référentes ont la liste dorée et la liste noire (lire et modifier), rien d'autre des réglages communs.
  if (op === 'reglages_ecrire' && data.valeurs && typeof data.valeurs === 'object' && Object.keys(data.valeurs).length && Object.keys(data.valeurs).every(function (k) { return k === 'liste_doree' || k === 'liste_noire'; })) return null;
  if (EQ_OPS_SOUSREF.indexOf(op) >= 0) return sess.poles.indexOf('Bénévoles') >= 0 ? null : interdit('Seule la référente des bénévoles gère ses sous-référentes.');
  if (['stats_detail', 'reglages_ecrire', 'invitation_lire', 'invitation_regler', 'relances_apercu', 'donnees_ecrire', 'valeurs_validees_apercu', 'valeurs_validees_appliquer'].indexOf(op) >= 0) return interdit('Cette partie est réservée aux organisatrices principales.');
  if (op === 'pole_ecrire') return eqPeutPole_(sess, clean_(data.nom)) && CATEGORIES.indexOf(clean_(data.nom)) >= 0 ? null : interdit('Tu ne peux modifier que les réglages de ton pôle.');
  if (op === 'email_exemple' || op === 'email_test_moi' || op === 'pole_verifier') return eqPeutPole_(sess, clean_(data.pole)) && CATEGORIES.indexOf(clean_(data.pole)) >= 0 ? null : interdit('Tu ne peux voir que les pôles qui sont les tiens.');   // m2.8
  if (op === 'questions_lire' || op === 'questions_ecrire') return eqPeutPole_(sess, clean_(data.pole)) && CATEGORIES.indexOf(clean_(data.pole)) >= 0 ? null : interdit('Tu ne peux modifier que les questions de ton pôle.');
  if (op === 'texte_ecrire') return data.pole && CATEGORIES.indexOf(clean_(data.pole)) >= 0 && eqPeutPole_(sess, clean_(data.pole)) ? null : interdit('Tu ne peux modifier que les textes de ton pôle.');
  if (EQ_OPS_BPLAN.indexOf(op) >= 0) return null;   // m2.25 (décision Holly, 8 déc) : toutes les référentes ont le planning des bénévoles ; une sous-référente est limitée à ses équipes (plus bas)
  if (op === 'entraide_liste' || op === 'entraide_masquer') return null;   // m2.53 : toute l'équipe voit et modère l'entraide
  if (op === 'passerelle_listes') return null;   // m2.50 : toutes les référentes ont les listes dorée et noire (m2.25)
  if (op === 'repas_liste') return null;   // m2.64 : filtré par pôle dans eqRepasListe_
  if (op === 'passerelle_liste') return null;   // m2.46 : la liste est filtrée par pôle dans eqPasserelleListe_
  if (op === 'iban_lire') return null;   // la porte de l'IBAN est plus bas : administrateur uniquement pour une référente
  const concernes = ['type_atelier_changer', 'langue_emails', 'dossier_contenu', 'dossier_modifier', 'pdf_refaire', 'pole_changer', 'accueil_modifier', 'profil_corbeille', 'detail', 'status', 'detail_participant', 'detail_benevole', 'benevole_contrat_relancer', 'benevole_pole_definitif', 'benevole_marquer', 'intervention_decider', 'creer_suivi', 'photos_list', 'photo', 'photo_hd', 'send_email', 'email_reessayer', 'send_libre', 'fichier_ouvrir', 'contrat_envoyer', 'personne_ajouter', 'contrat_personne_televerser', 'contrat_personne_retirer', 'remplir_lien', 'email_ignorer'];
  if (concernes.indexOf(op) >= 0) return eqPeutPole_(sess, eqPoleDe_(op, data)) ? null : interdit("Cette personne n'est pas dans ton pôle.");
  if (EQ_OPS_ADMIN.indexOf(op) >= 0) return null;   // l'administration a son propre mot de passe
  return interdit();   // tout ce qui n'est pas prévu pour une référente lui est refusé
}
function eqFiltrerListe_(sess, r) {
  if (r && r.ok) r.compte = eqComptePublic_(sess);
  if (!r || !r.ok || sess.role === 'maitre') return r;
  r.items = (r.items || []).filter(function (it) { return sess.poles.indexOf(it.pole) >= 0; });
  return r;
}
function eqFiltrerBenevoles_(sess, r) {
  if (!r || !r.ok || sess.role === 'maitre') return r;
  if (sess.poles.indexOf('Bénévoles') < 0) { r.items = []; }
  return r;
}
function eqStatsPour_(sess) {
  const r = eqStats_();
  if (sess.role === 'maitre') return r;
  const par = {}; let participants = 0;
  Object.keys(r.participants_par_pole || {}).forEach(function (p) { if (sess.poles.indexOf(p) >= 0) { par[p] = r.participants_par_pole[p]; participants += r.participants_par_pole[p]; } });
  let emails = 0;
  emailsEnAttente_().forEach(function (m) { const s = trouverSuivi_(m.id); if (s && sess.poles.indexOf(eqPoleNom_(s['Pôle'])) >= 0) emails++; });
  return { ok: true, participants: participants, participants_par_pole: par, benevoles: sess.poles.indexOf('Bénévoles') >= 0 ? r.benevoles : 0, emails_a_envoyer: emails };
}
// Pourquoi c'est fermé alors que l'interrupteur est sur « ouvert » : une date (premier ou dernier jour) le ferme encore.
function eqRaisonFenetre_(raison, debut, fin, ou) {
  if (raison === 'termine') return 'Fermé par une date : le dernier jour (' + dateFr_(dateIso_(fin)) + ') est passé. Change ou efface cette date ' + ou + '.';
  if (raison === 'pas_encore') return 'Fermé par une date : le premier jour (' + dateFr_(dateIso_(debut)) + ') n’est pas encore arrivé. Change ou efface cette date ' + ou + '.';
  return '';
}
function eqRaisonPole_(p) { const r = raisonFermeturePole_(p || {}); return r === 'manuel' ? '' : eqRaisonFenetre_(r, (p || {}).ouverture, (p || {}).fermeture, 'dans Mise en route, « Dates d’ouverture »'); }
function eqRaisonPoleNom_(nom) { return eqRaisonPole_(lirePolesTous_()[normaliserNom_(nom)] || {}); }
function eqRaisonsGlobales_() {
  const r = lireReglages_(), sortie = {};
  Object.keys(CLES_FENETRE).forEach(function (cle) {
    const pre = CLES_FENETRE[cle];
    sortie[pre] = String(r[cle] || 'OUI').trim().toUpperCase() === 'NON' ? '' : eqRaisonFenetre_(fenetreFermee_(r[pre + '_debut'], r[pre + '_fin']), r[pre + '_debut'], r[pre + '_fin'], 'dans Mise en route, « Dates d’ouverture »');
  });
  return sortie;
}
function eqReglagesPour_(sess) {
  const r = eqReglagesLire_();
  if (!r || !r.ok) return r;
  r.compte = eqComptePublic_(sess);
  if (sess.role === 'maitre') return r;
  const restreinte = { ok: true, restreint: true, compte: r.compte, ouvertures: r.ouvertures, messages: {}, messages_defaut: {}, message_pole_defaut: r.message_pole_defaut, poles: (r.poles || []).filter(function (p) { return sess.poles.indexOf(p.nom) >= 0; }), mots: r.mots || [],
    textes: [], dates: {}, liens: {}, listes: {}, contrat: { obligatoire: true }, dossier_final: { code_partage: true }, emails: {}, donnees: { texte: '', defaut: '' }, admin_defini: false };
  restreinte.listes = { doree: (r.listes || {}).doree, noire: (r.listes || {}).noire };   // m2.25 : toutes les référentes ont les deux listes
  if (sess.poles.indexOf('Bénévoles') >= 0) {   // m2.24 : la référente des bénévoles voit ses réglages, rien d'autre
    restreinte.benevoles = true;
    restreinte.textes = (r.textes || []).filter(function (t) { return /^benevole_/.test(t.cle); });
    restreinte.listes = { doree: (r.listes || {}).doree, noire: (r.listes || {}).noire };
    restreinte.emails = { email_benevoles: (r.emails || {}).email_benevoles };
    restreinte.liens = { lien_whatsapp_benevoles: (r.liens || {}).lien_whatsapp_benevoles };
    restreinte.messages = { benevoles: (r.messages || {}).benevoles };
    restreinte.messages_defaut = { benevoles: (r.messages_defaut || {}).benevoles };
    restreinte.infos_benevoles = r.infos_benevoles;
  }
  return restreinte;
}
// m2.24 : après une écriture, une référente ne reçoit que sa version réduite des réglages (jamais tous les réglages).
function eqPourSess_(sess, r) {
  if (!r || !r.ok || sess.role === 'maitre' || !r.poles) return r;
  const reduit = eqReglagesPour_(sess);
  if (!reduit || !reduit.ok) return r;
  ['enregistre', 'pole_raison', 'ouvertures_raisons', 'avertissement'].forEach(function (k) { if (r[k] !== undefined) reduit[k] = r[k]; });
  return reduit;
}

// Appelée par doPost quand kind === 'team'
function equipe_(data) {
  const op = clean_(data.op);
  if (op === 'version') return { ok: true, version: VERSION };   // m2.8 : sans connexion, ne dit que la version (une page restée ouverte repère qu'elle est ancienne)
  if (op === 'login') {   // m2.32 : la connexion renvoie aussi la liste (une seule demande au lieu de deux)
    const rl = eqConnexion_(String(data.password || '').trim());
    if (rl && rl.ok && data.avec_liste) {
      try { const s2 = eqSessionLire_(rl.token); if (s2 && !s2.doit_changer && eqPermission_(s2, 'list', {}) === null) rl.liste = eqFiltrerListe_(s2, cacheLire_('liste', 30, eqListe_)); } catch (errL) { /* la page demandera la liste elle-même */ }
    }
    return rl;
  }
  if (op === 'demo_entrer') return demoEntrer_();   // m2.64 : bouton « Entrer dans la démo » (seulement si demo_publique = OUI)
  if (op === 'logout') { const c = CacheService.getScriptCache(); if (/^[a-f0-9]{64}$/.test(clean_(data.token))) c.remove('eq_jeton_' + clean_(data.token)); if (/^[a-f0-9]{64}$/.test(clean_(data.admin_token))) c.remove('eq_admin_' + clean_(data.admin_token)); return { ok: true }; }
  const sess = eqSessionLire_(clean_(data.token));
  EXPEDITEUR_PORTAIL = sess ? String(sess.nom || '') : '';   // gardé avec chaque email envoyé depuis le Portail
  if (!sess) return { ok: false, auth: false, error: 'Session expirée. Reconnecte-toi.' };
  EQ_AUTEUR = sess.nom;
  eqToucherSession_(clean_(data.token));
  // Un code de départ doit d'abord être remplacé par un code personnel.
  if (sess.doit_changer && op !== 'mon_code_changer') return { ok: false, doit_changer: true, compte: eqComptePublic_(sess), error: 'Choisis d\'abord ton code personnel.' };
  if (op === 'mon_code_changer') return eqMonCodeChanger_(sess, clean_(data.token), data.ancien, data.nouveau);
  const refus = eqPermission_(sess, op, data);
  if (refus) return refus;
  if (sess.demo && EQ_OPS_DEMO_INTERDITES.indexOf(op) >= 0) return { ok: false, demo: true, error: 'Dans la démo, les réglages, les comptes et les données ne se changent pas. Tout le reste s’essaie librement.' };
  if (op === 'editions_lire') return eqEditionsLire_();
  // Les gardes de lecture seule passent AVANT toutes les opérations qui écrivent (planning, invitations, réglages...).
  if (portailEnPause_() && EQ_OPS_ECRITURE.indexOf(op) >= 0) return { ok: false, pause: true, error: 'Ce Portail est en pause (licence) : il se lit, il ne se modifie plus. Contacte Holly.' };
  if (edition_().statut === 'archivee' && EQ_OPS_ECRITURE.indexOf(op) >= 0) return { ok: false, archivee: true, error: 'Cette édition est archivée : elle se lit, elle ne se modifie plus.' };
  // m2.6 : PLANNING DES BÉNÉVOLES (module coupé : refusé)
  const sousRef = sess.role !== 'maitre' && (sess.poles || []).indexOf(EQ_POLE_PLANNING_BEN) >= 0 && (sess.poles || []).indexOf('Bénévoles') < 0;
  EQ_EQUIPES = sousRef ? (sess.equipes || []) : null;   // m2.25 : sous-référente = ses équipes ; les autres référentes voient toutes les équipes
  EQ_BPLAN_EMAILS = sess.role === 'maitre' || (sess.poles || []).indexOf('Bénévoles') >= 0;   // les emails des bénévoles : organisatrices principales et référente des bénévoles seulement
  if (EQ_OPS_SOUSREF.indexOf(op) >= 0) return eqVerrouille_(function () { return eqSousRef_(op, data); });
  if (EQ_OPS_BPLAN.indexOf(op) >= 0) {
    if (!optionActive_('planning_benevoles')) return { ok: false, error: 'Le module Planning des bénévoles n’est pas activé pour ce Portail.' };
    if (op === 'bplan_lire') return bplanVue_();
    if (op === 'bplan_creneau_ecrire') return eqVerrouille_(function () { return bplanCreneauEcrire_(data); });
    if (op === 'bplan_creneau_supprimer') return eqVerrouille_(function () { return bplanCreneauSupprimer_(clean_(data.id)); });
    if (op === 'bplan_affecter') return eqVerrouille_(function () { return bplanAffecter_(data); });
    if (op === 'bplan_envoyer') return eqVerrouille_(function () { return bplanEnvoyer_(data); });
  }
  // m2.6 : module Programme coupé : ses opérations sont refusées par le serveur (cacher les boutons ne suffit pas)
  if (EQ_OPS_PROGRAMME.indexOf(op) >= 0 && !optionActive_('programme')) return { ok: false, error: 'Le module Programme n’est pas activé pour ce Portail.' };
  if (op === 'planning_lire') return progPlanningVue_();
  if (op === 'lieux_lire') return progLieuxVue_();
  if (op === 'creneau_ecrire') return eqVerrouille_(function () { return progCreneauEcrire_(data); });
  if (op === 'creneau_supprimer') return eqVerrouille_(function () { return progSupprimer_(ONGLET_PLANNING, PLANNING_ENTETES, clean_(data.id), progPlanningVue_); });
  if (op === 'lieu_ecrire') return eqVerrouille_(function () { return progLieuEcrire_(data); });
  if (op === 'lieu_supprimer') return eqVerrouille_(function () { return progLieuSupprimer_(clean_(data.id)); });
  if (op === 'info_ecrire') return eqVerrouille_(function () { return progInfoEcrire_(data); });
  if (op === 'info_supprimer') return eqVerrouille_(function () { return progSupprimer_(ONGLET_INFOS, INFOS_ENTETES, clean_(data.id), progLieuxVue_); });
  if (op === 'contact_ecrire') return eqVerrouille_(function () { return progContactEcrire_(data); });
  if (op === 'contact_supprimer') return eqVerrouille_(function () { return progSupprimer_(ONGLET_CONTACTS, CONTACTS_ENTETES, clean_(data.id), progLieuxVue_); });
  if (op === 'programme_publier') return eqVerrouille_(function () { return progPublier_(); });
  if (op === 'invitations_lister') return invitationsLister_(clean_(data.source));
  if (op === 'invitations_envoyer') return eqVerrouille_(function () { return invitationsEnvoyer_(clean_(data.source), data.ids); });
  if (op === 'quota_lire') return { ok: true, quota: quotaEmails_() };
  if (op === 'list') return eqFiltrerListe_(sess, cacheLire_('liste', 30, eqListe_));   // m2.32 : 30 s, vidé à chaque changement
  if (op === 'detail') return eqDetail_(clean_(data.id));
  if (op === 'fichier_ouvrir') return eqFichierOuvrir_(data);
  if (op === 'fiche_pdf') return eqFichePdf_(data.fiche, data.dossier);
  if (op === 'accueil_modifier') return eqVerrouille_(function () { return eqAccueilModifier_(clean_(data.id), data.accueil); });
  if (op === 'repas_liste') return eqRepasListe_(sess);   // m2.64 : la liste des repas pour la cuisine
  if (op === 'dossier_contenu') return eqDossierContenu_(clean_(data.id));   // m2.54
  if (op === 'type_atelier_changer') return eqVerrouille_(function () { return eqTypeAtelierChanger_(clean_(data.id), clean_(data.type)); });   // m2.65
  if (op === 'langue_emails') {   // m2.63 : la référente choisit la langue des emails d'une personne (au départ : celle du formulaire)
    const idL = clean_(data.id), lg = clean_(data.langue);
    if (!eqIdValide_(idL) || ['fr', 'en'].indexOf(lg) < 0) return { ok: false, error: 'Langue inconnue.' };
    langueRetenir_(idL, lg, lg === 'fr');
    return { ok: true, langue_emails: langueDe_(idL) };
  }
  if (op === 'dossier_modifier') return eqDossierModifier_(clean_(data.id), data);
  if (op === 'pdf_refaire') return eqVerrouille_(function () { return eqPdfRefaire_(clean_(data.id)); });
  if (op === 'profil_corbeille') return eqVerrouille_(function () { return eqProfilSupprimer_(clean_(data.id), data.confirmation, { corbeille: true }); });
  if (op === 'invitation_lire') return eqInvitationLire_();   // m2.14
  if (op === 'invitation_regler') return eqVerrouille_(function () { return eqInvitationRegler_(data); });
  if (op === 'benevole_marquer') return eqVerrouille_(function () { return eqBenevoleMarquer_(clean_(data.id), clean_(data.marque)); });   // m2.13
  if (op === 'benevole_pole_definitif') return eqVerrouille_(function () { return eqPoleDefinitif_(clean_(data.id), data.pole); });
  if (op === 'personne_ajouter') return eqVerrouille_(function () { return eqPersonneAjouter_(data); });
  if (op === 'personne_email_apercu') return eqPersonneEmailApercu_(data);
  if (op === 'passerelle_liste') return eqPasserelleListe_(sess, data.frais === true);
  if (op === 'entraide_liste') return eqEntraideListe_(sess);   // m2.53
  if (op === 'entraide_masquer') return eqEntraideMasquer_(data);   // m2.53
  if (op === 'passerelle_listes') return eqPasserelleListes_();   // m2.50 : listes dorée et noire de l'autre festival   // m2.46 : reprendre des personnes d'un autre festival   // m2.21 : l'email « Ta place est confirmée » montré avant l'ajout
  if (op === 'contrat_envoyer') return eqVerrouille_(function () { return eqContratEnvoyer_(clean_(data.id)); });
  if (op === 'pole_changer') return eqVerrouille_(function () { return eqDossierRecu_(clean_(data.id)) ? eqChangerPoleParticipant_(sess, clean_(data.id), clean_(data.pole), data.confirmer === true, data.preparer_email !== false) : eqChangerPole_(sess, clean_(data.id), clean_(data.pole)); });   // m2.37 ; m2.73 : participants aussi
  if (op === 'status') return eqVerrouille_(function () { return eqStatut_(clean_(data.id), clean_(data.piste), clean_(data.valeur)); });
  if (op === 'list_participants') return eqFiltrerListe_(sess, eqListeParticipants_());
  if (op === 'list_inscriptions') return eqFiltrerListe_(sess, eqInscriptions_());   // m2.6 : candidatures et participants dans une seule liste
  if (op === 'detail_participant') return eqDetailParticipant_(clean_(data.id), clean_(data.tab));
  if (op === 'contrat_signe_ajouter') return eqVerrouille_(function () { return eqContratSigneAjouter_(clean_(data.id), clean_(data.tab), data.contenu); });
  if (op === 'document_ajouter') return eqVerrouille_(function () { return eqDocumentAjouter_(clean_(data.id), clean_(data.tab), clean_(data.doc), data.contenu); });   // m2.8
  if (op === 'list_benevoles') return eqFiltrerBenevoles_(sess, eqListeBenevoles_());
  if (op === 'detail_benevole') return eqDetailBenevole_(clean_(data.id));
  if (op === 'benevole_contrat_relancer') return eqVerrouille_(function () { return benevoleContratRelancer_(clean_(data.id)); });
  if (op === 'intervention_decider') return eqVerrouille_(function () { return eqInterventionDecider_(clean_(data.id), data.num, clean_(data.valeur)); });
  if (op === 'stats') return eqStatsPour_(sess);
  if (op === 'stats_detail') return eqStatsDetail_(!!data.frais);
  if (op === 'creer_suivi') return eqVerrouille_(function () { return eqCreerSuivi_(clean_(data.genre), clean_(data.id), clean_(data.tab)); });
  if (op === 'photos_list') return eqPhotosListe_(clean_(data.id), clean_(data.type), clean_(data.tab));
  if (op === 'photo') return eqPhoto_(clean_(data.id), clean_(data.fid), false, clean_(data.type), clean_(data.tab));
  if (op === 'photo_hd') return eqPhoto_(clean_(data.id), clean_(data.fid), true, clean_(data.type), clean_(data.tab));
  if (op === 'send_email') return eqVerrouilleSouple_(function (verrou) { return eqEnvoyer_(clean_(data.id), data.edit, clean_(data.envoi_id), verrou); });
 if (op === 'relances_apercu') {   // m2.15 : « Voir qui recevra la prochaine relance » (organisatrice principale)
   const d = relanceDossierCibles_(), b = rappelBenevolesCibles_();
   return { ok: true, dossier: { active: d.active, limite: d.limite, jours: d.jours, jour_envoi: d.jour_envoi, erreur: d.erreur, mode: d.mode, personnes: d.personnes.slice(0, 200) },
     benevoles: { active: b.active, jour: b.jour, erreur: b.erreur, mode: b.mode, personnes: b.personnes.map(function (p) { return { id: p.id, prenom: p.prenom, nom: p.nom, nb: p.creneaux.length }; }) } };
 }
 if (op === 'send_libre') return eqVerrouille_(function () { return eqEnvoyerLibre_(clean_(data.id), data.objet, data.corps, Number(data.groupe) || 0); });
  if (op === 'reglages_lire') return eqReglagesPour_(sess);
  if (op === 'reglages_ecrire') return eqPourSess_(sess, eqVerrouille_(function () { const r = eqAvecRelance_(eqReglagesEcrire_(data.valeurs)); if (r && r.ok) r.ouvertures_raisons = eqRaisonsGlobales_(); return r; }));
  if (op === 'email_exemple') return eqEmailExemple_(clean_(data.pole), clean_(data.cle));   // m2.8
  if (op === 'email_test_moi') return eqEmailTestMoi_(clean_(data.pole), clean_(data.cle), clean_(data.vers));
  if (op === 'pole_verifier') return eqPoleVerifier_(clean_(data.pole));
  if (op === 'emails_manques') return eqEmailsManques_(sess);   // m2.10
  if (op === 'questions_lire') return { ok: true, pole: clean_(data.pole), liste: questionsToutes_()[clean_(data.pole)] || null, types: QUESTIONS_TYPES };
  if (op === 'questions_ecrire') return eqVerrouille_(function () { return questionsEcrire_(clean_(data.pole), data.liste === null ? null : data.liste); });
  if (op === 'pole_ecrire') return eqPourSess_(sess, eqVerrouille_(function () { const r = eqAvecRelance_(eqEcrirePole_(clean_(data.nom), data.champs)); if (r && r.ok) r.pole_raison = eqRaisonPoleNom_(clean_(data.nom)); return r; }));
  if (op === 'email_reessayer') return eqVerrouille_(function () { return eqReessayerEmail_(clean_(data.id)); });
  if (op === 'remplir_lien') return eqRemplirLien_(clean_(data.id));   // m2.7
  if (op === 'email_ignorer') return eqVerrouille_(function () { return eqEmailIgnorer_(clean_(data.id)); });   // m2.7
  if (op === 'valeurs_validees_apercu') return eqValeursValideesApercu_();
  if (op === 'valeurs_validees_appliquer') return eqVerrouille_(function () { return eqAvecRelance_(eqValeursValideesAppliquer_()); });
  if (op === 'texte_ecrire') return eqPourSess_(sess, eqVerrouille_(function () { return data.pole ? eqEcrireTextePole_(clean_(data.pole), clean_(data.cle), data.objet, data.corps, !!data.remettre) : eqEcrireTexte_(clean_(data.cle), data.objet, data.corps, !!data.remettre); }));
  if (op === 'donnees_ecrire') return eqVerrouille_(function () { return eqEcrireDonnees_(data.texte); });
  if (op === 'contrat_personne_televerser') return eqVerrouille_(function () { return eqContratPersonneTeleverser_(clean_(data.id), data.nom, data.contenu); });
  if (op === 'contrat_personne_retirer') return eqVerrouille_(function () { return eqContratPersonneRetirer_(clean_(data.id)); });
  // m2.28 (Holly, 9 déc) : un seul mot de passe. L'accès de l'administratrice (mot de passe commun, « Orga ») ouvre l'Administration sans second mot de passe.
  if (op === 'admin_login' && sess.id === 'commun') return eqAdminOuvrirParAcces_();
  if (op === 'admin_login') return eqAdminLogin_(String(data.password || ''));
  const OPS_ADMIN = EQ_OPS_ADMIN;
  if (OPS_ADMIN.indexOf(op) >= 0) {
    if (op === 'iban_lire' && sess.role === 'maitre' && sess.id !== 'commun') return eqIbanLire_(clean_(data.id), sess.nom);   // organisatrice principale (compte nommé) : IBAN sans le mot de passe administrateur. Jamais avec le mot de passe commun.
    if (!eqAdminValide_(clean_(data.admin_token))) return { ok: false, admin: false, error: "L'accès administrateur a expiré. Entre à nouveau ton mot de passe administrateur." };
    if (op === 'admin_lire') return eqAdminLire_();
    if (op === 'sauvegardes_lire') return eqSauvegardesLire_();
    if (op === 'iban_lire') return eqIbanLire_(clean_(data.id));
    if (op === 'comptes_lire') return eqComptesAdminLire_();
    if (op === 'compte_creer') return eqVerrouille_(function () { return eqCompteCreer_(data.nom, clean_(data.role), data.poles, data.email, data.equipes); });
    if (op === 'compte_modifier') return eqVerrouille_(function () { return eqCompteModifier_(clean_(data.id), data.nom, clean_(data.role), data.poles, data.email, data.equipes); });
  if (op === 'compte_inviter') return eqVerrouille_(function () { return eqCompteInviter_(clean_(data.id)); });
    if (op === 'compte_reinitialiser') return eqVerrouille_(function () { return eqCompteReinitialiser_(clean_(data.id)); });
    if (op === 'compte_supprimer') return eqVerrouille_(function () { return eqCompteSupprimer_(clean_(data.id)); });
    if (op === 'corbeille_lire') return eqCorbeilleLire_();
    if (op === 'profil_restaurer') return eqVerrouille_(function () { return eqProfilRestaurer_(clean_(data.id)); });
    if (op === 'profil_supprimer') return eqVerrouille_(function () { return eqProfilSupprimer_(clean_(data.id), data.confirmation); });
    if (op === 'sauvegarde_detail') return eqSauvegardeDetail_(clean_(data.id));
    if (op === 'sauvegarde_faire') return eqVerrouille_(function () { return eqSauvegardeFaire_(); });
    if (op === 'sauvegarde_restaurer') return eqVerrouille_(function () { return eqSauvegardeRestaurer_(clean_(data.id), data.confirmation, !!data.avec_reglages); });
    if (op === 'sauvegarde_supprimer') return eqVerrouille_(function () { return eqSauvegardeSupprimer_(clean_(data.id)); });
    if (op === 'sauvegarde_auto') return eqVerrouille_(function () { return eqSauvegardeAuto_(!!data.actif); });
    if (op === 'expediteur_lire') return eqExpediteurLire_();
    if (op === 'expediteur_ecrire') return eqVerrouille_(function () { return eqExpediteurEcrire_(clean_(data.adresse)); });
    if (op === 'expediteur_tester') return eqExpediteurTester_(clean_(data.vers));
    if (op === 'options_lire') return { ok: true, options: optionsEtat_() };
    if (op === 'demo_etat') return demoEtat_();
    if (op === 'demo_creer') return eqVerrouille_(function () { return demoCreer_(); });
    // m2.8 : importer un festival, exporter les réglages, clôturer l'édition, effacer les données personnelles
    if (op === 'reglages_exporter') return { ok: true, reglages: impInstantane_(classeur_(), 'ce Portail') };
    if (op === 'import_apercu') return impApercu_(data);
    if (op === 'import_appliquer') return eqVerrouille_(function () { return impAppliquer_(data); });
    if (op === 'import_annuler') return eqVerrouille_(function () { return impAnnuler_(data.confirmation); });
    if (op === 'edition_cloturer') return eqVerrouille_(function () { return eqEditionCloturer_(data.confirmation); });
    if (op === 'donnees_effacer_apercu') return eqDonneesEffacerApercu_();
    if (op === 'donnees_effacer') return eqVerrouille_(function () { return eqDonneesEffacer_(data.confirmation); });
    if (op === 'demo_supprimer') return eqVerrouille_(function () { return demoSupprimer_(); });
    if (op === 'options_ecrire') return eqVerrouille_(function () { return eqOptionEcrire_(clean_(data.cle), !!data.actif); });
    if (op === 'licence_lire') return { ok: true, licence: licenceEtat_() };
    if (op === 'licence_ecrire') return eqVerrouille_(function () { return eqLicenceEcrire_(data); });
    if (op === 'edition_creer') return eqVerrouille_(function () { return eqEditionCreer_(data.nom); });
    if (op === 'edition_statut') return eqVerrouille_(function () { return eqEditionStatut_(clean_(data.id), clean_(data.statut)); });
    if (op === 'nouvelle_edition_apercu') return eqNouvelleEditionApercu_();
    if (op === 'nouvelle_edition') return eqVerrouille_(function () { return eqNouvelleEdition_(data.confirmation, data.edition); });
    return eqVerrouille_(function () { return eqAdminEcrire_(clean_(data.cle), data.valeur); });
  }
  return { ok: false, error: 'Action inconnue.' };
}


// Candidatures + statuts du Suivi, les plus récentes d'abord.
function eqListe_() {
  const marquesL = eqListesBenevoles_();   // m2.26 : la liste dorée / noire marque toutes les personnes
  const classeur = classeur_();
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const suivi = classeur.getSheetByName(P_TABS.SUIVI);
  const statuts = {};
  if (suivi && suivi.getLastRow() >= 2) {
    suivi.getRange(2, 1, suivi.getLastRow() - 1, SUIVI_HEADERS.length).getValues().forEach(function (v) {
      if (!v[0]) return;
      const l = {};
      SUIVI_HEADERS.forEach(function (h, k) { l[h] = v[k]; });
      statuts[l.id] = l;
    });
  }
  const enAttente = {};
  emailsEnAttente_().forEach(function (m) { enAttente[m.id] = true; });
  const H = CANDIDATURES_HEADERS;
  const items = [];
  if (cand && cand.getLastRow() >= 2) {
    cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues().forEach(function (v) {
      if (!v[H.indexOf('id')]) return;
      const id = v[H.indexOf('id')];
      const s = statuts[id] || {};
      items.push({
        id: id,
        date: eqDate_(v[H.indexOf('Date')]),
        pole: v[H.indexOf('Pôle')], projet: v[H.indexOf('Projet')], formule: v[H.indexOf('Formule')],
        prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')], email: v[H.indexOf('Email')], telephone: telFr_(v[H.indexOf('Téléphone')]),
        dossier: String(v[H.indexOf('Dossier Drive')] || ''), fiche: String(v[H.indexOf('Fiche')] || ''),
        selection: s['Sélection'] || '', dossier_final: s['Dossier final'] || '', paiement: s['Paiement'] || '', confirmation: s['Confirmation'] || '',
        alerte: String(s['Alerte'] || ''), email_a_envoyer: !!enAttente[id], origine: String(s['Origine'] || ''),
        marque: eqMarquePers_(marquesL, v[H.indexOf('Email')], v[H.indexOf('Prénom')] + ' ' + v[H.indexOf('Nom')], v[H.indexOf('Téléphone')], v[H.indexOf('Pôle')])   // m2.26 (comme MJ v3.105)
      });
    });
  }
  items.reverse();
  return { ok: true, items: items, config: eqConfig_(), version: VERSION };
}

// m2.6 : INSCRIPTIONS. Une ligne par personne (hors bénévoles), de la candidature à la participation confirmée, avec ses 4 pistes
// (Sélection, Dossier final, Paiement, Confirmation, inchangées) et de quoi ouvrir la bonne fiche (candidature ou dossier final).
// Les personnes ajoutées à la main (sans candidature) y sont aussi.
function eqInscriptions_() {
  const liste = eqListe_(), parts = eqListeParticipants_();
  const parSuivi = {};
  (parts.items || []).forEach(function (p) { if (p.suivi_id) parSuivi[p.suivi_id] = p; });
  const vus = {};
  const items = (liste.items || []).map(function (c) {
    vus[c.id] = true;
    const p = parSuivi[c.id];
    return Object.assign({}, c, { candidature: true, participant: p ? { id: p.id, tab: p.tab } : null });
  });
  eqSuiviLignes_().forEach(function (s) {
    const id = String(s.id);
    if (vus[id] || s['Pôle'] === POLE_BENEVOLE || CATEGORIES.indexOf(String(s['Pôle'])) < 0) return;
    vus[id] = true;
    const p = parSuivi[id];
    items.push({ id: id, date: '', pole: String(s['Pôle']), projet: String(s['Projet'] || ''), formule: String(s['Formule'] || ''), prenom: String(s['Prénom'] || ''), nom: String(s['Nom'] || ''), email: String(s['Email'] || ''), telephone: '',
      selection: s['Sélection'] || '', dossier_final: s['Dossier final'] || '', paiement: s['Paiement'] || '', confirmation: s['Confirmation'] || '', alerte: String(s['Alerte'] || ''), email_a_envoyer: false, origine: String(s['Origine'] || ''),
      candidature: false, participant: p ? { id: p.id, tab: p.tab } : null });
  });
  (parts.items || []).forEach(function (p) {   // un dossier final sans ligne de suivi (ancien) : on le montre quand même
    if (p.suivi_id && vus[p.suivi_id]) return;
    items.push({ id: p.suivi_id || p.id, date: '', pole: p.pole, projet: p.nom, formule: '', prenom: '', nom: '', email: '', telephone: '', selection: p.selection || '', dossier_final: p.dossier_final || 'Reçu', paiement: p.paiement || '', confirmation: p.confirmation || '', alerte: '', email_a_envoyer: false, origine: '', candidature: false, participant: { id: p.id, tab: p.tab } });
  });
  const ta = typesAtelier_();   // m2.68 : filtre Découverte / Immersion dans la liste
  return { ok: true, items: items, config: liste.config, version: VERSION, types_atelier: ta.actif ? { nom1: ta.nom1, nom2: ta.nom2 } : null };
}

// Réglages du Portail : logo, grande image, nom de l'édition, dossier Drive principal.
// Une image est soit une adresse https, soit un nom de fichier du dépôt (ex. logo.png).
function eqImageSure_(valeur) {
  const v = String(valeur || '').trim();
  if (/^https:\/\/[^\s"'<>()]+$/i.test(v)) return v;
  if (/^[\w.\-\/]+\.(png|jpe?g|webp|svg|gif)$/i.test(v)) return v;
  return '';
}

// ---- Habillage : ce que les pages et les emails utilisent. Option « personnalisation » coupée : couleurs et noms du Portail Festival.
const HABILLAGE_DEFAUT = { principale: '#6B2C91', secondaire: '#0A7A8F', accent: '#E0A93B' };
function couleurSure_(v, defaut) { v = String(v || '').trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : defaut; }
function habillage_(r) {
  r = r || lireReglages_();
  const perso = optionActive_('personnalisation');
  const nomEdition = String(r.edition || FESTIVAL);
  return {
    perso: perso,
    couleurs: {
      principale: perso ? couleurSure_(r.couleur_principale, HABILLAGE_DEFAUT.principale) : HABILLAGE_DEFAUT.principale,
      secondaire: perso ? couleurSure_(r.couleur_secondaire, HABILLAGE_DEFAUT.secondaire) : HABILLAGE_DEFAUT.secondaire,
      accent: perso ? couleurSure_(r.couleur_accent, HABILLAGE_DEFAUT.accent) : HABILLAGE_DEFAUT.accent
    },
    logo: perso ? eqImageSure_(r.logo_portail) : '',
    image: perso ? eqImageSure_(r.image_accueil) : '',
    nom_festival: String(FESTIVAL),
    nom_edition: nomEdition,
    nom_app: (perso && String(r.nom_app || '').trim()) || nomEdition,
    ligne_festival: String(r.ligne_festival || '').trim()   // m2.15 : dates, lieu… sous le logo du formulaire
  };
}

function eqConfig_() {
  const r = lireReglages_();
  return {
    habillage: habillage_(r), noms_affiches: nomsAffiches_(),
    logo: optionActive_('personnalisation') ? eqImageSure_(r.logo_portail) : '',
    image: optionActive_('personnalisation') ? eqImageSure_(r.image_accueil) : '',
    options: (function () { const o = optionsActives_(); if (demoPubliqueActive_()) Object.keys(o).forEach(function (k) { o[k] = true; }); return o; })(),   // m2.76 : la démo montre tous les modules
    repas: (function () { try { return !!repasConfig_(); } catch (e) { return false; } })(),   // m2.76 : le menu « Repas » vient avec la liste (plus seulement depuis l'écran de connexion)
    entraide: (function () { try { return entraideOuverte_(); } catch (e) { return false; } })(),
    sans_formulaires: sansFormulaires_(r),   // m2.33
    licence: (function () { const l = licenceEtat_(); return { pause: l.pause }; })(),
    premier_jour: dateIso_(r.premier_jour),   // m2.6 : le compte à rebours du menu
    edition: String(r.edition || FESTIVAL),
    mode: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST',
    drive: 'https://drive.google.com/drive/folders/' + edition_().folderId,
    fermetures: eqFermetures_(r),
    dossier_images: /^https:\/\/[^\s"'<>]+$/i.test(String(r.lien_dossier_images || '').trim()) ? String(r.lien_dossier_images).trim() : ''
  };
}

// Date lisible : 09/10/2026 15:26 (Google Sheets renvoie un objet Date, pas du texte).
function eqDate_(valeur) {
  if (!valeur) return '';
  if (typeof valeur.getTime === 'function') return Utilities.formatDate(valeur, 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const s = String(valeur);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] : s;
}


// =====================================================================
// FICHE D'UNE CANDIDATURE : détail, changement de statut, envoi d'email
// Le mode TEST/REEL se lit ici, il ne se change jamais depuis le Portail.
// =====================================================================
// Questions déjà affichées ailleurs (titre, bloc Contact) : inutile de les répéter dans les réponses.
const EQ_DOUBLON = /^(Nom du projet|Ton prénom|Ton nom de famille|Ton email|Ton téléphone|As-tu déjà participé|Quelle\(s\) année\(s\))/;
const EQ_PISTES = ['Sélection', 'Dossier final', 'Paiement', 'Confirmation'];
const EQ_LIBELLES_EMAIL = {
  recue: 'Accusé de réception', acceptee: 'Candidature acceptée', attente: "Liste d'attente",
  refusee: 'Candidature refusée', final_recu: 'Dossier final reçu', confirmee: 'Participation confirmée', libre: 'Email libre', complement_pole: 'Changement de pôle : à compléter'   // m2.73
};

function eqVerrouille_(travail) {
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(30000)) return { ok: false, error: 'Un autre changement est en cours. Réessaie dans un instant.' };
  try { return travail(); } finally { cacheInvalider_(); verrou.releaseLock(); }   // m2.32 : toute écriture vide le cache
}

// Comme eqVerrouille_, mais le travail peut LÂCHER le verrou pendant sa partie lente (envoi d'un email avec pièce jointe), puis le reprendre pour écrire le résultat.
function eqVerrouilleSouple_(travail) {
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(30000)) return { ok: false, error: 'Un autre changement est en cours. Réessaie dans un instant.' };
  let tenu = true;
  const ctrl = {
    liberer: function () { if (tenu) { verrou.releaseLock(); tenu = false; } },
    reprendre: function () { if (!tenu) { tenu = !!verrou.tryLock(30000); if (!tenu) Logger.log('Verrou non repris : le résultat de l\'envoi est écrit quand même.'); } }
  };
  try { return travail(ctrl); } finally { cacheInvalider_(); if (tenu) verrou.releaseLock(); }   // m2.32
}

function eqIdValide_(id) { return /^[a-zA-Z0-9-]{8,100}$/.test(id || ''); }

function eqCandidature_(id) {
  const cand = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  if (!cand || cand.getLastRow() < 2) return null;
  const H = CANDIDATURES_HEADERS;
  const largeur = Math.max(cand.getLastColumn(), H.length);
  const entetes = cand.getRange(1, 1, 1, largeur).getValues()[0];
  const lignes = cand.getRange(2, 1, cand.getLastRow() - 1, largeur).getValues();
  for (let i = 0; i < lignes.length; i++) {
    const v = lignes[i];
    if (v[H.indexOf('id')] !== id) continue;
    const texte = String(v[H.indexOf('Réponses')] || '');
    // Une colonne par question : on les remet dans l'ordre du formulaire (celui du texte de secours).
    const champs = [];
    for (let k = H.length; k < largeur; k++) {
      const valeur = String(v[k] == null ? '' : v[k]).trim();
      if (entetes[k] && valeur !== '' && !EQ_DOUBLON.test(String(entetes[k]))) champs.push({ label: String(entetes[k]), value: valeur });
    }
    champs.sort(function (a, b) {
      const ia = texte.indexOf(a.label + ' : '), ib = texte.indexOf(b.label + ' : ');
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    });
    return {
      id: id, date: eqDate_(v[H.indexOf('Date')]), pole: v[H.indexOf('Pôle')], projet: v[H.indexOf('Projet')], formule: v[H.indexOf('Formule')],
      prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')], email: v[H.indexOf('Email')], telephone: telFr_(v[H.indexOf('Téléphone')]),
      passe: String(v[H.indexOf('Déjà participé')] || ''), dossier: String(v[H.indexOf('Dossier Drive')] || ''), fiche: String(v[H.indexOf('Fiche')] || ''),
      champs: champs, reponses: texte
    };
  }
  return null;
}

// Photos : on charge d'abord la liste (rapide), puis chaque photo à part, pour les afficher au fur et à mesure.
// Les petites copies restent 6 h en mémoire : la 2e ouverture est instantanée.
// type : 'candidature' (par défaut), 'participant' (dossier final) ou 'benevole' (portrait).
function eqDossierUrl_(id, type, tab) {
  if (type === 'benevole') {
    const b = eqLireOnglet_('Bénévoles').filter(function (o) { return String(o.submission_id) === id; })[0];
    return b ? String(b.drive_folder || '') : '';
  }
  if (type === 'participant') {
    if (eqOngletsParticipants_().indexOf(tab) < 0) return '';
    const p = eqLireOnglet_(tab).filter(function (o) { return String(o.submission_id) === id; })[0];
    return p ? String(p.drive_folder || '') : '';
  }
  const c = eqCandidature_(id);
  return c ? String(c.dossier || '') : '';
}

function eqFichiersImages_(dossier, motif) {
  const sortie = [];
  const it = dossier.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (motif.test(f.getName())) sortie.push(f);
  }
  sortie.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  return sortie;
}

function eqSousDossier_(dossier, nom) {
  const it = dossier.getFoldersByName(nom);
  return it.hasNext() ? it.next() : null;
}

function eqPhotosListe_(id, type, tab) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  type = type === 'benevole' || type === 'participant' ? type : 'candidature';
  const cache = CacheService.getScriptCache();
  const memo = cache.get('eq_phl_' + id);
  if (memo) return { ok: true, photos: JSON.parse(memo) };
  const url = eqDossierUrl_(id, type, tab);
  if (!url) return { ok: false, error: 'Dossier introuvable.' };
  const photos = [];
  try {
    const m = url.match(/folders\/([-\w]{20,})/);
    if (m) {
      const racine = DriveApp.getFolderById(m[1]);
      let fichiers = [];
      if (type === 'benevole') {
        fichiers = eqFichiersImages_(racine, /-portrait\.jpe?g$/i);
      } else if (type === 'participant') {
        const dossierPhotos = eqSousDossier_(dossierMediasDe_(racine), 'Photos');   // m2.5 : photos dans le dossier Médias
        if (dossierPhotos) {
          fichiers = eqFichiersImages_(dossierPhotos, /\.(jpe?g|png|webp)$/i);
          const galerie = eqSousDossier_(dossierPhotos, 'Galerie');
          if (galerie) fichiers = fichiers.concat(eqFichiersImages_(galerie, /\.(jpe?g|png|webp)$/i));
        }
      } else {
        fichiers = eqFichiersImages_(racine, /^photo-\d+\.jpg$/);
      }
      fichiers.slice(0, 12).forEach(function (f) { photos.push({ fid: f.getId(), url: 'https://drive.google.com/file/d/' + f.getId() + '/view' }); });
    }
  } catch (err) {
    console.log('Photos non listées : ' + (err && err.message ? err.message : err));
  }
  if (photos.length) cache.put('eq_phl_' + id, JSON.stringify(photos), 3600);
  return { ok: true, photos: photos };
}

// hd = true : la grande image de la fiche. On envoie la vraie photo si elle n'est pas trop lourde, sinon la petite copie.
function eqPhoto_(id, fid, hd, type, tab) {
  if (!eqIdValide_(id) || !/^[-\w]{20,}$/.test(fid || '')) return { ok: false, error: 'Photo inconnue.' };
  const liste = eqPhotosListe_(id, type, tab);
  if (!liste.ok || !liste.photos.some(function (p) { return p.fid === fid; })) return { ok: false, error: 'Photo inconnue.' };
  const cache = CacheService.getScriptCache();
  if (hd) {
    try {
      const grand = DriveApp.getFileById(fid).getBlob();
      const octets = grand.getBytes();
      if (octets.length <= 1200000) return { ok: true, src: 'data:' + (grand.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(octets), hd: true };
    } catch (errHd) { /* on retombe sur la petite copie */ }
  }
  const memo = cache.get('eq_ph_' + fid);
  if (memo) return { ok: true, src: memo };
  try {
    const f = DriveApp.getFileById(fid);
    const blob = f.getThumbnail() || f.getBlob();
    const src = 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes());
    if (src.length < 95000) cache.put('eq_ph_' + fid, src, 21600);
    return { ok: true, src: src };
  } catch (err) {
    return { ok: false, error: 'Photo illisible.' };
  }
}

function eqStatuts_(ligne) {
  const s = {};
  EQ_PISTES.forEach(function (p) { s[p] = ligne ? (ligne[p] || '') : ''; });
  if (!s['Sélection']) s['Sélection'] = 'À étudier';
  s.alerte = ligne ? String(ligne['Alerte'] || '') : '';
  s.dernier_email = ligne ? String(ligne['Dernier email'] || '') : '';
  return s;
}

// Email préparé pour cette personne (prêt à partir), avec son destinataire réel dans le mode actuel.
// Un email « impossible » (réglage manquant) est réessayé tout seul quand un réglage est enregistré : plus besoin de remettre le statut à zéro.
function eqAlerteEmailBloque_(ligne) {
  const m = /^Email « ([a-z_]+) » impossible/.exec(String(ligne['Alerte'] || ''));
  return m ? m[1] : '';
}
function eqReessayerLigne_(feuille, numero) {
  const ligne = lireLigneSuivi_(feuille, numero);
  const cle = eqAlerteEmailBloque_(ligne);
  if (!cle) return { ok: false, message: "Aucun email bloqué sur cette ligne." };
  const prepare = preparerEmail_(cle, ligne, false);
  return { ok: prepare.statut !== 'Erreur', message: messagePrepare_(cle, prepare), cle: cle };
}
// m2.7 : « Remplir le dossier à sa place » : le lien personnel de la personne, avec un ticket « par » de 6 heures.
// La règle du pôle est vérifiée avant (eqPermission_) : une référente seulement dans son pôle, l'administrateur partout.
function eqRemplirLien_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Personne inconnue.' };
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: "Cette personne n'a pas de ligne de suivi." };
  if (ligne['Pôle'] === POLE_BENEVOLE) return { ok: false, error: "Les bénévoles n'ont pas de dossier final." };
  if (ligne['Sélection'] !== 'Accepté') return { ok: false, error: "Accepte d'abord la candidature : le dossier final s'ouvre aux personnes acceptées." };
  const base = String(lireReglages_().lien_formulaire_final || '').trim();
  if (!base) return { ok: false, error: "L'adresse du dossier final manque : Mise en route, « Les emails », « Lien du formulaire du dossier final »." };
  const par = EQ_AUTEUR || 'Équipe';
  const url = lienFinalPour_(id, base) + '&par=' + remplirTicketCreer_(id, par);
  eqJournalReglage_(par, 'Remplir à sa place', String(ligne['Projet'] || ligne['Nom'] || id), 'lien ouvert');
  return { ok: true, url: url, recu: ['Reçu', 'Validé'].indexOf(String(ligne['Dossier final'])) >= 0 };
}
// m2.7 : ne pas envoyer l'email prêt (par exemple « dossier final reçu » quand il manque quelque chose). Il reste dans l'historique, « Pas envoyé ».
function eqEmailIgnorer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Personne inconnue.' };
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Ligne introuvable.' };
  annulerPourId_(id, 'Pas envoyé (choix de ' + (EQ_AUTEUR || 'l’équipe') + ')');
  MEMO_EXEC.journal = null;
  return { ok: true, email_pret: null, emails: eqHistorique_(id) };
}
function eqReessayerEmail_(id) {
  const feuille = feuilleSuivi_();
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Ligne introuvable.' };
  const r = eqReessayerLigne_(feuille, ligne._row);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
}
function eqAvecRelance_(resultat) {
  if (!resultat || resultat.ok === false) return resultat;
  try {
    const feuille = feuilleSuivi_();
    if (feuille.getLastRow() < 2) return resultat;
    const iA = SUIVI_HEADERS.indexOf('Alerte');
    const alertes = feuille.getRange(2, iA + 1, feuille.getLastRow() - 1, 1).getValues();
    let debloques = 0, essais = 0;
    for (let k = 0; k < alertes.length && essais < 40; k++) {
      if (!/^Email « [a-z_]+ » impossible/.test(String(alertes[k][0] || ''))) continue;
      essais++;
      if (eqReessayerLigne_(feuille, k + 2).ok) debloques++;
    }
    if (debloques) resultat.emails_debloques = debloques;
  } catch (err) { Logger.log('Nouvel essai des emails bloqués : ' + err.message); }
  return resultat;
}
function eqEmailPret_(id) {
  const prets = emailsEnAttente_().filter(function (e) { return e.id === id; });
  if (!prets.length) return null;
  const cle = prets[prets.length - 1].cle;
  const ligne = trouverSuivi_(id);
  const email = ligne ? construireEmail_(cle, ligne) : { erreur: 'Ligne introuvable dans Suivi.' };
  if (email.erreur) return { cle: cle, libelle: EQ_LIBELLES_EMAIL[cle] || cle, erreur: email.erreur };
  // Email d'acceptation : le contrat personnel de la personne est joint. Sans contrat, l'envoi est bloqué (sauf si le contrat n'est pas obligatoire).
  let pieceJointe = null, bloque = '';
  if ((cle === 'acceptee' || cle === 'benevole_acceptee') && ligne && !/@example\.org$/i.test(String(ligne['Email'] || ''))) {
    const ct = lireContratPersonne_(id);
    if (ct) pieceJointe = ct.nom;
    else if (cle === 'acceptee' && contratObligatoire_()) bloque = "Le contrat de cette personne n'est pas encore ajouté. Ajoute-le dans la carte « Contrat à envoyer », puis envoie l'email.";   // m2.24 (comme MJ v3.99) : les bénévoles sont acceptés avant que leur contrat soit prêt, rien ne bloque
  }
  return {
    cle: cle, libelle: EQ_LIBELLES_EMAIL[cle] || cle, objet: email.options.subject,
    objet_modifiable: email.options.subject.replace(/^\[TEST pour [^\]]*\]\s*/, ''), corps: email.options.body, corps_html: email.options.htmlBody,
    destinataire: email.options.to, reel: email.reel,
    piece_jointe: pieceJointe, bloque: bloque,
    infos: (email.optionnels || []).map(function (k) { return { cle: k, libelle: LIENS_FACULTATIFS[k], ou: k === 'lien_whatsapp' ? 'pole' : 'general', pole: ligne ? String(ligne['Pôle']) : '' }; })
  };
}

// Tous les emails de cette candidature (accusé de réception compris), du plus récent au plus ancien.
// m2.37 (référente Workshops, validé le 10 déc) : CHANGER DE PÔLE. Une candidature déposée dans le mauvais pôle passe dans le bon,
// sans rien refaire : Candidatures, Suivi et dossier Drive suivent. Rien n'est supprimé, aucun email (logistique interne).
// Seulement avant le dossier final (après, la fiche a un onglet de pôle à elle : on écrit à l'organisatrice).
// Qui : l'organisatrice principale, ou une référente du pôle d'origine (elle voit la fiche). Noté dans « Modifications dossier ».
function eqChangerPole_(sess, id, nouveau) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Fiche introuvable.' };
  const cible = eqPoleNom_(nouveau);
  if (!cible || CATEGORIES.indexOf(cible) < 0) return { ok: false, error: 'Pôle inconnu.' };
  const classeur = classeur_();
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES), suivi = classeur.getSheetByName(P_TABS.SUIVI);
  const H = CANDIDATURES_HEADERS;
  let ligneC = -1, valsC = null;
  if (cand && cand.getLastRow() >= 2) cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues().some(function (v, i) { if (String(v[H.indexOf('id')]) === id) { ligneC = i + 2; valsC = v; return true; } return false; });
  if (ligneC < 0) return { ok: false, error: 'Seule une candidature peut changer de pôle (cette fiche n’est pas dans Candidatures).' };
  const ancien = String(valsC[H.indexOf('Pôle')]);
  if (ancien === cible) return { ok: false, error: 'La fiche est déjà dans ce pôle.' };
  const s = trouverSuivi_(id) || {};
  if (String(s['Dossier final'] || '') === 'Reçu' || (TABS[ancien] && existingRow_(classeur, TABS[ancien], id))) return { ok: false, error: 'Le dossier final est déjà reçu : la fiche ne peut plus changer de pôle d’ici. Écris à l’organisatrice.' };
  cand.getRange(ligneC, H.indexOf('Pôle') + 1).setValue(cible);
  if (suivi && suivi.getLastRow() >= 2) {
    const iId = SUIVI_HEADERS.indexOf('id'), iPole = SUIVI_HEADERS.indexOf('Pôle');
    const ids = suivi.getRange(2, iId + 1, suivi.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { suivi.getRange(i + 2, iPole + 1).setValue(cible); break; }
  }
  let noteDrive = '';
  try {   // le dossier Drive passe dans « Candidatures/<nouveau pôle> » (déplacé, jamais copié ni supprimé)
    const url = String(valsC[H.indexOf('Dossier Drive')] || '');
    if (url) { const parent = subfolder_(subfolder_(racineEdition_(), 'Candidatures'), cible.replace(/[\\\/:*?"<>|]/g, '-')); folderFromUrl_(url).moveTo(parent); }
  } catch (err) { noteDrive = ' (dossier Drive non déplacé : ' + err.message + ')'; }
  try {
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), id, cible, String(valsC[H.indexOf('Projet')] || ''), 'Pôle', ancien, cible + noteDrive, sess.nom || (sess.id === 'commun' ? 'Orga' : 'Équipe')]);
  } catch (err) { Logger.log('Changer de pôle : journal : ' + err.message); }
  cacheInvalider_();
  return { ok: true, pole: cible, avant: ancien, note: noteDrive };
}
function eqHistorique_(id) {
  const liste = [];
  journalValeurs_().forEach(function (l) {
    if (l[1] !== id || l[6] === 'Annulé') return;
    let c = null; try { c = l[8] ? JSON.parse(String(l[8])) : null; } catch (err) { c = null; }
    const groupe = c && c.g > 1 ? Number(c.g) : 0;
    // garde : le contenu a été gardé ; sinon, un email envoyé avant la mise à jour (son texte n'existe plus nulle part)
    liste.push({ date: eqDate_(l[0]), libelle: groupe ? 'Email groupé (' + groupe + ' personnes)' : (EQ_LIBELLES_EMAIL[l[4]] || String(l[4])), statut: String(l[6]), mode: String(l[5] || ''), detail: String(l[7] || ''),
      objet: c ? String(c.o || '') : '', texte: c ? String(c.t || '').slice(0, 8000) : '', qui: c ? String(c.q || '') : '', groupe: groupe, garde: !!c });
  });
  return liste.reverse().slice(0, 30);
}

// PDF d'une fiche : le renvoie s'il existe, sinon le crée à la demande (fiches d'avant la copie PDF). La fiche doit se trouver dans le dossier indiqué.
function eqFichePdf_(urlFiche, urlDossier) {
  try {
    const idDoc = idDocDepuisUrl_(urlFiche);
    if (!idDoc) return { ok: false, error: 'Adresse de la fiche non reconnue : ' + String(urlFiche || '(vide)').slice(0, 80) };
    if (!urlDossier) return { ok: false, error: 'Cette personne n’a pas de dossier Drive.' };
    const dossier = folderFromUrl_(urlDossier);
    const source = DriveApp.getFileById(idDoc);
    let dedans = false;
    const parents = source.getParents();
    while (parents.hasNext()) { if (parents.next().getId() === dossier.getId()) dedans = true; }
    if (!dedans) return { ok: false, error: 'Cette fiche ne se trouve pas dans ce dossier.' };
    let url = lienPdfFiche_(urlFiche, urlDossier);
    if (!url) url = exporterFichePdf_(idDoc, dossier);
    return url ? { ok: true, url: url } : { ok: false, error: 'Le PDF n’a pas pu être créé. Réessaie dans un instant.' };
  } catch (err) {
    return { ok: false, error: 'Le PDF n’a pas pu être créé : ' + String(err && err.message ? err.message : err).slice(0, 120) };
  }
}

function eqDetail_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const c = eqCandidature_(id);
  if (!c) return { ok: false, error: 'Candidature introuvable.' };
  const ligne = trouverSuivi_(id);
  c.statuts = eqStatuts_(ligne);
  c.email_pret = eqEmailPret_(id);
  c.emails = eqHistorique_(id);
  c.contrat_joint = eqContratPersonne_(id);
  c.fiche_pdf = lienPdfFiche_(c.fiche, c.dossier);
  c.origine = String((trouverSuivi_(id) || {})['Origine'] || '');
  c.contrat_signe = eqContratSigneDe_(id);
  c.contrat_requis = contratObligatoire_();
  c.marque = eqMarquePers_(eqListesBenevoles_(), c.email, (c.prenom || '') + ' ' + (c.nom || ''), c.telephone, c.pole);   // m2.26
  c.envoi_en_cours = envoiEnCoursPour_(id);   // un envoi commencé et pas fini : { statut: 'En cours' | 'Interrompu', depuis, detail }
  c.suivi_id = ligne ? id : ''; c.langue_emails = ligne ? langueDe_(id) : 'fr'; c.type_atelier = ligne ? eqTypeAtelierInfo_(id) : null;   // m2.66 : langue des emails et type d'atelier aussi sur une candidature
  c.interventions = interventionsDe_(id, c);   // Workshops : une ou deux interventions et leur décision (null pour les autres pôles)
  return { ok: true, detail: c, listes: SUIVI_LISTES, mode: eqConfig_().mode };
}

// Change un statut du Suivi (les emails se préparent comme dans le Sheet, rien ne part).
function eqStatut_(id, piste, valeur) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  if (EQ_PISTES.indexOf(piste) < 0 || (SUIVI_LISTES[piste] || []).indexOf(valeur) < 0) return { ok: false, error: 'Statut inconnu.' };
  const feuille = feuilleSuivi_();
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Cette candidature est absente de Suivi. Menu Portail du Sheet : Créer les lignes Suivi manquantes.' };
  const r = changerStatut_(feuille, ligne._row, piste, valeur);
  const apres = trouverSuivi_(id);
  return { ok: r.ok !== false, message: r.message, statuts: eqStatuts_(apres), email_pret: eqEmailPret_(id), emails: eqHistorique_(id) };
}

// Envoie l'email préparé. En mode TEST il part vers l'adresse de test, jamais vers le candidat.
// edit (facultatif) : { objet, corps, base } = texte modifié pour cet envoi seulement, le modèle ne change pas.
function eqEnvoyer_(id, edit, envoiId, verrou) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  // Identifiant d'envoi : une même demande répétée (clic en double, page qui a expiré puis réessaie) ne renvoie jamais l'email.
  const cache = CacheService.getScriptCache();
  const cleEnvoi = /^[a-zA-Z0-9-]{8,64}$/.test(envoiId || '') ? 'envoi_' + id + '_' + envoiId : '';
  if (cleEnvoi) {
    const memo = cache.get(cleEnvoi);
    if (memo) {
      let o = {}; try { o = JSON.parse(memo); } catch (err) { /* mémo illisible : traité comme absent */ }
      if (o.etat === 'fini' && o.reponse) return Object.assign({}, o.reponse, { deja: true });
      if (o.etat === 'en_cours') return { ok: false, en_cours: true, statut: 'En cours', error: 'Cet envoi est déjà en cours. Ne le relance pas : vérifie dans une minute.' };
    }
  }
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Cette candidature est absente de Suivi.' };
  let surcharge = null;
  if (edit && typeof edit === 'object') {
    const objet = String(edit.objet || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    const corps = String(edit.corps || '').replace(/\r\n/g, '\n').trim().slice(0, 20000);
    if (!objet || !corps) return { ok: false, error: "L'objet et le texte de l'email ne peuvent pas être vides." };
    surcharge = { objet: objet, corps: corps, base: String(edit.base || '') };
  }
  if (cleEnvoi) cache.put(cleEnvoi, JSON.stringify({ etat: 'en_cours' }), 21600);
  let r;
  try { r = envoyerPourLigne_(ligne, surcharge, verrou); }
  catch (err) { if (cleEnvoi) cache.remove(cleEnvoi); throw err; }
  if (!r) { if (cleEnvoi) cache.remove(cleEnvoi); return { ok: false, error: "Aucun email prêt pour cette candidature. Change d'abord un statut." }; }
  const apres = trouverSuivi_(id);
  const rep = { ok: r.statut === 'Envoyé', statut: r.statut, detail: r.detail, error: r.statut === 'Envoyé' ? '' : (r.detail || r.statut), statuts: eqStatuts_(apres), email_pret: eqEmailPret_(id), emails: eqHistorique_(id) };
  if (r.statut === 'En cours' || r.statut === 'Interrompu') { rep.en_cours = true; if (cleEnvoi) cache.remove(cleEnvoi); }
  else if (cleEnvoi) cache.put(cleEnvoi, JSON.stringify({ etat: 'fini', reponse: rep }), 21600);
  return rep;
}


// Email libre : l'objet et le texte sont écrits à la main, la personne est celle de la fiche (jamais une adresse tapée).
// m2.15 : les champs d'un email libre. Le lien du dossier final n'existe pas pour les bénévoles.
function eqChampsLibres_(ligne) {
  const prenom = String(ligne['Prénom'] || String(ligne['Projet'] || '').split(' ')[0] || '').trim();
  if (String(ligne['Pôle']) === POLE_BENEVOLE) return { prenom: prenom, lien_dossier: '', erreur: "{lien_dossier} : les bénévoles n'ont pas de dossier final." };
  const base = String(lireReglages_().lien_formulaire_final || '').trim();
  if (!base || !ligne['id']) return { prenom: prenom, lien_dossier: '', erreur: "{lien_dossier} : le lien du dossier final n'est pas réglé (Mise en route, « Les emails »)." };
  return { prenom: prenom, lien_dossier: lienFinalPour_(ligne['id'], base), erreur: '' };
}
function eqEnvoyerLibre_(id, objet, corps, groupe) {
 if (!eqIdValide_(id)) return { ok: false, error: 'Référence inconnue.' };
 const ligne = trouverSuivi_(id);
 if (!ligne) return { ok: false, error: "Cette personne n'a pas encore de ligne de suivi. Crée le suivi d'abord." };
 const sujet = String(objet || '').replace(/[\r\n]+/g, ' ').trim();
 const texte = String(corps || '').replace(/\r\n/g, '\n').trim();
 if (!sujet || !texte) return { ok: false, error: "L'objet et le texte de l'email ne peuvent pas être vides." };
 if (sujet.length > 200) return { ok: false, error: "L'objet est trop long (200 caractères au maximum)." };
 if (texte.length > 20000) return { ok: false, error: 'Le texte est trop long (20 000 caractères au maximum).' };
 // m2.15 (v3.92) : {prenom} et {lien_dossier} remplacés pour chaque personne (email groupé ou email libre)
 const champs = eqChampsLibres_(ligne);
 if (champs.erreur && /\{lien_dossier\}/.test(sujet + texte)) return { ok: false, error: champs.erreur };
 const remplir = function (t) { return t.replace(/\{prenom\}/g, champs.prenom).replace(/\{lien_dossier\}/g, champs.lien_dossier); };
 const r = envoyerLibre_(ligne, remplir(sujet), remplir(texte), null, groupe > 1 ? Math.min(groupe, 500) : 0);
 return { ok: r.statut === 'Envoyé', statut: r.statut, detail: r.detail, error: r.statut === 'Envoyé' ? '' : (r.detail || 'Envoi impossible.'), emails: eqHistorique_(id) };
}

// =====================================================================
// PARTICIPANTS (dossiers finaux) et BÉNÉVOLES
// Les lignes viennent des onglets de la base ; les statuts, des lignes Suivi.
// Participants : rapprochés de leur candidature par email + projet + pôle.
// Bénévoles : la ligne Suivi porte la même référence d'inscription.
// =====================================================================
// Calculé à l'appel (et non au chargement du fichier) : TABS est défini dans Code.gs, dont l'ordre de chargement n'est pas garanti.
function eqOngletsParticipants_() { return Object.keys(TABS).filter(function (c) { return c !== 'Bénévole'; }).map(function (c) { return TABS[c]; }); }

// Lit un onglet de la base (Artistes, Bénévoles...) : une liste d'objets { clé: valeur }.
function eqLireOnglet_(tab) {
  const feuille = classeur_().getSheetByName(tab);
  if (!feuille || feuille.getLastRow() < 2) return [];
  const colonnes = columnsFor_(tab);
  const largeur = Math.max(feuille.getLastColumn(), colonnes.length);
  const valeurs = feuille.getRange(1, 1, feuille.getLastRow(), largeur).getValues();
  const indices = colonnes.map(function (c) { return valeurs[0].indexOf(c.label); });
  return valeurs.slice(1).map(function (v) {
    const o = {};
    colonnes.forEach(function (c, k) { if (indices[k] >= 0) o[c.key] = v[indices[k]]; });
    return o;
  }).filter(function (o) { return o.submission_id; });
}

function eqSuiviLignes_() {
  const feuille = feuilleSuivi_();
  const lignes = [];
  if (feuille.getLastRow() < 2) return lignes;
  feuille.getRange(2, 1, feuille.getLastRow() - 1, SUIVI_HEADERS.length).getValues().forEach(function (v) {
    if (!v[0]) return;
    const l = {};
    SUIVI_HEADERS.forEach(function (h, k) { l[h] = v[k]; });
    lignes.push(l);
  });
  return lignes;
}

function eqDateTri_(valeur) { const d = dateCellule_(valeur); return d ? d.getTime() : 0; }

function eqListeParticipants_() {
  const marquesP = eqListesBenevoles_();
  const parId = {};
  eqSuiviLignes_().forEach(function (l) { parId[String(l.id)] = l; });
  const enAttente = {};
  emailsEnAttente_().forEach(function (m) { enAttente[m.id] = true; });
  const items = [];
  Object.keys(TABS).forEach(function (categorie) {
    if (categorie === 'Bénévole') return;
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      const pole = String(o.category || categorie);
      const s = parId[String(o.submission_id)] || null;
      items.push({
        id: String(o.submission_id), tab: TABS[categorie], pole: pole, nom: String(o.name || ''),
        sous_titre: String(o.subtitle || o.title_pro || o.artist_type || ''), email: String(o.email || ''),
        marque: eqMarquePers_(marquesP, o.email, o.name || (String(o.first_name || '') + ' ' + String(o.last_name || '')), o.phone, pole),   // m2.26
        date: eqDate_(o.timestamp), _t: eqDateTri_(o.timestamp), dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''),
        suivi_id: s ? String(s.id) : '', sans_suivi: !s, selection: s ? (s['Sélection'] || '') : '', dossier_final: s ? (s['Dossier final'] || '') : '',
        paiement: s ? (s['Paiement'] || '') : '', confirmation: s ? (s['Confirmation'] || '') : '', alerte: s ? String(s['Alerte'] || '') : '',
        email_a_envoyer: !!enAttente[String(o.submission_id)]
      });
    });
  });
  items.sort(function (a, b) { return b._t - a._t; });
  items.forEach(function (i) { delete i._t; });
  return { ok: true, items: items };
}

const EQ_GROUPES = {
  lodging: 'Hébergement', presentation: 'Présentation', members: 'Membres', second: 'Deuxième personne', links: 'Liens',
  artisttech: 'Infos techniques', workshoptech: 'Infos techniques', standtech: 'Infos techniques', technical: 'Infos techniques', seo: 'Pour le site (SEO)'
};
const EQ_ORDRE_GROUPES = ['Hébergement', 'Présentation', 'Membres', 'Deuxième personne', 'Infos techniques', 'Liens', 'Pour le site (SEO)'];
// Déjà montrés ailleurs (titre, contact, boutons) ou purement techniques : pas répétés dans les cartes.
const EQ_EXCLUS = ['category', 'name', 'phone', 'email', 'first_name', 'last_name', 'drive_folder', 'document_url', 'submission_id', 'timestamp', 'consent',
  'featured_image', 'gallery_folder', 'gallery_formats', 'technical_sheet', 'contract_file', 'payment_proof', 'insurance_file', 'volunteer_portrait', 'volunteer_team_1', 'volunteer_team_2', 'volunteer_motivation',
  'accueil_data', 'media_folder'];   // accueil_data : copie machine (JSON) pour le bouton Modifier ; la version lisible est « Accueil et invité »

// Toutes les informations du dossier final, regroupées en cartes (rien d'oublié : on suit les colonnes de l'onglet).
function eqGroupes_(tab, o) {
  const groupes = {};
  const ajouter = function (titre, champ) { (groupes[titre] = groupes[titre] || []).push(champ); };
  const vus = {};
  columnsFor_(tab).forEach(function (c) {
    if (EQ_EXCLUS.indexOf(c.key) >= 0) return;
    const valeur = String(o[c.key] == null ? '' : o[c.key]).trim();
    if (valeur === '') return;
    const titre = EQ_GROUPES[c.group] || 'Autres informations';
    const membre = c.key.match(/^member_(\d)_(name|bio)$/);
    if (membre) {
      if (vus[membre[1]]) return;
      vus[membre[1]] = true;
      const nom = String(o['member_' + membre[1] + '_name'] || '').trim();
      const bio = String(o['member_' + membre[1] + '_bio'] || '').trim();
      if (nom || bio) ajouter('Membres', { cle: 'member_' + membre[1], label: nom || ('Membre ' + membre[1]), value: bio || '-' });
      return;
    }
    ajouter(titre, { cle: c.key, label: c.label, value: valeur, lien: c.group === 'links' });
  });
  return EQ_ORDRE_GROUPES.concat(Object.keys(groupes).filter(function (t) { return EQ_ORDRE_GROUPES.indexOf(t) < 0; }))
    .filter(function (t) { return groupes[t]; }).map(function (t) { return { titre: t, champs: groupes[t] }; });
}

function eqJsonSur_(t) { try { const x = JSON.parse(String(t || '{}')); return x && typeof x === 'object' ? x : {}; } catch (err) { return {}; } }
function eqDetailParticipant_(id, tab) {
  if (!eqIdValide_(id) || eqOngletsParticipants_().indexOf(tab) < 0) return { ok: false, error: 'Participant inconnu.' };
  const o = eqLireOnglet_(tab).filter(function (x) { return String(x.submission_id) === id; })[0];
  if (!o) return { ok: false, error: 'Participant introuvable.' };
  const pole = String(o.category || '');
  const s = trouverSuivi_(id);
  const suiviId = s ? id : '';
  const detail = {
    genre: 'participant', id: id, tab: tab, pole: pole, projet: String(o.name || ''),
    sous_titre: String(o.subtitle || o.title_pro || o.artist_type || ''),
    prenom: String(o.first_name || ''), nom: String(o.last_name || ''), email: String(o.email || ''), telephone: telFr_(o.phone),
    date: eqDate_(o.timestamp), dossier: String(o.drive_folder || ''), medias: String(o.media_folder || ''), fiche: String(o.document_url || ''), fiche_pdf: lienPdfFiche_(o.document_url, o.drive_folder), fiche_technique: String(o.technical_sheet || ''),   // m2.15
    contrat: String(o.contract_file || ''), preuve: String(o.payment_proof || ''), assurance: String(o.insurance_file || ''), assurance_requise: pole !== 'Artiste', hygiene: String(o.hygiene_file || ''), hygiene_note: String(o.hygiene_note || ''), assurance_note: String(o.insurance_note || ''), hygiene_requise: pole === 'Restauration', accueil: String(o.accueil || ''), accueil_requis: pole === 'Artiste' || pole === 'Atelier', iban_possible: IBAN_POLES.indexOf(pole) >= 0, iban_renseigne: IBAN_POLES.indexOf(pole) >= 0 && !!lireIban_(id), payant: String(lirePole_(pole).payant || '').trim().toUpperCase() === 'OUI',
    accueil: String(o.accueil || ''), accueil_data: eqJsonSur_(o.accueil_data), accueil_possible: poleAccueil_(pole),
    groupes: eqGroupes_(tab, o), suivi_id: suiviId, statuts: eqStatuts_(s), langue_emails: suiviId ? langueDe_(suiviId) : 'fr', type_atelier: suiviId ? eqTypeAtelierInfo_(suiviId) : null, lien_participant: suiviId ? (function () { try { return lienFinalPour_(suiviId, lireReglages_().lien_formulaire_final); } catch (e) { return ''; } })() : '',   /* m2.74 (comme MJ v3.121) : « Modifier le dossier » ouvre le lien de la personne */   // m2.63
    email_pret: suiviId ? eqEmailPret_(suiviId) : null, emails: suiviId ? eqHistorique_(suiviId) : []
  };
  return { ok: true, detail: detail, listes: SUIVI_LISTES, mode: eqConfig_().mode };
}

// m2.14 : listes dorée et noire avec le NOM et l'email. Une ligne : « Prénom Nom : email », ou seulement l'email, ou seulement le nom.
// m2.23 : une ligne = un nom, un email et/ou un téléphone, dans n'importe quel ordre (« Prénom Nom : email : 06 12 34 56 78 »).
function eqTelCle_(t) { const d = String(t || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; }
function eqListeLire_(texte) {
  return String(texte || '').split('\n').map(function (l) {
    let x = l.trim(); if (!x) return null;
    let email = '', tel = '';
    const me = /[^\s:<>(),;]+@[^\s:<>(),;]+\.[^\s:<>(),;]+/.exec(x);
    if (me) { email = me[0].toLowerCase(); x = x.replace(me[0], ' '); }
    const mt = /\+?\d[\d .\-\/]{7,}\d/.exec(x);
    if (mt && eqTelCle_(mt[0])) { tel = mt[0].trim(); x = x.replace(mt[0], ' '); }
    const nom = x.replace(/[<>()]/g, ' ').replace(/\s*[:,;]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    return { nom: nom, email: email, tel: tel };
  }).filter(Boolean);
}
function eqListeLigne_(e) { return [e.nom, e.email, e.tel].filter(function (v) { return v; }).join(' : '); }
function eqNomSimple_(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
// La personne est-elle sur la liste ? Par l'email, ou par le téléphone ; ou par le nom quand la ligne n'a ni email ni téléphone.
function eqDansListe_(liste, email, nom, tel) {
  const a = String(email || '').trim().toLowerCase(), n = eqNomSimple_(nom), t = eqTelCle_(tel);
  return liste.some(function (e) {
    const et = eqTelCle_(e.tel);
    return (e.email && a && e.email === a) || (et && t && et === t) || (!e.email && !et && n && eqNomSimple_(e.nom) === n);
  });
}
// m2.26 (comme MJ v3.105) : la même liste dorée / noire marque toutes les personnes (candidatures, participants, bénévoles)
// m2.54 : chaque pôle peut avoir ses propres listes (colonnes « Liste dorée » et « Liste noire » de l'onglet Pôles), réglées par sa référente.
// Une personne d'un pôle est marquée par la liste de son pôle, puis par la liste commune du festival.
function eqMarquePers_(m, email, nom, tel, pole) {
  const p = pole && m.parPole ? m.parPole[normaliserNom_(pole)] : null;
  if (p) { const x = eqMarqueBenevole_(email, p.doree, p.noire, nom, tel); if (x) return x; }
  return eqMarqueBenevole_(email, m.doree, m.noire, nom, tel);
}
// Marque d'un bénévole : liste noire (carré noir) avant liste dorée (étoile), sinon rien.
function eqMarqueBenevole_(email, doree, noire, nom, tel) {
  if (eqDansListe_(noire, email, nom, tel)) return 'noire';
  if (eqDansListe_(doree, email, nom, tel)) return 'doree';
  return '';
}
function eqListesBenevoles_() {
  const r = lireReglages_(), parPole = {};
  try { const tous = lirePolesTous_(); Object.keys(tous).forEach(function (k) { const p = tous[k]; if (String(p.liste_doree || '').trim() || String(p.liste_noire || '').trim()) parPole[k] = { doree: eqListeLire_(p.liste_doree), noire: eqListeLire_(p.liste_noire) }; }); } catch (e) { /* pas d'onglet Pôles */ }
  return { doree: eqListeLire_(r.liste_doree), noire: eqListeLire_(r.liste_noire), parPole: parPole };
}
// « Toute la période » ou « 22/05, 23/05 » : la liste des jours (jj/mm) où la personne est disponible. Vide si rien n'a été indiqué (ancienne candidature).
function eqJoursDispo_(texte) {
  const t = String(texte || '');
  const parts = t.split(' · Chantier : '), fest = /^Chantier : /.test(t) ? '' : parts[0], ch = /^Chantier : /.test(t) ? t.replace(/^Chantier : /, '') : (parts[1] || '');   // m2.6 : journées chantier à la suite
  const liste = /^Toute la période/.test(fest) ? volJoursFestival_().map(function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }) : fest.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^\d{2}\/\d{2}$/.test(x); });
  return liste.concat(ch.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^\d{2}\/\d{2}$/.test(x) && liste.indexOf(x) < 0; }));
}
// Pôle définitif d'un bénévole : écrit dans sa ligne de l'onglet Bénévoles. Vide = pas encore attribué.
function eqPoleDefinitif_(id, pole) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Bénévole inconnu.' };
  const nom = clean_(pole).slice(0, 120);
  const existe = eqLireOnglet_('Bénévoles').some(function (x) { return String(x.submission_id) === id; });
  if (!existe) return { ok: false, error: 'Bénévole introuvable.' };
  updateExisting_(classeur_(), 'Bénévoles', { submission_id: id, volunteer_final_team: nom });
  memoVider_();
  return { ok: true, pole_definitif: nom };
}
function eqListeBenevoles_() {
  const parId = {};
  const marques = eqListesBenevoles_();
  eqSuiviLignes_().forEach(function (l) { parId[String(l.id)] = l; });
  const enAttente = {};
  emailsEnAttente_().forEach(function (m) { enAttente[m.id] = true; });
  const contrats = contratsBenevolesIndex_();
  // m2.79 : combien de créneaux chacun a dans le planning des bénévoles, et le lien de son planning
  const nbCr = {}; try { bplanCreneaux_().forEach(function (c) { (c.benevoles || []).forEach(function (b) { nbCr[b] = (nbCr[b] || 0) + 1; }); }); } catch (e) { /* pas de planning */ }
  const items = eqLireOnglet_('Bénévoles').map(function (o) {
    const id = String(o.submission_id);
    const s = parId[id] || null;
    const motivation = String(o.volunteer_motivation || '');
    return {
      id: id, nom: String(o.name || ''), prenom: String(o.first_name || ''), email: String(o.email || ''), telephone: telFr_(o.phone), date: eqDate_(o.timestamp), _t: eqDateTri_(o.timestamp),
      equipes: [o.volunteer_team_1, o.volunteer_team_2].map(function (t) { return String(t || ''); }).filter(Boolean),
      motivation: motivation.length > 160 ? motivation.slice(0, 160) + '...' : motivation,
      dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''),
      selection: s ? (s['Sélection'] || '') : '', alerte: s ? String(s['Alerte'] || '') : '', email_a_envoyer: !!enAttente[id], sans_suivi: !s, contrat_signe: !!contrats[id],
      marque: eqMarqueBenevole_(o.email, marques.doree, marques.noire, o.name || (String(o.first_name || '') + ' ' + String(o.last_name || '')), o.phone),
      choix1: String(o.volunteer_team_1 || ''), choix2: String(o.volunteer_team_2 || ''), pole_definitif: String(o.volunteer_final_team || ''),
      jours: eqJoursDispo_(o.volunteer_dates), dispo: String(o.volunteer_dates || ''),
      deja_ici: /^Oui, (en tant que bénévole|les deux)/.test(String(o.volunteer_deja_venu || '')), autres_festivals: /^Oui/.test(String(o.volunteer_other_festivals || '')),
      langues: String(o.volunteer_languages || ''), hebergement: String(o.volunteer_lodging || ''), genre_declare: String(o.volunteer_gender || ''),
      nb_creneaux: nbCr[id] || 0,
      lien_planning: (nbCr[id] && s && ['Accepté', 'Confirmé'].indexOf(String(s['Sélection'])) >= 0) ? (function () { try { return lienPlanningBenevole_(id); } catch (e) { return ''; } })() : ''
    };
  });
  items.sort(function (a, b) { return b._t - a._t; });
  items.forEach(function (i) { delete i._t; });
  return { ok: true, mode: String(lireReglages_().mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST', items: items, jours: volJoursFestival_().map(function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }) };   // les jours proposés dans le formulaire (filtre « Disponible le »)
}

// m2.14 : le lien d'invitation (organisatrices principales). Le code n'est jamais dans la page publique : il est dans le lien envoyé.
function eqInvitationLire_() {
  const r = lireReglages_();
  return { ok: true, code: String(r.invitation_code || ''), fin: String(r.invitation_fin || ''), pole_defaut: CATEGORIES.indexOf(String(r.invitation_pole || '')) >= 0 ? String(r.invitation_pole) : 'Artiste' };
}
// data : { nouveau: true } fabrique un code (l'ancien lien ne marche plus) ; { fin: 'AAAA-MM-JJ' | '' } ; { pole_defaut: 'Artiste' } ; { couper: true } arrête le lien.
function eqInvitationRegler_(data) {
  if (data.pole_defaut !== undefined) {
    const p = clean_(data.pole_defaut);
    if (CATEGORIES.indexOf(p) < 0) return { ok: false, error: 'Pôle inconnu.' };
    eqEcrireReglage_('invitation_pole', p);
  }
  if (data.fin !== undefined) {
    const f = clean_(data.fin);
    if (f && !/^\d{4}-\d{2}-\d{2}$/.test(f)) return { ok: false, error: 'Date de fin incorrecte.' };
    eqEcrireReglage_('invitation_fin', f);
  }
  if (data.couper) eqEcrireReglage_('invitation_code', '');
  else if (data.nouveau || !String(lireReglages_().invitation_code || '').trim()) eqEcrireReglage_('invitation_code', Utilities.getUuid().replace(/-/g, '').slice(0, 16));
  memoVider_();
  eqJournalReglage_(EQ_AUTEUR || 'Orga', 'Lien d’invitation', '', data.couper ? 'arrêté' : (data.nouveau ? 'nouveau lien' : 'réglé'));
  return eqInvitationLire_();
}

// m2.13 : mettre un·e bénévole sur la liste dorée (★), la liste noire (■), ou sur aucune, depuis sa fiche.
// Les listes (réglages « liste_doree » et « liste_noire ») : nom, email et/ou téléphone ; la personne passe d'une liste à l'autre, jamais dans les deux.
function eqBenevoleMarquer_(id, marque) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Bénévole inconnu.' };
  if (['', 'doree', 'noire'].indexOf(marque) < 0) return { ok: false, error: 'Liste inconnue.' };
  const o = eqLireOnglet_('Bénévoles').filter(function (x) { return String(x.submission_id) === id; })[0];
  if (!o) return { ok: false, error: 'Bénévole introuvable.' };
  const mail = String(o.email || '').trim().toLowerCase();
  const nom = String(o.name || (String(o.first_name || '') + ' ' + String(o.last_name || ''))).trim();
  const tel = String(o.phone || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) && !nom && !eqTelCle_(tel)) return { ok: false, error: "Cette personne n'a ni nom, ni email, ni téléphone : elle ne peut pas aller sur une liste." };
  const r = lireReglages_();
  // m2.14 : la ligne garde le nom ET l'email (« Prénom Nom : email ») ; la personne est retirée des deux listes avant d'être remise
  const sans = function (v) { return eqListeLire_(v).filter(function (e) { return !eqDansListe_([e], mail, nom, tel); }); };
  const d = sans(r.liste_doree), n = sans(r.liste_noire);
  const moi = { nom: nom, email: /@/.test(mail) ? mail : '', tel: eqTelCle_(tel) ? tel : '' };
  if (marque === 'doree') d.push(moi);
  if (marque === 'noire') n.push(moi);
  eqEcrireReglage_('liste_doree', d.map(eqListeLigne_).join('\n'));
  eqEcrireReglage_('liste_noire', n.map(eqListeLigne_).join('\n'));
  eqJournalReglage_(EQ_AUTEUR || 'Orga', 'Liste des bénévoles', String(o.name || id), marque === 'doree' ? 'liste dorée' : marque === 'noire' ? 'liste noire' : 'aucune liste');
  return { ok: true, marque: marque };
}

function eqDetailBenevole_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Bénévole inconnu.' };
  const o = eqLireOnglet_('Bénévoles').filter(function (x) { return String(x.submission_id) === id; })[0];
  if (!o) return { ok: false, error: 'Bénévole introuvable.' };
  const s = trouverSuivi_(id);
  const detail = {
    genre: 'benevole', id: id, projet: String(o.name || ''), prenom: String(o.first_name || ''), nom: String(o.last_name || ''),
    email: String(o.email || ''), telephone: telFr_(o.phone), date: eqDate_(o.timestamp),
    marque: (function () { const m = eqListesBenevoles_(); return eqMarqueBenevole_(o.email, m.doree, m.noire, o.name || (String(o.first_name || '') + ' ' + String(o.last_name || ''))); })(),
    equipes: [o.volunteer_team_1, o.volunteer_team_2].map(function (t) { return String(t || ''); }).filter(Boolean),
    motivation: String(o.volunteer_motivation || ''), dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''), fiche_pdf: lienPdfFiche_(o.document_url, o.drive_folder),
    pole_definitif: String(o.volunteer_final_team || ''),
    // m2.78 : « Voir son planning » ouvre la page personnelle du bénévole (la même que son lien reçu par email)
    lien_planning: (s && ['Accepté', 'Confirmé'].indexOf(String(s['Sélection'])) >= 0) ? (function () { try { return lienPlanningBenevole_(id); } catch (e) { return ''; } })() : '',
    infos: [['Si pôles complets', o.volunteer_fallback], ['Disponibilités', o.volunteer_dates], ['Hébergement', o.volunteer_lodging], ['Genre', o.volunteer_gender], ['Langues', o.volunteer_languages],
      ['Premiers secours', o.volunteer_first_aid], ['A déjà participé au festival', [o.volunteer_deja_venu, o.volunteer_deja_venu_detail].filter(Boolean).join(' : ')],
      ['Autres festivals', o.volunteer_other_festivals], ['Permis B', o.volunteer_license], ['Véhicule personnel', o.volunteer_vehicle]
    ].filter(function (x) { return String(x[1] || '').trim() !== ''; }).map(function (x) { return [x[0], String(x[1])]; }),
    suivi_id: s ? id : '', statuts: eqStatuts_(s), langue_emails: s ? langueDe_(id) : 'fr', type_atelier: s ? eqTypeAtelierInfo_(id) : null, email_pret: s ? eqEmailPret_(id) : null, emails: s ? eqHistorique_(id) : [],
    contrat_requis: !!s && s['Sélection'] === 'Accepté', contrat_joint: s ? eqContratPersonne_(id) : null, contrat_obligatoire: contratObligatoire_(), contrat_signe: (function () { const c = contratBenevoleRecu_(id); return c ? { date: c.date, url: c.url } : null; })()
  };
  return { ok: true, detail: detail, listes: SUIVI_LISTES, mode: eqConfig_().mode };
}

// Chiffres de l'accueil (comptés sans tout relire : rapide).
function eqStats_() {
  const classeur = classeur_();
  const compter = function (tab) { const f = classeur.getSheetByName(tab); return f && f.getLastRow() > 1 ? f.getLastRow() - 1 : 0; };
  let participants = 0;
  eqOngletsParticipants_().forEach(function (tab) { participants += compter(tab); });
  const parPole = {};
  Object.keys(TABS).forEach(function (categorie) { if (categorie !== 'Bénévole') parPole[categorie] = compter(TABS[categorie]); });
  return { ok: true, participants: participants, participants_par_pole: parPole, benevoles: compter('Bénévoles'), emails_a_envoyer: emailsEnAttente_().length };
}

// Crée à la demande la ligne Suivi d'un bénévole ou d'un participant qui n'en a pas encore (arrivé avant la mise à jour). Aucun email n'est envoyé.
function eqCreerSuivi_(genre, id, tab) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Référence inconnue.' };
  if (trouverSuivi_(id)) return { ok: true, deja: true };
  if (genre === 'benevole') {
    const b = eqLireOnglet_('Bénévoles').filter(function (o) { return String(o.submission_id) === id; })[0];
    if (!b) return { ok: false, error: 'Bénévole introuvable.' };
    ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: b.name, formule: 'Individuel', prenom: b.first_name, nom: b.last_name, email: b.email, notes: b.drive_folder }, false);
    return { ok: true };
  }
  if (genre === 'participant' && eqOngletsParticipants_().indexOf(tab) >= 0) {
    const o = eqLireOnglet_(tab).filter(function (x) { return String(x.submission_id) === id; })[0];
    if (!o) return { ok: false, error: 'Participant introuvable.' };
    ajouterSuiviParticipant_({ id: id, categorie: String(o.category || ''), projet: o.name, prenom: o.first_name, nom: o.last_name, email: o.email, dossier: o.drive_folder }, false);
    return { ok: true };
  }
  return { ok: false, error: 'Type inconnu.' };
}


// =====================================================================
// 12. UTILISATION DU PORTAIL ET STATISTIQUES
// Un seul mot de passe pour toute l'équipe : on compte les connexions et le temps d'utilisation, pas les personnes.
// =====================================================================
const EQ_TAB_ACTIVITE = 'Activité Portail';
const EQ_ACTIVITE_ENTETES = ['Début', 'Dernière activité', 'Temps actif (min)', 'Session'];
const EQ_PAUSE_MAX_MS = 30 * 60 * 1000;      // une pause plus longue n'est pas comptée comme du temps d'utilisation
const EQ_ECRITURE_MS = 5 * 60 * 1000;        // la feuille est mise à jour au plus toutes les 5 minutes par session

function eqFeuilleActivite_() {
  const classeur = classeur_();
  let feuille = classeur.getSheetByName(EQ_TAB_ACTIVITE);
  if (!feuille) {
    feuille = classeur.insertSheet(EQ_TAB_ACTIVITE);
    feuille.getRange(1, 1, 1, EQ_ACTIVITE_ENTETES.length).setValues([EQ_ACTIVITE_ENTETES]);
    feuille.getRange(1, 1, 1, EQ_ACTIVITE_ENTETES.length).setFontWeight('bold');
    feuille.setFrozenRows(1);
  }
  return feuille;
}

function eqJournaliserConnexion_(jeton) {
  try {
    const feuille = eqFeuilleActivite_();
    const maintenant = Date.now();
    feuille.appendRow([new Date(maintenant), new Date(maintenant), 0, String(jeton).substring(0, 8)]);
    const etat = { ligne: feuille.getLastRow(), derniere: maintenant, actif: 0, ecrit: maintenant };
    CacheService.getScriptCache().put('eq_act_' + jeton, JSON.stringify(etat), EQ_SESSION_SECONDES);
  } catch (err) { Logger.log('Journal de connexion : ' + err.message); }
}

// Appelée à chaque action de l'équipe : fait avancer le temps actif de la session, et met la feuille à jour de temps en temps.
function eqToucherSession_(jeton) {
  try {
    const cache = CacheService.getScriptCache();
    const brut = cache.get('eq_act_' + jeton);
    if (!brut) return;
    const etat = JSON.parse(brut);
    const maintenant = Date.now();
    etat.actif += Math.min(Math.max(maintenant - etat.derniere, 0), EQ_PAUSE_MAX_MS);
    etat.derniere = maintenant;
    if (maintenant - etat.ecrit >= EQ_ECRITURE_MS) {
      eqFeuilleActivite_().getRange(etat.ligne, 2, 1, 2).setValues([[new Date(maintenant), Math.round(etat.actif / 60000)]]);
      etat.ecrit = maintenant;
    }
    cache.put('eq_act_' + jeton, JSON.stringify(etat), EQ_SESSION_SECONDES);
  } catch (err) { Logger.log('Suivi de session : ' + err.message); }
}

function eqJourParis_(valeur) {
  const d = valeur instanceof Date ? valeur : new Date(valeur);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, 'Europe/Paris', 'yyyy-MM-dd');
}
function eqDerniersJours_(nombre) {
  const jours = [];
  const base = Date.now();
  for (let i = nombre - 1; i >= 0; i--) jours.push(eqJourParis_(new Date(base - i * 86400000)));
  return jours;
}
function eqCompterParJour_(dates, jours) {
  const compte = {};
  dates.forEach(function (d) { const j = eqJourParis_(d); if (j) compte[j] = (compte[j] || 0) + 1; });
  return jours.map(function (j) { return { jour: j, n: compte[j] || 0 }; });
}
function eqIncrementer_(objet, cle, pas) { if (cle === undefined || cle === null || String(cle).trim() === '') return; objet[cle] = (objet[cle] || 0) + (pas || 1); }

// Chiffres de la page Statistiques. Mis en mémoire 5 minutes (le bouton Actualiser force le recalcul).
function eqStatsDetail_(frais) {
  const cache = CacheService.getScriptCache();
  if (!frais) { const brut = cache.get(cleProp_('eq_stats_detail')); if (brut) { try { return JSON.parse(brut); } catch (err) { /* recalcul */ } } }
  const classeur = classeur_();
  const jours = eqDerniersJours_(30);
  const suiviParId = {};
  eqSuiviLignes_().forEach(function (l) { suiviParId[String(l.id)] = l; });
  const estDemo = function (id) { return String(id).indexOf('demo-') === 0; };
  let demo = 0; Object.keys(suiviParId).forEach(function (id) { if (estDemo(id)) demo++; });

  // ---- candidatures ----
  const cand = { total: 0, par_pole: {}, par_statut: {}, par_jour: [] };
  const feuilleC = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const datesC = [];
  if (feuilleC && feuilleC.getLastRow() > 1) {
    const iDate = CANDIDATURES_HEADERS.indexOf('Date'), iId = CANDIDATURES_HEADERS.indexOf('id'), iPole = CANDIDATURES_HEADERS.indexOf('Pôle');
    feuilleC.getRange(2, 1, feuilleC.getLastRow() - 1, CANDIDATURES_HEADERS.length).getValues().forEach(function (l) {
      if (!l[iId]) return;
      cand.total++; datesC.push(l[iDate]);
      eqIncrementer_(cand.par_pole, l[iPole]);
      const s = suiviParId[String(l[iId])];
      eqIncrementer_(cand.par_statut, s && s['Sélection'] ? s['Sélection'] : 'À étudier');
    });
  }
  cand.par_jour = eqCompterParJour_(datesC, jours);

  // ---- participants (dossiers finaux) ----
  const part = { total: 0, par_pole: {}, contrats: 0, preuves: 0, dossier_final: {}, paiement: {}, confirmation: {} };
  Object.keys(TABS).forEach(function (categorie) {
    if (categorie === 'Bénévole') return;
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      if (!o.submission_id) return;
      part.total++; eqIncrementer_(part.par_pole, categorie);
      if (String(o.contract_file || '').trim()) part.contrats++;
      if (String(o.payment_proof || '').trim()) part.preuves++;
      const s = suiviParId[String(o.submission_id)];
      if (s) { eqIncrementer_(part.dossier_final, s['Dossier final']); eqIncrementer_(part.paiement, s['Paiement']); eqIncrementer_(part.confirmation, s['Confirmation']); }
    });
  });

  // ---- bénévoles ----
  const ben = { total: 0, par_equipe: {}, par_statut: {} };
  eqLireOnglet_('Bénévoles').forEach(function (o) {
    if (!o.submission_id) return;
    ben.total++; eqIncrementer_(ben.par_equipe, o.volunteer_team_1); if (o.volunteer_team_2 && o.volunteer_team_2 !== o.volunteer_team_1) eqIncrementer_(ben.par_equipe, o.volunteer_team_2);
    const s = suiviParId[String(o.submission_id)];
    eqIncrementer_(ben.par_statut, s && s['Sélection'] ? s['Sélection'] : 'À étudier');
  });

  // ---- emails ----
  const mails = { envoyes: 0, envoyes_reel: 0, envoyes_test: 0, erreurs: 0, a_envoyer: 0, par_type: {}, par_jour: [], quota_restant: null };
  const feuilleJ = classeur.getSheetByName(P_TABS.JOURNAL);
  const datesEnvoi = [];
  if (feuilleJ && feuilleJ.getLastRow() > 1) {
    journalAssurerColonnes_(feuilleJ);
    feuilleJ.getRange(2, 1, feuilleJ.getLastRow() - 1, JOURNAL_HEADERS.length).getValues().forEach(function (l) {
      if (!l[1]) return;
      const statut = String(l[6]);
      if (statut === 'Envoyé') { mails.envoyes++; if (String(l[5]) === 'REEL') mails.envoyes_reel++; else mails.envoyes_test++; datesEnvoi.push(l[0]); eqIncrementer_(mails.par_type, l[4]); }
      else if (statut === 'Erreur') mails.erreurs++;
      else if (statut === 'À envoyer') mails.a_envoyer++;
    });
  }
  mails.par_jour = eqCompterParJour_(datesEnvoi, jours);
  try { mails.quota_restant = MailApp.getRemainingDailyQuota(); } catch (err) { mails.quota_restant = null; }

  // ---- utilisation du Portail ----
  const portail = { connexions: 0, connexions_7j: 0, heures_actives: 0, derniere_connexion: '', par_jour: [] };
  const feuilleA = classeur.getSheetByName(EQ_TAB_ACTIVITE);
  if (feuilleA && feuilleA.getLastRow() > 1) {
    const lignes = feuilleA.getRange(2, 1, feuilleA.getLastRow() - 1, EQ_ACTIVITE_ENTETES.length).getValues().filter(function (l) { return l[0]; });
    const sept = jours.slice(-7);
    let minutes = 0, derniere = 0;
    lignes.forEach(function (l) {
      portail.connexions++;
      if (sept.indexOf(eqJourParis_(l[0])) >= 0) portail.connexions_7j++;
      minutes += Number(l[2]) || 0;
      const t = new Date(l[0]).getTime(); if (t > derniere) derniere = t;
    });
    portail.heures_actives = Math.round(minutes / 6) / 10;
    portail.derniere_connexion = derniere ? Utilities.formatDate(new Date(derniere), 'Europe/Paris', 'dd/MM/yyyy HH:mm') : '';
    portail.par_jour = eqCompterParJour_(lignes.map(function (l) { return l[0]; }), jours);
  } else portail.par_jour = eqCompterParJour_([], jours);

  const resultat = { ok: true, calcule: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), demo: demo, candidatures: cand, participants: part, benevoles: ben, emails: mails, portail: portail };
  try { cache.put(cleProp_('eq_stats_detail'), JSON.stringify(resultat), 300); } catch (err) { /* trop gros pour la mémoire : pas grave */ }
  return resultat;
}


// =====================================================================
// RÉGLAGES DANS LE PORTAIL (toute l'équipe) ET ADMINISTRATION (Holly seule, mot de passe à part)
// Chaque changement est écrit dans l'onglet « Journal réglages » (jamais la valeur d'un mot de passe).
// =====================================================================
const EQ_ADMIN_SESSION_SECONDES = 1800;   // 30 minutes
const EQ_TEXTES_ORDRE = ['recue', 'acceptee', 'attente', 'refusee', 'final_recu', 'confirmee', 'benevole_recue', 'benevole_acceptee', 'benevole_attente', 'benevole_refusee', 'benevole_contrat', 'benevole_planning', 'relance_dossier', 'benevole_rappel', 'complement_pole'];
const EQ_LIBELLES_TEXTES = {
  recue: 'Candidature reçue (automatique)', acceptee: 'Candidature acceptée', attente: "Liste d'attente", refusee: 'Candidature refusée',
  final_recu: 'Dossier final bien reçu', confirmee: 'Participation confirmée',
  benevole_recue: 'Bénévole : bien reçu (automatique)', benevole_acceptee: 'Bénévole : accepté', benevole_attente: "Bénévole : liste d'attente", benevole_refusee: 'Bénévole : refusé', benevole_contrat: 'Bénévole : son contrat à signer (avec le PDF)', benevole_planning: 'Bénévole : son planning (avec le fichier agenda)',
  relance_dossier: 'Rappel automatique : dossier final pas encore reçu', benevole_rappel: 'Bénévole : rappel la veille du créneau (automatique)',
  complement_pole: 'Changement de pôle : réponses à compléter (préparé, jamais envoyé seul)'   // m2.73
};
const EQ_REGLAGES_EQUIPE = {
  formulaires_publics: 'oui_non',   // m2.33
  candidatures_ouvertes: 'oui_non', formulaire_final_ouvert: 'oui_non', benevoles_ouverts: 'oui_non',
  message_ferme_candidatures: 'message', message_ferme_formulaire_final: 'message', message_ferme_benevoles: 'message',
  date_reponses: 'court', date_limite_dossier: 'court', invite_jours_avant: 'court',
  atelier_type2_actif: 'oui_non', atelier_type1_nom: 'court', atelier_type2_nom: 'court', atelier_type1_detail: 'court', atelier_type2_detail: 'court', atelier_type2_questions: 'long',   // m2.22
  relance_dossier_active: 'oui_non', relance_dossier_jours: 'court', rappel_benevoles_actif: 'oui_non', ligne_festival: 'ligne',   // m2.15
  lien_faq: 'lien', entraide_ouverte: 'oui_non', entraide_couleurs: 'court', entraide_texte: 'long', entraide_lieu: 'court', demo_publique: 'oui_non', repas_actif: 'oui_non', repas_liste: 'long', repas_regimes: 'long', repas_jours_avant: 'court', passerelle_sheet: 'lien', passerelle_nom: 'court', lien_infos_pratiques: 'lien', lien_whatsapp: 'lien', lien_whatsapp_benevoles: 'lien', lien_formulaire_final: 'lien', jours_chantier: 'dates_liste',
  contrat_obligatoire: 'oui_non', code_partage_actif: 'oui_non', email_benevoles: 'email', recap_actif: 'oui_non', infos_benevoles: 'long', premier_jour: 'date_vide', dernier_jour: 'date_vide', presence_debut: 'date_vide', presence_fin: 'date_vide', demarrage_fait: 'ids', postes_benevoles: 'long', types_artistes: 'long', musiciens_volants: 'long', hebergement_artistes: 'long',
  liste_doree: 'listenoms', liste_noire: 'listenoms', emails_de_test: 'listemails', contacts_utiles: 'long', iban_obligatoire: 'oui_non', lien_dossier_images: 'lien',
  candidatures_debut: 'date_vide', candidatures_fin: 'date_vide', formulaire_final_debut: 'date_vide', formulaire_final_fin: 'date_vide', benevoles_debut: 'date_vide', benevoles_fin: 'date_vide'
};
const EQ_REGLAGES_ADMIN = { mode_envoi: 'mode', email_test: 'email', nom_expediteur: 'nom', mot_de_passe_equipe: 'motdepasse', edition: 'nom', logo_portail: 'image', image_accueil: 'image',
  couleur_principale: 'couleur', couleur_secondaire: 'couleur', couleur_accent: 'couleur', nom_app: 'nom_vide', logo_dans_emails: 'oui_non', icone_app: 'icone', icone_fond: 'fond_icone' };   // m2.28 : icône de l'application
const EQ_CHAMPS_POLE = {
  ouvert: ['Ouvert', 'oui_non'], message_ferme: ['Message si fermé', 'message'], description: ['Description courte', 'description'],
  payant: ['Payant', 'oui_non_vide'], montant: ['Montant', 'court'], montant_duo: ['Montant duo', 'court'], lien: ['Lien HelloAsso', 'lien'], a_preparer: ['À préparer', 'long'],
  referent: ['Référent', 'noms'], email_referent: ['Email référent', 'emails'], conditions: ['Conditions (texte complet)', 'long'],
  montant2: ['Montant (option 2)', 'court'], lien2: ['Lien HelloAsso (option 2)', 'lien'], ouverture: ['Ouverture', 'date_vide'], fermeture: ['Fermeture', 'date_vide'], afficher_contact: ['Afficher le contact', 'oui_non_vide'], whatsapp: ['Lien WhatsApp', 'lien'],
  affiche: ['Affiché', 'oui_non_vide'], nom_affiche: ['Nom affiché', 'court'], invite: ['Invité', 'oui_non_vide'], invite_jours: ['Jours pour changer l’invité', 'court'],
  paiement_mode: ['Mode de paiement', 'paiement_mode'], virement: ['Infos virement', 'long'],   // m2.10
  tel_referent: ['Téléphone référent', 'court'], liste_doree: ['Liste dorée', 'listenoms'], liste_noire: ['Liste noire', 'listenoms'], conditions_en: ['Conditions (anglais)', 'long'], a_preparer_en: ['À préparer (anglais)', 'long'], email_reponse: ['Email de réponse', 'email']   // m2.54 ; m2.68
};

// Vérifie une valeur selon son type. Retourne { ok: true, valeur } ou { ok: false, error }.
function eqValiderValeur_(type, brut) {
  let v = String(brut == null ? '' : brut).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  const non = function (msg) { return { ok: false, error: msg }; };
  if (type === 'date_vide') {
    if (v === '') return { ok: true, valeur: '' };
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
    return d && d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? { ok: true, valeur: v } : non('Choisis une date (jour, mois, année) ou laisse vide.');
  }
  if (type === 'dates_liste') {   // m2.6 : journées chantier, AAAA-MM-JJ (ou JJ/MM/AAAA) séparées par des virgules
    if (v === '') return { ok: true, valeur: '' };
    const l = v.split(/[,;\s]+/).filter(Boolean).map(function (x) { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(x); return m ? m[3] + '-' + m[2] + '-' + m[1] : x; });
    const mauvais = l.filter(function (x) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x); const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; return !(d && d.getUTCDate() === +m[3] && d.getUTCMonth() === +m[2] - 1); });
    if (mauvais.length) return non('Date non reconnue : ' + mauvais[0] + '. Écris par exemple 2027-07-31, 2027-08-01.');
    if (l.length > 20) return non('20 journées au maximum.');
    return { ok: true, valeur: l.filter(function (x, i) { return l.indexOf(x) === i; }).sort().join(', ') };
  }
  if (type === 'oui_non') { v = v.toUpperCase(); return v === 'OUI' || v === 'NON' ? { ok: true, valeur: v } : non('Choisis OUI ou NON.'); }
  if (type === 'oui_non_vide') { v = v.toUpperCase(); return v === 'OUI' || v === 'NON' || v === '' ? { ok: true, valeur: v } : non('Choisis OUI, NON ou rien.'); }
  if (type === 'mode') { v = v.toUpperCase(); return v === 'TEST' || v === 'REEL' ? { ok: true, valeur: v } : non('Choisis TEST ou REEL.'); }
  if (type === 'message') return v.length <= 400 ? { ok: true, valeur: v } : non('Le message est trop long (400 caractères au maximum).');
  if (type === 'description') return v.length <= 120 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('La ligne courte est trop longue (120 caractères au maximum, sur une seule ligne).');
  if (type === 'ligne') return v.length <= 140 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Cette ligne est trop longue (140 caractères au maximum, sur une seule ligne).');   // m2.15
  if (type === 'court') return v.length <= 80 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Ce champ est trop long (80 caractères au maximum, sur une seule ligne).');
  if (type === 'long') return v.length <= 6000 ? { ok: true, valeur: v } : non('Le texte est trop long (6 000 caractères au maximum).');
  if (type === 'fond_icone') return ['#FFFFFF', '#000000', 'transparent', 'principale'].indexOf(v) >= 0 ? { ok: true, valeur: v } : non('Fond inconnu.');   // m2.30
  if (type === 'icone') return v === '' || (/^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(v) && v.length <= 48000) ? { ok: true, valeur: v } : non('L’icône doit être une image PNG de 192 px (faite par la Mise en route).');   // m2.28
  if (type === 'lien' && /script\.google\.com\/macros/i.test(v)) return non("C'est l'adresse du script, pas celle d'une page : elle n'ouvre rien. Mets l'adresse de la page (formulaire, paiement...).");
  if (type === 'lien') return v === '' || (/^https:\/\/[^\s"'<>]+$/i.test(v) && v.length <= 400) ? { ok: true, valeur: v } : non('Le lien doit commencer par https:// et ne pas contenir d\'espace.');
  // m2.10 : plusieurs adresses (une par personne qui suit le pôle), séparées par des virgules
  if (type === 'emails') { const l = v.split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean); return l.every(function (x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x); }) && v.length <= 400 ? { ok: true, valeur: l.join(', ') } : non('Une des adresses email semble incorrecte.'); }
  // m2.11 : la progression de la Mise en route (ids des cartes, séparés par des virgules)
  if (type === 'ids') return v.length <= 1000 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Ce champ est trop long.');
  if (type === 'noms') return v.length <= 200 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Ces noms sont trop longs (200 caractères au maximum, sur une seule ligne).');
  if (type === 'paiement_mode') return ['', 'lien', 'virement'].indexOf(v.toLowerCase()) >= 0 ? { ok: true, valeur: v.toLowerCase() } : non('Mode de paiement inconnu.');
  if (type === 'email') return v === '' || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 120) ? { ok: true, valeur: v } : non('Cette adresse email semble incorrecte.');
  if (type === 'couleur') return v === '' || /^#[0-9a-f]{6}$/i.test(v) ? { ok: true, valeur: v.toUpperCase() } : non('Choisis une couleur (format #RRGGBB) ou laisse vide.');
  if (type === 'nom_vide') return v.length <= 40 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Écris un nom de 40 caractères au maximum, sur une seule ligne, ou laisse vide.');
  if (type === 'nom') return v.length >= 1 && v.length <= 80 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Écris un nom de 80 caractères au maximum, sur une seule ligne.');
  // m2.14 : listes dorée et noire : « Prénom Nom : email », un email seul ou un nom seul, une personne par ligne
  if (type === 'listenoms') {
    const vus = {}, liste = [];
    const lignes = v.split('\n');
    for (let i = 0; i < lignes.length; i++) {
      const t = lignes[i].trim(); if (!t) continue;
      if (t.length > 160) return non('Cette ligne est trop longue : ' + t.slice(0, 60));
      const e = eqListeLire_(t)[0];
      if (/@/.test(t) && !e.email) return non('Cette adresse email semble incorrecte : ' + t.slice(0, 60));
      const cle = e.email || (eqTelCle_(e.tel) ? 'tel:' + eqTelCle_(e.tel) : 'nom:' + eqNomSimple_(e.nom));
      if (!vus[cle]) { vus[cle] = true; liste.push(eqListeLigne_(e)); }
    }
    if (liste.length > 400) return non('Une liste ne peut pas dépasser 400 personnes.');
    return { ok: true, valeur: liste.join('\n') };
  }
  if (type === 'listemails') {
    const vus = {}, liste = [];
    const lignes = v.split('\n');
    for (let i = 0; i < lignes.length; i++) {
      const adr = lignes[i].trim().toLowerCase();
      if (!adr) continue;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adr) || adr.length > 120) return non('Cette ligne n\'est pas une adresse email : ' + lignes[i].trim().slice(0, 60));
      if (!vus[adr]) { vus[adr] = true; liste.push(adr); }
    }
    if (liste.length > 400) return non('Une liste ne peut pas dépasser 400 adresses.');
    return { ok: true, valeur: liste.join('\n') };
  }
  if (type === 'nom_vide') return v.length <= 80 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Ce nom est trop long (80 caractères au maximum, sur une seule ligne).');
  // Vide : permis seulement quand des comptes existent (le mot de passe commun est alors désactivé).
  if (type === 'motdepasse' && v === '' && eqComptesLire_().length > 0) return { ok: true, valeur: '' };
  if (type === 'motdepasse') return v.length >= 8 && v.length <= 100 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Le mot de passe doit faire 8 caractères au moins.');
  if (type === 'image') return v === '' || eqImageSure_(v) ? { ok: true, valeur: v } : non('Écris une adresse https:// ou un nom de fichier image (png, jpg, webp, svg).');
  return non('Réglage inconnu.');
}

function eqJournalReglage_(qui, cle, avant, apres) {
  if (qui === 'Équipe' && EQ_AUTEUR) qui = EQ_AUTEUR;   // le nom du compte connecté, pas « Équipe » pour tout le monde
  try {
    const classeur = classeur_();
    const feuille = creerOnglet_(classeur, 'Journal réglages', ['Date', 'Qui', 'Réglage', 'Avant', 'Après'], []);
    const masque = /mot_de_passe/.test(cle);
    const coupe = function (x) { return String(x == null ? '' : x).slice(0, 200); };
    feuille.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), qui, cle, masque ? '(masqué)' : coupe(avant), masque ? 'modifié' : coupe(apres)]);
  } catch (err) { /* le journal ne doit jamais bloquer un réglage */ }
}

// Écrit une ligne de l'onglet Réglages (la crée si elle manque). Les valeurs sont posées comme du texte : jamais interprétées comme une formule.
function eqEcrireReglage_(cle, valeur) {
  const classeur = classeur_();
  const feuille = classeur.getSheetByName(P_TABS.REGLAGES);
  cacheInvalider_();   // m2.32 : on écrit ici, le cache est vidé
  if (!feuille) throw new Error("L'onglet Réglages est introuvable.");
  const n = feuille.getLastRow();
  const cles = n >= 2 ? feuille.getRange(2, 1, n - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  let rang = cles.indexOf(cle);
  let avant = '';
  if (rang < 0) { feuille.appendRow([cle, '', '']); rang = feuille.getLastRow() - 2; }
  const cellule = feuille.getRange(rang + 2, 2);
  avant = String(cellule.getValue() == null ? '' : cellule.getValue());
  cellule.setNumberFormat('@').setValue(valeur);
  invaliderConfig_();
  return avant;
}

function eqFermetures_(r) {
  const f = [];
  const ferme = function (cle) { return String(r[cle] || 'OUI').trim().toUpperCase() === 'NON'; };
  const sans = sansFormulaires_(r);   // m2.33 : sans formulaires publics, ce n'est pas « fermé » : on ne l'annonce pas
  if (!sans && ferme('candidatures_ouvertes')) f.push('Candidatures');
  if (ferme('formulaire_final_ouvert')) f.push('Dossier final');
  if (!sans && ferme('benevoles_ouverts')) f.push('Bénévoles');
  const tous = lirePolesTous_();
  if (!sans) CATEGORIES.forEach(function (nom) { const p = tous[normaliserNom_(nom)]; if (p && !poleOuvert_(p)) f.push('Pôle ' + nom); });
  return f;
}

function eqAssurerColonnesPoles_(feuille) {
  const largeur = Math.max(feuille.getLastColumn(), 1);
  const entetes = feuille.getRange(1, 1, 1, largeur).getValues()[0].map(function (v) { return String(v).trim(); });
  POLES_HEADERS.forEach(function (titre) {
    if (entetes.indexOf(titre) < 0) {
      const col = feuille.getLastColumn() + 1;
      feuille.getRange(1, col).setValue(titre).setFontWeight('bold').setBackground('#5044d0').setFontColor('#ffffff');
      entetes.push(titre);
    }
  });
  return feuille.getRange(1, 1, 1, feuille.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
}

function eqReglagesLire_() {
  const r = lireReglages_();
  const non = function (cle) { return String(r[cle] || 'OUI').trim().toUpperCase() !== 'NON'; };
  const tous = lirePolesTous_();
  const poles = CATEGORIES.map(function (nom) {
    const p = tous[normaliserNom_(nom)] || {};
    return { nom: nom, ouvert: poleOuvert_(p), raison_date: eqRaisonPole_(p), message_ferme: String(p.message_ferme || ''), description: String(p.description || ''), description_defaut: POLE_DESCRIPTION_DEFAUT[nom] || '',
      payant: String(p.payant || '').trim().toUpperCase(), montant: String(p.montant == null ? '' : p.montant), montant_duo: String(p.montant_duo == null ? '' : p.montant_duo),
      lien: String(p.lien || ''), referent: String(p.referent || ''), email_referent: String(p.email_referent || ''), conditions: String(p.conditions || ''), paiement_mode: String(p.paiement_mode || '').toLowerCase() === 'virement' ? 'virement' : 'lien', virement: String(p.virement || ''),
      montant2: String(p.montant2 || ''), lien2: String(p.lien2 || ''), ouverture: dateIso_(p.ouverture), fermeture: dateIso_(p.fermeture), afficher_contact: String(p.afficher_contact || ''), whatsapp: String(p.whatsapp || ''),
      affiche: String(p.affiche || '').trim().toUpperCase() === 'NON' ? 'NON' : 'OUI', nom_affiche: String(p.nom_affiche || ''), nom_affiche_defaut: POLE_AFFICHAGE[nom] || nom,
      invite: String(p.invite || '').trim().toUpperCase(), invite_defaut: INVITE_POLES_DEFAUT.indexOf(nom) >= 0 ? 'OUI' : 'NON', invite_jours: String(p.invite_jours == null ? '' : p.invite_jours), invite_limite: (function () { try { return inviteRegles_(nom).texte; } catch (err) { return ''; } })(),
      tel_referent: String(p.tel_referent || ''), email_reponse: String(p.email_reponse || ''), liste_doree: String(p.liste_doree || ''), liste_noire: String(p.liste_noire || ''), conditions_en: String(p.conditions_en || ''), a_preparer_en: String(p.a_preparer_en || ''),   // m2.54
      a_preparer: String(p.a_preparer || ''), a_preparer_defaut: listeAPreparerDefaut_(nom, String(p.payant || '').trim().toUpperCase() === 'OUI'),
      textes: eqTextesDuPole_(nom) };
  });
  const textes = lireTextes_();
  const defauts = {};
  TEXTES_DEFAUT.forEach(function (l) { defauts[l[0]] = { objet: l[1], corps: l[2] }; });
  return {
    ok: true,
    formulaires_publics: non('formulaires_publics'),   // m2.33
    ouvertures: { candidatures: non('candidatures_ouvertes'), formulaire_final: non('formulaire_final_ouvert'), benevoles: non('benevoles_ouverts') },
    ouvertures_raisons: eqRaisonsGlobales_(),
    messages: { candidatures: String(r.message_ferme_candidatures || ''), formulaire_final: String(r.message_ferme_formulaire_final || ''), benevoles: String(r.message_ferme_benevoles || '') },
    messages_defaut: MESSAGES_FERME_DEFAUT, message_pole_defaut: MESSAGE_POLE_FERME_DEFAUT,
    dates: { date_reponses: String(r.date_reponses || ''), date_limite_dossier: String(r.date_limite_dossier || ''), invite_jours_avant: String(r.invite_jours_avant == null || r.invite_jours_avant === '' ? '10' : r.invite_jours_avant),
      candidatures_debut: dateIso_(r.candidatures_debut), candidatures_fin: dateIso_(r.candidatures_fin), formulaire_final_debut: dateIso_(r.formulaire_final_debut), formulaire_final_fin: dateIso_(r.formulaire_final_fin), benevoles_debut: dateIso_(r.benevoles_debut), benevoles_fin: dateIso_(r.benevoles_fin) },
    liens: { lien_faq: String(r.lien_faq || ''), lien_infos_pratiques: String(r.lien_infos_pratiques || ''), lien_whatsapp: String(r.lien_whatsapp || ''), lien_whatsapp_benevoles: String(r.lien_whatsapp_benevoles || ''), lien_formulaire_final: String(r.lien_formulaire_final || ''), lien_dossier_images: String(r.lien_dossier_images || '') },
    listes: { doree: String(r.liste_doree || ''), noire: String(r.liste_noire || ''), test: String(r.emails_de_test || '') },
    contrat: { obligatoire: non('contrat_obligatoire') },
    dossier_final: { code_partage: non('code_partage_actif') },
    emails: { email_benevoles: String(r.email_benevoles || ''), recap_actif: non('recap_actif') },
    relances: { dossier: String(r.relance_dossier_active || 'NON').trim().toUpperCase() === 'OUI', jours: String(r.relance_dossier_jours || '7'), benevoles: String(r.rappel_benevoles_actif || 'NON').trim().toUpperCase() === 'OUI' },   // m2.15
    festival: { ligne_festival: String(r.ligne_festival || ''), edition: String(r.edition || FESTIVAL), premier_jour: dateIso_(r.premier_jour), dernier_jour: dateIso_(r.dernier_jour), presence_debut: dateIso_(r.presence_debut), presence_fin: dateIso_(r.presence_fin), jours_chantier: String(r.jours_chantier || ''), demarrage_fait: String(r.demarrage_fait || ''),
      mode: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST', logo: String(r.logo_portail || ''), couleur: String(r.couleur_principale || '') },
    repas_actif: String(r.repas_actif || 'NON'), repas_liste: String(r.repas_liste || 'Petit-déjeuner\nDéjeuner\nDîner'), repas_regimes: String(r.repas_regimes || 'Classique\nVégétarien\nVegan\nSans gluten'), repas_jours_avant: String(r.repas_jours_avant || '0'),   // m2.64
    entraide_ouverte: String(r.entraide_ouverte || 'NON'), entraide_couleurs: String(r.entraide_couleurs || 'festival'), entraide_texte: String(r.entraide_texte || ''), entraide_lieu: String(r.entraide_lieu || ''), demo_publique: String(r.demo_publique || 'NON'),   // m2.64
    infos_benevoles: String(r.infos_benevoles || ''), contacts_utiles: String(r.contacts_utiles || ''), postes_benevoles: String(r.postes_benevoles || ''), types_artistes: String(r.types_artistes || ''), musiciens_volants: String(r.musiciens_volants || ''), hebergement_artistes: String(r.hebergement_artistes || ''), atelier_type2_actif: String(r.atelier_type2_actif || 'NON'), atelier_type1_nom: String(r.atelier_type1_nom || 'Découverte'), atelier_type2_nom: String(r.atelier_type2_nom || 'Immersion'), atelier_type1_detail: String(r.atelier_type1_detail || ''), atelier_type2_detail: String(r.atelier_type2_detail || ''), atelier_type2_questions: String(r.atelier_type2_questions || ''),
    poles: poles,
    textes: EQ_TEXTES_ORDRE.map(function (cle) {
      const t = textes[cle] || defauts[cle] || { objet: '', corps: '' };
      const en = textes[cle + '_en'];   // m2.59 : version anglaise (vide : le français part)
      return { cle: cle, libelle: EQ_LIBELLES_TEXTES[cle], objet: String(t.objet), corps: String(t.corps), defaut: defauts[cle] || { objet: '', corps: '' }, en: en ? { objet: String(en.objet), corps: String(en.corps) } : null };
    }),
    donnees: { texte: String(r.texte_donnees || ''), defaut: DONNEES_DEFAUT },
    mots: eqMotsConnus_(),
    admin_defini: eqAdminDefini_()
  };
}

// Les mots entre accolades que les emails savent remplir tout seuls.
// Les 6 emails d'un pôle : son texte à lui s'il en a un, sinon le texte commun (marqué « personnalisé » ou non).
function eqTextesDuPole_(nom) {
  const communs = lireTextes_(), propres = lireTextesPole_();
  const defauts = {};
  TEXTES_DEFAUT.forEach(function (l) { defauts[l[0]] = { objet: l[1], corps: l[2] }; });
  return EQ_TEXTES_ORDRE.slice(0, 6).map(function (cle) {
    const commun = communs[cle] || defauts[cle] || { objet: '', corps: '' };
    const propre = propres[nom + '|' + cle];
    const t = propre || commun;
    const enP = propres[nom + '|' + cle + '_en'], enC = communs[cle + '_en'];   // m2.59 : anglais propre au pôle, sinon anglais commun
    return { cle: cle, libelle: EQ_LIBELLES_TEXTES[cle], objet: String(t.objet), corps: String(t.corps), personnalise: !!propre, commun: { objet: String(commun.objet), corps: String(commun.corps) },
      en: enP ? { objet: String(enP.objet), corps: String(enP.corps) } : null, en_commun: enC ? { objet: String(enC.objet), corps: String(enC.corps) } : null };
  });
}

function eqMotsConnus_() {
  const mots = {};
  Object.keys(EMPLACEMENT_CHAMP).forEach(function (k) { mots[k] = true; });
  TEXTES_DEFAUT.forEach(function (l) { String(l[1] + ' ' + l[2]).replace(/\{([a-z_0-9]+)\}/g, function (m, k) { mots[k] = true; return m; }); });
  return Object.keys(mots).sort();
}

function eqReglagesEcrire_(valeurs) {
  if (!valeurs || typeof valeurs !== 'object') return { ok: false, error: 'Rien à enregistrer.' };
  const cles = Object.keys(valeurs);
  if (!cles.length || cles.length > 20) return { ok: false, error: 'Rien à enregistrer.' };
  const prets = [];
  for (let i = 0; i < cles.length; i++) {
    const type = EQ_REGLAGES_EQUIPE[cles[i]];
    if (!type) return { ok: false, error: 'Ce réglage ne peut pas être changé ici.' };
    const v = eqValiderValeur_(type, valeurs[cles[i]]);
    if (!v.ok) return { ok: false, error: v.error, cle: cles[i] };
    prets.push([cles[i], v.valeur]);
  }
  prets.forEach(function (p) {
    const avant = eqEcrireReglage_(p[0], p[1]);
    if (String(avant) !== String(p[1])) eqJournalReglage_('Équipe', p[0], avant, p[1]);
  });
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

function eqEcrirePole_(nom, champs) {
  if (CATEGORIES.indexOf(nom) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (!champs || typeof champs !== 'object') return { ok: false, error: 'Rien à enregistrer.' };
  const cles = Object.keys(champs);
  if (!cles.length) return { ok: false, error: 'Rien à enregistrer.' };
  const prets = [];
  let avertissement = '';
  for (let i = 0; i < cles.length; i++) {
    const def = EQ_CHAMPS_POLE[cles[i]];
    if (!def) return { ok: false, error: 'Ce champ ne peut pas être changé ici.' };
    const v = eqValiderValeur_(def[1], champs[cles[i]]);
    if (!v.ok) return { ok: false, error: v.error, cle: cles[i] };
    if (cles[i] === 'lien' && lienRaccourci_(v.valeur)) avertissement = 'Ce lien est raccourci (tinyurl, bit.ly…). Les liens raccourcis finissent souvent en spam : remplace-le par le lien complet de la page de paiement.';
    prets.push([cles[i], def[0], v.valeur]);
  }
  const classeur = classeur_();
  const feuille = classeur.getSheetByName(P_TABS.POLES);
  if (!feuille) return { ok: false, error: "L'onglet Pôles est introuvable." };
  const entetes = eqAssurerColonnesPoles_(feuille);
  const n = feuille.getLastRow();
  const noms = n >= 2 ? feuille.getRange(2, 1, n - 1, 1).getValues().map(function (l) { return normaliserNom_(l[0]); }) : [];
  let rang = noms.indexOf(normaliserNom_(nom));
  if (rang < 0) { feuille.appendRow([nom]); rang = feuille.getLastRow() - 2; }
  prets.forEach(function (p) {
    const cellule = feuille.getRange(rang + 2, entetes.indexOf(p[1]) + 1);
    const avant = String(cellule.getValue() == null ? '' : cellule.getValue());
    cellule.setNumberFormat('@').setValue(p[2]);
    if (avant !== p[2]) eqJournalReglage_('Équipe', 'Pôle ' + nom + ' > ' + p[1], avant, p[2]);
  });
  invaliderConfig_();
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true, avertissement: avertissement });
}
function lienRaccourci_(v) { return /^https?:\/\/(?:www\.)?(?:tinyurl\.com|bit\.ly|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|t\.ly|urlz\.fr)\//i.test(String(v || '')); }

// Tarifs, liens, référentes et conditions validés (27 octobre) : on montre d'abord ce qui changerait, puis on applique.
function eqValeursValideesApercu_() {
  const tous = lirePolesTous_();
  const lignes = [];
  CATEGORIES.forEach(function (pole) {
    const nouveau = Object.assign({}, VALEURS_VALIDEES[pole] || {}, CONDITIONS_VALIDEES[pole] ? { conditions: CONDITIONS_VALIDEES[pole] } : {});
    const actuel = tous[normaliserNom_(pole)] || {};
    Object.keys(nouveau).forEach(function (champ) {
      const a = String(actuel[champ] == null ? '' : actuel[champ]), n = String(nouveau[champ]);
      lignes.push({ pole: pole, champ: champ, libelle: EQ_CHAMPS_POLE[champ][0], actuel: a, nouveau: n, change: a !== n });
    });
  });
  CATEGORIES.forEach(function (pole) {
    const actuel = tous[normaliserNom_(pole)] || {};
    ['lien', 'lien2'].forEach(function (champ) {
      const deja = lignes.some(function (l) { return l.pole === pole && l.champ === champ; });
      if (!deja && /script\.google\.com/i.test(String(actuel[champ] || ''))) lignes.push({ pole: pole, champ: champ, libelle: EQ_CHAMPS_POLE[champ][0], actuel: String(actuel[champ]), nouveau: '', change: true });
    });
  });
  return { ok: true, lignes: lignes, nb_changements: lignes.filter(function (l) { return l.change; }).length, version: ENGAGEMENTS_VERSION };
}
function eqValeursValideesAppliquer_() {
  const apercu = eqValeursValideesApercu_();
  const parPole = {};
  apercu.lignes.filter(function (l) { return l.change; }).forEach(function (l) { (parPole[l.pole] = parPole[l.pole] || {})[l.champ] = l.nouveau; });
  const poles = Object.keys(parPole);
  for (let i = 0; i < poles.length; i++) {
    const r = eqEcrirePole_(poles[i], parPole[poles[i]]);
    if (!r.ok) return { ok: false, error: 'Pôle ' + poles[i] + ' : ' + (r.error || 'écriture refusée') + '. Les pôles déjà traités sont écrits.' };
  }
  eqJournalReglage_('Équipe', 'Valeurs validées appliquées', '', apercu.nb_changements + ' valeur(s) dans ' + poles.length + ' pôle(s) (version ' + ENGAGEMENTS_VERSION + ')');
  return Object.assign(eqReglagesLire_(), { ok: true, appliquees: apercu.nb_changements });
}

// m2.59 : une clé qui finit par « _en » est la version anglaise (envoyée aux personnes qui ont rempli en anglais).
// « Remettre » sur une version anglaise l'efface : le texte français repart.
function eqEcrireTexte_(cle, objet, corps, remettre) {
  const enAnglais = /_en$/.test(cle), base = enAnglais ? cle.slice(0, -3) : cle;
  if (EQ_TEXTES_ORDRE.indexOf(base) < 0) return { ok: false, error: 'Email inconnu.' };
  if (enAnglais && remettre) {
    const fe = classeur_().getSheetByName(P_TABS.TEXTES);
    cacheInvalider_();
    if (fe && fe.getLastRow() >= 2) { const ks = fe.getRange(2, 1, fe.getLastRow() - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }); const r = ks.indexOf(cle); if (r >= 0) { fe.deleteRow(r + 2); eqJournalReglage_('Équipe', 'Email ' + cle, 'anglais', 'effacé (le français part)'); } }
    return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
  }
  let sujet = String(objet == null ? '' : objet).replace(/[\r\n]+/g, ' ').trim();
  let texte = String(corps == null ? '' : corps).replace(/\r\n/g, '\n').trim();
  if (remettre) {
    const d = TEXTES_DEFAUT.filter(function (l) { return l[0] === cle; })[0];
    sujet = d[1]; texte = d[2];
  }
  if (!sujet || !texte) return { ok: false, error: "L'objet et le texte ne peuvent pas être vides." };
  if (sujet.length > 200) return { ok: false, error: "L'objet est trop long (200 caractères au maximum)." };
  if (texte.length > 8000) return { ok: false, error: 'Le texte est trop long (8 000 caractères au maximum).' };
  const connus = eqMotsConnus_();
  const inconnus = [];
  (sujet + ' ' + texte).replace(/\{([^{}\s]*)\}/g, function (m, k) { if (connus.indexOf(k) < 0 && inconnus.indexOf(m) < 0) inconnus.push(m); return m; });
  if (inconnus.length) return { ok: false, error: "Ces mots entre accolades n'existent pas : " + inconnus.join(' ') + '. Utilise les boutons sous le texte.' };
  const classeur = classeur_();
  const feuille = classeur.getSheetByName(P_TABS.TEXTES);
  cacheInvalider_();   // m2.32 : on écrit ici, le cache est vidé
  if (!feuille) return { ok: false, error: "L'onglet Textes emails est introuvable." };
  const n = feuille.getLastRow();
  const cles = n >= 2 ? feuille.getRange(2, 1, n - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  let rang = cles.indexOf(cle);
  if (rang < 0) { feuille.appendRow([cle, '', '']); rang = feuille.getLastRow() - 2; }
  const zone = feuille.getRange(rang + 2, 2, 1, 2);
  const avant = zone.getValues()[0];
  zone.setNumberFormat('@').setValues([[sujet, texte]]);
  if (avant[0] !== sujet || avant[1] !== texte) eqJournalReglage_('Équipe', 'Email ' + cle, avant[0] + ' / ' + String(avant[1]).slice(0, 60), sujet + ' / ' + texte.slice(0, 60));
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

// Texte d'un email pour UN pôle seulement. « Remettre » supprime son texte propre : le pôle reprend alors le texte commun.
function eqEcrireTextePole_(pole, cle, objet, corps, remettre) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (EQ_TEXTES_ORDRE.slice(0, 6).indexOf(String(cle).replace(/_en$/, '')) < 0) return { ok: false, error: 'Email inconnu.' };   // m2.59 : « _en » = anglais
  const classeur = classeur_();
  const feuille = creerOnglet_(classeur, P_TABS.TEXTES_POLE, ['Pôle', 'Clé', 'Objet', 'Texte'], []);
  const n = feuille.getLastRow();
  const lignes = n >= 2 ? feuille.getRange(2, 1, n - 1, 2).getValues() : [];
  let rang = -1;
  for (let i = 0; i < lignes.length; i++) if (String(lignes[i][0]).trim() === pole && String(lignes[i][1]).trim() === cle) { rang = i + 2; break; }
  if (remettre) {
    if (rang > 0) { feuille.deleteRow(rang); eqJournalReglage_('Équipe', 'Email ' + cle + ' (' + pole + ')', 'texte du pôle', 'texte commun'); }
    return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
  }
  const sujet = String(objet == null ? '' : objet).replace(/[\r\n]+/g, ' ').trim();
  const texte = String(corps == null ? '' : corps).replace(/\r\n/g, '\n').trim();
  if (!sujet || !texte) return { ok: false, error: "L'objet et le texte ne peuvent pas être vides." };
  if (sujet.length > 200) return { ok: false, error: "L'objet est trop long (200 caractères au maximum)." };
  if (texte.length > 8000) return { ok: false, error: 'Le texte est trop long (8 000 caractères au maximum).' };
  const connus = eqMotsConnus_();
  const inconnus = [];
  (sujet + ' ' + texte).replace(/\{([^{}\s]*)\}/g, function (m, k) { if (connus.indexOf(k) < 0 && inconnus.indexOf(m) < 0) inconnus.push(m); return m; });
  if (inconnus.length) return { ok: false, error: "Ces mots entre accolades n'existent pas : " + inconnus.join(' ') + '. Utilise les boutons sous le texte.' };
  if (rang > 0) feuille.getRange(rang, 1, 1, 4).setNumberFormat('@').setValues([[pole, cle, sujet, texte]]);
  else feuille.appendRow([pole, cle, sujet, texte]);
  eqJournalReglage_('Équipe', 'Email ' + cle + ' (' + pole + ')', '', sujet + ' / ' + texte.slice(0, 60));
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

function eqEcrireDonnees_(texte) {
  const v = String(texte == null ? '' : texte).replace(/\r\n/g, '\n').trim();
  if (v.length > 4000) return { ok: false, error: 'Le texte est trop long (4 000 caractères au maximum).' };
  const avant = eqEcrireReglage_('texte_donnees', v);
  if (avant !== v) eqJournalReglage_('Équipe', 'texte_donnees', avant.slice(0, 60), v.slice(0, 60));
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

// ---------- Contrat personnel : un fichier PDF privé par personne, joint à son email d'acceptation ----------
// Lit un PDF reçu en base64. Retourne { octets, propre } ou { error }.
function eqLirePdf_(nom, contenu) {
  const b64 = String(contenu || '').replace(/^data:[^,]*,/, '');
  if (!b64) return { error: 'Aucun fichier reçu.' };
  if (b64.length > 14000000) return { error: 'Le fichier est trop lourd (10 Mo au maximum).' };
  let octets;
  try { octets = Utilities.base64Decode(b64); } catch (err) { return { error: 'Le fichier est illisible.' }; }
  if (octets.length > 10 * 1024 * 1024) return { error: 'Le fichier est trop lourd (10 Mo au maximum).' };
  if (octets.length < 5 || octets[0] !== 37 || octets[1] !== 80 || octets[2] !== 68 || octets[3] !== 70) return { error: 'Envoie un fichier PDF.' };
  const propre = String(nom || 'contrat').replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'contrat';
  return { octets: octets, propre: propre };
}
function eqContratPersonne_(id) {
  const c = lireContratPersonne_(id);
  return c ? { nom: c.nom, date: c.date, url: 'https://drive.google.com/file/d/' + c.fichierId + '/view' } : null;
}
// Le contrat signé que la personne a renvoyé par le dossier final (lien du fichier), vide s'il n'est pas encore arrivé.
function eqContratSigneDe_(id) {
  const s = trouverSuivi_(id);
  if (!s) return '';
  const nomOnglet = TABS[s['Pôle']];
  if (!nomOnglet) return '';
  const f = classeur_().getSheetByName(nomOnglet);
  if (!f || f.getLastRow() < 2) return '';
  const lib = function (k) { return COLUMNS.filter(function (x) { return x.key === k; })[0].label; };
  const H = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(String);
  const iId = H.indexOf(lib('submission_id')), iC = H.indexOf(lib('contract_file'));
  if (iId < 0 || iC < 0) return '';
  const l = f.getRange(2, 1, f.getLastRow() - 1, H.length).getValues();
  for (let i = 0; i < l.length; i++) if (String(l[i][iId]) === String(id)) return String(l[i][iC] || '');
  return '';
}
// Ouvrir un document privé SANS compte Google : le Portail va le chercher. Seuls les fichiers liés à la fiche de cette personne sont possibles, jamais un autre fichier du Drive.
function eqFichierOuvrir_(data) {
  const id = clean_(data.id), tab = clean_(data.tab), url = clean_(data.url);
  if (!eqIdValide_(id)) return { ok: false, error: 'Référence inconnue.' };
  const idFichier = function (u) { const m = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(String(u || '')) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(String(u || '')); return m ? m[1] : ''; };
  let permis = [];
  if (tab) {
    const r = eqDetailParticipant_(id, tab);
    if (!r.ok) return r;
    permis = [r.detail.contrat, r.detail.preuve, r.detail.assurance, r.detail.hygiene];
  } else {
    const c = lireContratPersonne_(id);
    if (c) permis.push('https://drive.google.com/file/d/' + c.fichierId + '/view');
    permis.push(eqContratSigneDe_(id));
  }
  const voulu = idFichier(url);
  if (!voulu || permis.map(idFichier).indexOf(voulu) < 0) return { ok: false, error: "Ce fichier n'est pas lié à cette fiche." };
  let fichier;
  try { fichier = DriveApp.getFileById(voulu); } catch (err) { return { ok: false, error: "Le fichier n'est plus dans le Drive." }; }
  const blob = fichier.getBlob();
  const octets = blob.getBytes();
  if (octets.length > 8 * 1024 * 1024) return { ok: false, error: 'Fichier trop gros pour s\'ouvrir ici (8 Mo au maximum).' };
  return { ok: true, nom: fichier.getName(), mime: blob.getContentType() || 'application/octet-stream', contenu: Utilities.base64Encode(octets) };
}
// Envoyer à la personne son contrat, en pièce jointe, à tout moment (même après l'email d'acceptation).
function eqContratEnvoyer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: "Cette personne n'a pas de ligne de suivi." };
  const c = lireContratPersonne_(id);
  if (!c) return { ok: false, error: "Aucun contrat n'est ajouté pour cette personne : ajoute-le d'abord." };
  let blob;
  try { blob = DriveApp.getFileById(c.fichierId).getBlob(); } catch (err) { return { ok: false, error: "Le fichier du contrat n'est plus dans le Drive." }; }
  const base = String(lireReglages_().lien_formulaire_final || '').trim();
  const benevole = ligne['Pôle'] === POLE_BENEVOLE;
  const lien = benevole ? (base ? lienContratBenevole_(id, base) : '') : ((ligne['Sélection'] === 'Accepté' && base) ? lienFinalPour_(id, base) : '');
  if (benevole) {   // m2.25 (comme MJ v3.102) : texte modifiable (Réglages, Bénévoles), le PDF est joint, le lien d'envoi du contrat signé est dans ce texte
    const mail = construireEmail_('benevole_contrat', ligne);
    if (mail.erreur) return { ok: false, error: mail.erreur };
    const objetB = String(mail.options.subject || '').replace(/^\[TEST pour [^\]]*\]\s*/, '');
    const rB = envoyerLibre_(ligne, objetB, mail.options.body, blob);
    return { ok: rB.statut === 'Envoyé', statut: rB.statut, detail: rB.detail, error: rB.statut === 'Envoyé' ? '' : (rB.detail || 'Envoi impossible.'), emails: eqHistorique_(id) };
  }
  const nomContrat = benevole ? 'bénévolat' : 'participation';
  const corps = 'Bonjour ' + (ligne['Prénom'] || '') + ',\n\nVoici ton contrat de ' + nomContrat + ', en pièce jointe. Lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n' + (lien ? (benevole ? '\nTu pourras nous le renvoyer ici :\n[Envoyer mon contrat signé](' : '\nTu pourras le déposer dans ton dossier :\n[Ouvrir mon dossier](') + lien + ')\n' : '') + '\nÀ bientôt,\nL’équipe ' + (lireReglages_().edition || FESTIVAL);
  const r = envoyerLibre_(ligne, 'Ton contrat de ' + nomContrat, corps, blob);
  return { ok: r.statut === 'Envoyé', statut: r.statut, detail: r.detail, error: r.statut === 'Envoyé' ? '' : (r.detail || 'Envoi impossible.'), emails: eqHistorique_(id) };
}
function eqContratPersonneTeleverser_(id, nom, contenu) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: "Cette personne n'a pas de ligne de suivi pour recevoir un contrat." };
  const pdf = eqLirePdf_(nom, contenu);
  if (pdf.error) return { ok: false, error: pdf.error };
  const projet = String(ligne['Projet'] || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'projet';
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const nomFichier = 'Contrat - ' + projet + ' (' + jour + ').pdf';
  const dossier = subfolder_(racineEdition_(), 'Contrats à envoyer');
  const fichier = dossier.createFile(Utilities.newBlob(pdf.octets, 'application/pdf', nomFichier));   // privé : aucun partage
  // Une copie va aussi dans le dossier Drive de la personne (son adresse est gardée dans Notes) : tout est au même endroit.
  try {
    const m = /\/folders\/([A-Za-z0-9_-]+)/.exec(String(ligne['Notes'] || ''));
    if (m) fichier.makeCopy(nomFichier, DriveApp.getFolderById(m[1]));
  } catch (errCopie) { Logger.log('Copie du contrat dans le dossier de la personne : ' + errCopie.message); }
  const classeur = classeur_();
  const feuille = creerOnglet_(classeur, P_TABS.CONTRATS, ['id', 'Projet', 'Fichier', 'Fichier (Drive)', 'Ajouté le'], []);
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const avant = lireContratPersonne_(id);
  if (avant) feuille.getRange(avant.ligne, 1, 1, 5).setNumberFormat('@').setValues([[id, projet, nomFichier, fichier.getId(), maintenant]]);
  else { feuille.appendRow([id, projet, nomFichier, fichier.getId(), maintenant]); }
  eqJournalReglage_('Équipe', 'Contrat de ' + projet, avant ? avant.nom : '', nomFichier);
  return { ok: true, contrat_joint: { nom: nomFichier, date: maintenant, url: 'https://drive.google.com/file/d/' + fichier.getId() + '/view' }, email_pret: eqEmailPret_(id) };
}
// ---------- Ajouter une personne déjà acceptée (« Invitée ») : pas de candidature, la ligne naît à « Accepté » ----------
// Les lignes de Suivi qui ont déjà cette adresse (candidatures et invitées) : une seule lecture, bien plus rapide que de construire toute la liste.
function eqDoublonsEmail_(email) {
  const f = feuilleSuivi_();
  if (f.getLastRow() < 2) return [];
  const iE = SUIVI_HEADERS.indexOf('Email'), iP = SUIVI_HEADERS.indexOf('Projet'), iO = SUIVI_HEADERS.indexOf('Pôle'), iS = SUIVI_HEADERS.indexOf('Sélection');
  return f.getRange(2, 1, f.getLastRow() - 1, SUIVI_HEADERS.length).getValues()
    .filter(function (v) { return v[0] && String(v[iE] || '').trim().toLowerCase() === email; })
    .map(function (v) { return { id: v[0], projet: v[iP], pole: v[iO], selection: v[iS] }; });
}
function eqPersonneAjouter_(data) {
  const non = function (msg) { return { ok: false, error: msg }; };
  const pole = clean_(data.pole);
  if (CATEGORIES.indexOf(pole) < 0 || pole === POLE_BENEVOLE) return non('Choisis un pôle dans la liste.');
  const prenom = clean_(data.prenom).slice(0, 80), nom = clean_(data.nom).slice(0, 80);
  const email = clean_(data.email).toLowerCase();
  const projet = (clean_(data.projet) || (prenom + ' ' + nom)).slice(0, 120).trim();
  if (!prenom || !nom) return non('Indique le prénom et le nom.');
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return non("L'adresse email ne semble pas valide.");
  if (email !== clean_(data.email_confirmer).toLowerCase()) return non("Les deux adresses email ne sont pas identiques : l'email d'acceptation partirait à la mauvaise personne.");
  const telephone = clean_(data.telephone).slice(0, 40);
  const duoPossible = ['Artisan', 'Bien-être', "Services"].indexOf(pole) >= 0;
  let formule = (duoPossible && clean_(data.formule) === 'Duo') ? 'Duo' : 'Individuel';
  if (pole === 'Atelier' && String(data.type_atelier) === '2') { const ta = typesAtelier_(); if (ta.actif) formule = ta.nom2; }   // m2.22 : 2e type d'atelier
  let typeCamion = '';
  if (pole === 'Restauration') {
    typeCamion = clean_(data.food_type);
    if (['Food truck repas', 'Food truck desserts et glaces'].indexOf(typeCamion) < 0) return non('Choisis la catégorie du food truck : repas, ou desserts et glaces.');
  }
  const note = clean_(data.note).slice(0, 500);
  // m2.21 : en une seule étape : contrat (obligatoire) + email relu et modifié, envoyé tout de suite. Tout est vérifié AVANT de créer la fiche.
  const enUneFois = data.envoyer === true;
  let pdfContrat = null, editEmail = null;
  if (enUneFois) {
    if (!String(data.contrat_contenu || '')) return non('Ajoute son contrat (PDF) : il part avec l’email.');
    pdfContrat = eqLirePdf_(data.contrat_nom, data.contrat_contenu);
    if (pdfContrat.error) return non(pdfContrat.error);
    const objetE = String(data.email_objet || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    const corpsE = String(data.email_corps || '').replace(/\r\n/g, '\n').trim().slice(0, 20000);
    if (!objetE || !corpsE) return non("L'objet et le texte de l'email ne peuvent pas être vides.");
    editEmail = { objet: objetE, corps: corpsE };
  }
  // Une même adresse déjà dans le Portail (candidature ou invitée) : on prévient, on n'ajoute qu'après confirmation.
  const existants = eqDoublonsEmail_(email);
  if (existants.length && !data.confirmer_doublon && !emailsLibres_()[email]) {
    return { ok: false, doublon: true, error: 'Cette adresse est déjà dans le Portail.', existants: existants.map(function (it) { return { id: it.id, projet: it.projet, pole: it.pole, selection: it.selection }; }) };
  }
  const id = Utilities.getUuid();
  const classeur = classeur_();
  const onglet = creerOnglet_(classeur, P_TABS.CANDIDATURES, CANDIDATURES_HEADERS, []);
  const racine = racineEdition_();
  const parent = subfolder_(subfolder_(racine, 'Candidatures'), pole.replace(/[\\\/:*?"<>|]/g, '-'));
  const dossier = parent.createFolder(folderName_(pole, projet));
  const reponses = [{ k: 'origine', label: 'Origine', value: 'Invitée (ajoutée par l’équipe)' }];
  if (typeCamion) reponses.push({ k: 'food_type', label: 'Catégorie de ton food truck', value: typeCamion });
  if (note) reponses.push({ k: 'note_equipe', label: 'Note de l’équipe', value: note });
  const texte = reponses.map(function (a) { return a.label + ' : ' + a.value; }).join('\n');
  const recu = timestamp_();
  const urlFiche = '';   // pas de document de fiche pour une invitée : aucune réponse ni photo à y mettre, et sa création était l'étape la plus lente
  onglet.appendRow([recu, id, pole, safeCell_(projet), formule, safeCell_(prenom), safeCell_(nom), safeCell_(email), safeCell_(telephone), '', dossier.getUrl(), urlFiche, safeCell_(texte), '']);
  ecrireColonnesReponses_(onglet, reponses);
  ajouterSuivi_({ id: id, pole: pole, projet: projet, formule: formule, prenom: prenom, nom: nom, email: email, notes: dossier.getUrl(), origine: 'Invitée' }, false);
  const r = eqStatut_(id, 'Sélection', 'Accepté');   // le chemin habituel prépare l'email d'acceptation
  const avertissements = [];
  if (!estOuvert_('formulaire_final_ouvert')) avertissements.push("Le dossier final est fermé : le lien de l'email mènerait à un message « fermé ».");
  eqJournalReglage_('Équipe', 'Personne ajoutée', '', pole + ' : ' + projet);
  // m2.21 : le contrat est rangé, puis l'email (tel que relu à l'écran) part tout de suite, avec son lien personnel et le contrat.
  let envoi = null;
  if (enUneFois) {
    const rc = eqContratPersonneTeleverser_(id, data.contrat_nom, data.contrat_contenu);
    if (!rc.ok) avertissements.push('Le contrat n’a pas pu être ajouté : ' + (rc.error || '') + ' Ajoute-le sur sa fiche, puis envoie l’email.');
    else {
      const ligneS = trouverSuivi_(id);
      const em = ligneS ? construireEmail_('acceptee', ligneS) : { erreur: 'Ligne de suivi introuvable.' };
      if (em.erreur) avertissements.push('L’email n’est pas parti : ' + em.erreur);
      else {
        const lienReel = lienFinalPour_(id, lireReglages_().lien_formulaire_final) || '';
        const corpsFinal = editEmail.corps.split(EQ_LIEN_APERCU).join(lienReel);
        const r2 = eqEnvoyer_(id, { objet: editEmail.objet, corps: corpsFinal, base: String(em.options.body || '') }, '', null);
        envoi = { ok: !!r2.ok, statut: r2.statut || '', error: r2.ok ? '' : (r2.error || r2.detail || '') };
        if (!r2.ok) avertissements.push('L’email n’est pas parti : ' + (r2.error || r2.detail || 'erreur inconnue') + ' Tu peux le renvoyer depuis sa fiche.');
      }
    }
  }
  // La ligne telle qu'elle apparaît dans la liste : la page l'ajoute tout de suite, sans recharger toute la liste.
  const item = { id: id, date: recu, pole: pole, projet: projet, formule: formule, prenom: prenom, nom: nom, email: email, telephone: telephone, dossier: dossier.getUrl(), fiche: '',
    selection: r.statuts ? r.statuts['Sélection'] : 'Accepté', dossier_final: r.statuts ? r.statuts['Dossier final'] : 'Non reçu', paiement: r.statuts ? r.statuts['Paiement'] : '', confirmation: r.statuts ? r.statuts['Confirmation'] : 'En attente',
    alerte: '', email_a_envoyer: !!(r.email_pret && !r.email_pret.bloque), origine: 'Invitée' };
  if (envoi && envoi.ok) { item.email_a_envoyer = false; item.confirmation = item.confirmation; }
  return { ok: true, id: id, item: item, avertissements: avertissements, statuts: r.statuts, email_pret: envoi && envoi.ok ? null : r.email_pret, envoi: envoi, doublon_confirme: existants.length > 0 };
}
// m2.21 : l'email « Ta place est confirmée » montré dans « Ajouter une personne », AVANT de créer la fiche (rien n'est écrit).
// Le lien personnel n'existe pas encore : il apparaît comme {lien_personnel} et il est rempli à l'envoi.
const EQ_LIEN_APERCU = '{lien_personnel}';
function eqPersonneEmailApercu_(data) {
  const pole = clean_(data.pole);
  if (CATEGORIES.indexOf(pole) < 0 || pole === POLE_BENEVOLE) return { ok: false, error: 'Choisis un pôle dans la liste.' };
  const prenom = clean_(data.prenom).slice(0, 80) || 'Prénom', nom = clean_(data.nom).slice(0, 80);
  const duoPossible = ['Artisan', 'Bien-être', 'Services'].indexOf(pole) >= 0;
  const ligne = { id: '', 'Pôle': pole, 'Prénom': prenom, 'Nom': nom, 'Projet': (prenom + ' ' + nom).trim(), 'Email': clean_(data.email) || 'adresse@exemple.org',   // m2.22 : l'aperçu se montre avant que l'email soit tapé
    'Formule': (duoPossible && clean_(data.formule) === 'Duo') ? 'Duo' : 'Individuel',
    'Origine': 'Invitée', __lien_apercu: EQ_LIEN_APERCU, __contrat_apercu: true };
  const types = typesAtelier_();
  if (pole === 'Atelier' && types.actif && String(data.type_atelier) === '2') ligne['Formule'] = types.nom2;
  const typesVue = pole === 'Atelier' && types.actif ? { nom1: types.nom1, nom2: types.nom2 } : null;   // m2.22 : le choix du type dans « Ajouter une personne »
  if (pole === 'Restauration') ligne.__food_type = clean_(data.food_type);
  const em = construireEmail_('acceptee', ligne);
  if (em.erreur) return { ok: true, complet: false, manque: String(em.erreur), objet: '', corps: '', types: typesVue };
  return { ok: true, complet: true, objet: String(em.options.subject || '').replace(/^\[TEST pour [^\]]*\] /, ''), corps: String(em.options.body || ''), reel: !!em.reel, types: typesVue };
}
function eqContratPersonneRetirer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const c = lireContratPersonne_(id);
  if (!c) return { ok: false, error: "Aucun contrat n'est ajouté pour cette personne." };
  classeur_().getSheetByName(P_TABS.CONTRATS).deleteRow(c.ligne);   // le fichier reste dans le Drive, seul le lien est retiré
  eqJournalReglage_('Équipe', 'Contrat retiré', c.nom, '');
  return { ok: true, contrat_joint: null, email_pret: eqEmailPret_(id) };
}

// ---------- Administration : mot de passe à part, défini par Holly depuis le menu du Sheet ----------
function eqAdminHash_(mdp, sel) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mantra-admin|' + sel + '|' + String(mdp)));
}
function eqAdminDefini_() {
  return !!PropertiesService.getScriptProperties().getProperty('admin_hash');
}
function eqAdminValide_(jeton) {
  const attendu = PropertiesService.getScriptProperties().getProperty('admin_hash');
  if (!/^[a-f0-9]{64}$/.test(jeton)) return false;
  const v = CacheService.getScriptCache().get('eq_admin_' + jeton);
  return (!!attendu && v === attendu) || v === EQ_ADMIN_PAR_ACCES;   // m2.28 : ouvert par l'accès de l'administratrice
}
const EQ_ADMIN_PAR_ACCES = 'acces-administratrice';
function eqAdminOuvrirParAcces_() {
  const jeton = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('eq_admin_' + jeton, EQ_ADMIN_PAR_ACCES, EQ_ADMIN_SESSION_SECONDES);
  eqJournalReglage_('Administratrice', 'Administration ouverte (son accès)', '', 'ouverte');
  return { ok: true, admin_token: jeton, duree_minutes: EQ_ADMIN_SESSION_SECONDES / 60, par_acces: true };
}
function eqAdminLogin_(motDePasse) {
  const props = PropertiesService.getScriptProperties();
  const attendu = props.getProperty('admin_hash');
  if (!attendu) return { ok: false, error: "Le mot de passe administrateur n'est pas défini. Dans le Sheet : menu Portail > Définir le mot de passe administrateur." };
  const cache = CacheService.getScriptCache();
  if (cache.get('eq_admin_bloque')) return { ok: false, bloque: true, error: "Trop d'essais. Réessaie dans 15 minutes." };
  if (motDePasse && eqAdminHash_(motDePasse, props.getProperty('admin_sel') || '') === attendu) {
    cache.remove('eq_admin_echecs');
    const jeton = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    cache.put('eq_admin_' + jeton, attendu, EQ_ADMIN_SESSION_SECONDES);
    eqJournalReglage_('Administrateur', 'Connexion administrateur', '', 'ouverte');
    return { ok: true, admin_token: jeton, duree_minutes: EQ_ADMIN_SESSION_SECONDES / 60 };
  }
  Utilities.sleep(1000);
  const echecs = Number(cache.get('eq_admin_echecs') || 0) + 1;
  if (echecs >= EQ_MAX_ECHECS) {
    cache.put('eq_admin_bloque', '1', EQ_BLOCAGE_SECONDES);
    cache.remove('eq_admin_echecs');
    eqJournalReglage_('Inconnu', 'Connexion administrateur', '', "bloquée après 5 essais");
    return { ok: false, bloque: true, error: "Trop d'essais. Réessaie dans 15 minutes." };
  }
  cache.put('eq_admin_echecs', String(echecs), EQ_BLOCAGE_SECONDES);
  return { ok: false, error: 'Mot de passe administrateur incorrect.' };
}
function eqAdminLire_() {
  const r = lireReglages_();
  return {
    ok: true,
    valeurs: {
      mode_envoi: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST',
      icone_app: String(r.icone_app || ''), icone_fond: String(r.icone_fond || '#FFFFFF'), email_test: String(r.email_test || ''), nom_expediteur: String(r.nom_expediteur || ''), edition: String(r.edition || FESTIVAL),
      mot_de_passe_equipe: String(r.mot_de_passe_equipe || ''), logo_portail: String(r.logo_portail || ''), image_accueil: String(r.image_accueil || ''),
      couleur_principale: String(r.couleur_principale || ''), couleur_secondaire: String(r.couleur_secondaire || ''), couleur_accent: String(r.couleur_accent || ''),
      nom_app: String(r.nom_app || ''), logo_dans_emails: String(r.logo_dans_emails || 'OUI').trim().toUpperCase() === 'NON' ? 'NON' : 'OUI'
    }
  };
}
function eqAdminEcrire_(cle, valeur) {
  const type = EQ_REGLAGES_ADMIN[cle];
  if (!type) return { ok: false, error: 'Ce réglage ne peut pas être changé ici.' };
  const v = eqValiderValeur_(type, valeur);
  if (!v.ok) return { ok: false, error: v.error, cle: cle };
  if (cle === 'mot_de_passe_equipe' && !String(v.valeur).trim() && !eqComptesLire_().some(function (c) { return c.role === 'maitre'; })) return { ok: false, error: "Crée d'abord ton propre compte organisatrice principale : sans lui, personne ne pourrait plus voir tout le Portail.", cle: cle };
  const avant = eqEcrireReglage_(cle, v.valeur);
  if (String(avant) !== String(v.valeur)) eqJournalReglage_('Administrateur', cle, avant, v.valeur);
  return Object.assign(eqAdminLire_(), { ok: true, enregistre: true, deconnecte: cle === 'mot_de_passe_equipe' && String(avant) !== v.valeur });
}


// =====================================================================
// SAUVEGARDES : copie complète du Sheet dans Drive, rotation automatique et retour en arrière
// - Les copies sont rangées dans le dossier « Sauvegardes du Portail » (dans le dossier principal du festival).
// - Rotation des copies automatiques : 7 quotidiennes, puis 4 hebdomadaires, puis 3 mensuelles. Les copies faites avant une
//   restauration, avant une nouvelle édition ou à la main ne sont jamais supprimées toutes seules.
// - Restaurer remet les ONGLETS DE DONNÉES (candidatures, suivi, journal, participants...) tels qu'ils étaient. Les réglages
//   restent, sauf si on le demande. Une copie de sécurité de l'état actuel est faite juste avant.
// =====================================================================
const EQ_DOSSIER_SAUVEGARDES = 'Sauvegardes du Portail';
const EQ_SAUV_QUOTIDIENNES = 7, EQ_SAUV_HEBDOMADAIRES = 4, EQ_SAUV_MENSUELLES = 3;
const EQ_PHRASE_RESTAURER = 'RESTAURER';
const EQ_TYPE_AUTO = 'quotidienne';

function eqDossierSauvegardes_() { return subfolder_(racineEdition_(), EQ_DOSSIER_SAUVEGARDES); }

function eqSauvegardeCreer_(type) {
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm').replace(':', 'h');
  const nom = 'Sauvegarde ' + maintenant + ' [' + type + ']';
  const copie = DriveApp.getFileById(edition_().sheetId).makeCopy(nom, eqDossierSauvegardes_());
  return { id: copie.getId(), nom: nom, type: type };
}

// « Sauvegarde 2026-10-27 03h00 [quotidienne] » : le nom porte la date et le type, la rotation ne dépend de rien d'autre.
function eqSauvegardeAnalyserNom_(nom) {
  const m = /^Sauvegarde (\d{4})-(\d{2})-(\d{2}) (\d{2})h(\d{2}) \[(.+)\]$/.exec(String(nom));
  if (!m) return null;
  return { iso: m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5], date: m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] + ':' + m[5], type: m[6] };
}
function eqSauvegardeListe_() {
  const liste = [];
  const it = eqDossierSauvegardes_().getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const a = eqSauvegardeAnalyserNom_(f.getName());
    if (a) liste.push({ id: f.getId(), nom: f.getName(), iso: a.iso, date: a.date, type: a.type });
  }
  liste.sort(function (x, y) { return x.iso < y.iso ? 1 : (x.iso > y.iso ? -1 : 0); });
  return liste;
}
function eqSemaineIso_(iso) {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
  const jour = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - jour);
  const debut = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return d.getUTCFullYear() + '-S' + Math.ceil(((d - debut) / 86400000 + 1) / 7);
}
// Quelles copies automatiques garder ? (la liste est triée de la plus récente à la plus ancienne)
function eqSauvegardeAGarder_(autos) {
  const garder = {};
  autos.slice(0, EQ_SAUV_QUOTIDIENNES).forEach(function (b) { garder[b.id] = true; });
  const parGroupe = function (liste, cle, max) {
    const vus = {}; let n = 0;
    liste.forEach(function (b) { const k = cle(b); if (!vus[k] && n < max) { vus[k] = true; n++; garder[b.id] = true; } });
  };
  const reste = autos.slice(EQ_SAUV_QUOTIDIENNES);
  parGroupe(reste, function (b) { return eqSemaineIso_(b.iso); }, EQ_SAUV_HEBDOMADAIRES);
  // Les mensuelles : la dernière de chacun des mois PLUS ANCIENS que les hebdomadaires, sans reprendre une semaine déjà gardée.
  const gardees = reste.filter(function (b) { return garder[b.id]; });
  const semaines = {}; gardees.forEach(function (b) { semaines[eqSemaineIso_(b.iso)] = true; });
  const moisLimite = gardees.length ? gardees[gardees.length - 1].iso.slice(0, 7) : '';
  parGroupe(reste.filter(function (b) { return !garder[b.id] && !semaines[eqSemaineIso_(b.iso)] && b.iso.slice(0, 7) < moisLimite; }), function (b) { return b.iso.slice(0, 7); }, EQ_SAUV_MENSUELLES);
  return garder;
}
function eqSauvegardeRotation_() {
  const autos = eqSauvegardeListe_().filter(function (b) { return b.type === EQ_TYPE_AUTO; });
  if (autos.length < 2) return 0;
  const garder = eqSauvegardeAGarder_(autos);
  let supprimes = 0;
  autos.forEach(function (b) { if (!garder[b.id]) { DriveApp.getFileById(b.id).setTrashed(true); supprimes++; } });
  return supprimes;
}
// Lancée toute seule chaque nuit par le déclencheur.
function sauvegardeQuotidienne() {
  // Une sauvegarde par édition qui n'est pas archivée (une édition archivée a eu sa dernière sauvegarde en étant archivée).
  const eds = editionsLire_().filter(function (x) { return x.statut !== 'archivee'; });
  if (eds.length > 1) { eds.forEach(function (ed) { choisirEdition_(ed.id); sauvegardeEdition_(); }); return; }
  sauvegardeEdition_();
}
function sauvegardeEdition_() {
  const props = PropertiesService.getScriptProperties();
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  try {
    const s = eqSauvegardeCreer_(EQ_TYPE_AUTO);
    const supprimes = eqSauvegardeRotation_();
    props.setProperty(cleProp_('sauvegarde_derniere'), JSON.stringify({ ok: true, date: quand, nom: s.nom, supprimes: supprimes }));
  } catch (err) {
    props.setProperty(cleProp_('sauvegarde_derniere'), JSON.stringify({ ok: false, date: quand, erreur: String(err && err.message ? err.message : err).slice(0, 200) }));
    throw err;   // Google prévient le propriétaire du script quand un déclencheur échoue
  }
}
function sauvegardeMaintenant() {
  const ui = SpreadsheetApp.getUi();
  try { const s = eqSauvegardeCreer_('manuelle'); ui.alert('Sauvegarde faite : ' + s.nom + '\nElle est dans le dossier « ' + EQ_DOSSIER_SAUVEGARDES + ' ».'); }
  catch (err) { ui.alert('La sauvegarde a échoué : ' + String(err && err.message ? err.message : err).slice(0, 160)); }
}
function eqSauvegardeAutoActive_() {
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'sauvegardeQuotidienne'; });
}
function eqSauvegardeAutoRegler_(actif) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sauvegardeQuotidienne') ScriptApp.deleteTrigger(t); });
  if (actif) ScriptApp.newTrigger('sauvegardeQuotidienne').timeBased().everyDays(1).atHour(3).create();
}
function eqSauvegardesLire_() {
  let derniere = null;
  try { derniere = JSON.parse(PropertiesService.getScriptProperties().getProperty(cleProp_('sauvegarde_derniere')) || 'null'); } catch (err) { derniere = null; }
  return { ok: true, dossier_url: eqDossierSauvegardes_().getUrl(), sauvegardes: eqSauvegardeListe_(), auto: eqSauvegardeAutoActive_(), derniere: derniere,
    regles: { quotidiennes: EQ_SAUV_QUOTIDIENNES, hebdomadaires: EQ_SAUV_HEBDOMADAIRES, mensuelles: EQ_SAUV_MENSUELLES } };
}
function eqSauvegardeFaire_() {
  let s;
  try { s = eqSauvegardeCreer_('manuelle'); }
  catch (err) { return { ok: false, error: "La sauvegarde n'a pas pu être faite : " + String(err && err.message ? err.message : err).slice(0, 120) }; }
  eqJournalReglage_('Administrateur', 'Sauvegarde', '', s.nom);
  return Object.assign(eqSauvegardesLire_(), { fait: s.nom });
}
function eqSauvegardeAuto_(actif) {
  eqSauvegardeAutoRegler_(!!actif);
  eqJournalReglage_('Administrateur', 'Sauvegarde automatique', actif ? 'désactivée' : 'activée', actif ? 'activée' : 'désactivée');
  return eqSauvegardesLire_();
}
// Ce qui serait remis : pour chaque onglet de données, le nombre de lignes dans la sauvegarde et maintenant.
function eqSauvegardeDetail_(id) {
  const b = eqSauvegardeListe_().filter(function (x) { return x.id === String(id); })[0];
  if (!b) return { ok: false, error: 'Sauvegarde introuvable.' };
  let source;
  try { source = SpreadsheetApp.openById(b.id); } catch (err) { return { ok: false, error: "La sauvegarde n'a pas pu être ouverte." }; }
  const classeur = classeur_();
  const lignes = [];
  eqOngletsAVider_().forEach(function (nom) {
    const s = source.getSheetByName(nom), c = classeur.getSheetByName(nom);
    const avant = s ? Math.max(0, s.getLastRow() - 1) : null, actuel = c ? Math.max(0, c.getLastRow() - 1) : 0;
    if (avant !== null || actuel > 0) lignes.push({ onglet: nom, sauvegarde: avant, actuel: actuel });
  });
  return { ok: true, sauvegarde: b, lignes: lignes };
}
function eqSauvegardeRestaurer_(id, confirmation, avecReglages) {
  if (String(confirmation || '').trim() !== EQ_PHRASE_RESTAURER) return { ok: false, error: 'Écris exactement « ' + EQ_PHRASE_RESTAURER + ' » pour confirmer.' };
  const b = eqSauvegardeListe_().filter(function (x) { return x.id === String(id); })[0];
  if (!b) return { ok: false, error: 'Cette sauvegarde est introuvable dans le dossier des sauvegardes.' };
  let source;
  try { source = SpreadsheetApp.openById(b.id); } catch (err) { return { ok: false, error: "La sauvegarde n'a pas pu être ouverte : rien n'a été restauré." }; }
  // 1. La copie de sécurité de l'état actuel d'abord. Si elle échoue, rien n'est touché.
  let securite;
  try { securite = eqSauvegardeCreer_('avant restauration'); }
  catch (err) { return { ok: false, error: "La copie de sécurité n'a pas pu être faite : rien n'a été restauré. " + String(err && err.message ? err.message : err).slice(0, 120) }; }
  // 2. Les onglets de données (et les réglages si demandé) reprennent le contenu de la sauvegarde.
  const classeur = classeur_();
  const noms = eqOngletsAVider_().concat(avecReglages ? [P_TABS.REGLAGES, P_TABS.POLES, P_TABS.TEXTES, P_TABS.TEXTES_POLE] : []);
  const faits = [];
  noms.forEach(function (nom) {
    const s = source.getSheetByName(nom);
    if (!s) return;
    let c = classeur.getSheetByName(nom);
    if (!c) c = classeur.insertSheet(nom);
    const v = s.getDataRange().getValues();
    c.clearContents();   // les listes déroulantes et la mise en forme restent
    if (v.length && v[0].length) c.getRange(1, 1, v.length, v[0].length).setValues(v);
    faits.push({ onglet: nom, lignes: Math.max(0, v.length - 1) });
  });
  // 3. Les emails « prêts » de la sauvegarde ont peut-être déjà été envoyés depuis : on les annule pour ne rien envoyer en double.
  let annules = 0;
  const journal = classeur.getSheetByName(P_TABS.JOURNAL);
  if (journal) { emailsEnAttente_().forEach(function (e) { journal.getRange(e.numero, 7, 1, 2).setValues([['Annulé', 'Annulé après une restauration']]); annules++; }); journalInvalider_(); }
  invaliderConfig_();
  eqJournalReglage_('Administrateur', 'Restauration', b.nom, 'copie de sécurité : ' + securite.nom + (avecReglages ? ' (réglages inclus)' : ''));
  return { ok: true, restaure: b.nom, securite: securite.nom, onglets: faits, emails_annules: annules, reglages: !!avecReglages };
}
// Consultation d'un IBAN : réservée à la session administrateur, et chaque consultation est notée (sans l'IBAN) dans le journal des réglages.
function eqIbanLire_(id, qui) {
  const r = lireIban_(id);
  if (!r) return { ok: false, error: "Aucun IBAN n'est enregistré pour cette personne." };
  const s = trouverSuivi_(id);
  eqJournalReglage_(qui || 'Administrateur', 'IBAN consulté', '', (s ? s['Projet'] : id) + ' (' + id + ')');
  return { ok: true, iban: ibanFormater_(r.iban), maj: r.maj };
}
function eqSauvegardeSupprimer_(id) {
  const liste = eqSauvegardeListe_();
  const b = liste.filter(function (x) { return x.id === String(id); })[0];
  if (!b) return { ok: false, error: 'Sauvegarde introuvable.' };
  if (b.type === EQ_TYPE_AUTO) return { ok: false, error: 'Les sauvegardes automatiques sont supprimées toutes seules par la rotation.' };
  if (liste.length < 2) return { ok: false, error: 'Dernière sauvegarde : elle est gardée.' };
  DriveApp.getFileById(b.id).setTrashed(true);
  eqJournalReglage_('Administrateur', 'Sauvegarde supprimée', b.nom, '');
  return eqSauvegardesLire_();
}

// ====================================================================
// PROGRAMME : planning, lieux, infos pratiques, contacts utiles, et publication pour l'app des festivaliers.
// Réservé aux organisatrices principales (le serveur refuse aux référentes). Les fiches viennent du Portail : on ne saisit que QUAND et OÙ.
// ====================================================================
const ONGLET_PLANNING = 'Planning', ONGLET_LIEUX = 'Lieux', ONGLET_INFOS = 'Infos', ONGLET_CONTACTS = 'Contacts', ONGLET_PROGRAMME_PUBLIE = 'Programme publié';
const PLANNING_ENTETES = ['Id créneau', 'Id fiche', 'Intervention', 'Jour', 'Début', 'Fin', 'Id lieu', 'Sur inscription', 'Places', 'Statut', 'Note publique', 'Visible dans l’app', 'Créé le', 'Modifié le'];
const LIEUX_ENTETES = ['Id lieu', 'Nom', 'Description', 'Accès', 'Ordre'];
const INFOS_ENTETES = ['Id info', 'Titre', 'Texte', 'Ordre', 'Visible dans l’app'];
const CONTACTS_ENTETES = ['Id contact', 'Nom', 'Rôle', 'Téléphone', 'Visible dans l’app', 'Ordre'];
const STATUTS_CRENEAU = ['prévu', 'modifié', 'annulé'];
const POLES_PLANNING = ['Artiste', 'Atelier'];
const LIB_DESC_ATELIER = 'Intention et description de l’atelier';

function progMaintenant_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm:ss'); }
function progId_(prefixe) { return prefixe + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
// (Le Sheet met une apostrophe devant un texte qui commence par = + - @ pour qu'il ne devienne jamais une formule : on l'enlève à la lecture.)
function progTexte_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/^'(?=[=+\-@])/, '').trim().slice(0, max); }
function progLigneUnique_(v, max) { return progTexte_(v, max * 2).replace(/\s*[\r\n]+\s*/g, ' ').slice(0, max); }
function progFeuille_(nom, entetes) {
  const classeur = classeur_();
  let f = classeur.getSheetByName(nom);
  if (!f) { f = classeur.insertSheet(nom); f.appendRow(entetes); }
  return f;
}
function progLire_(nom, entetes) {
  const f = progFeuille_(nom, entetes);
  if (f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues().map(function (v, i) {
    const o = { _ligne: i + 2 };
    entetes.forEach(function (h, k) { o[h] = String(v[k] === undefined || v[k] === null ? '' : v[k]); });
    return o;
  }).filter(function (o) { return o[entetes[0]]; });
}
// Dernier changement du programme. Dans la même seconde qu'une publication, on le marque « juste après » (~) pour que « changements non publiés » reste juste.
function progToucher_() {
  const props = PropertiesService.getScriptProperties(), maintenant = progMaintenant_(), date = props.getProperty(cleProp_('programme_date')) || '';
  props.setProperty(cleProp_('programme_modifie'), date && maintenant <= date ? date + '~' : maintenant);
}
function progEcrireLigne_(nom, entetes, objet, ligne) {
  const f = progFeuille_(nom, entetes);
  const cible = ligne || Math.max(f.getLastRow() + 1, 2);
  const plage = f.getRange(cible, 1, 1, entetes.length);
  plage.setNumberFormat('@');   // les heures et les dates restent du texte : Sheets ne les transforme pas
  plage.setValues([entetes.map(function (h) { return objet[h] === undefined ? '' : String(objet[h]); })]);
  progToucher_();
}
function progSupprimer_(nom, entetes, id, vue) {
  const trouve = progLire_(nom, entetes).filter(function (o) { return o[entetes[0]] === id; })[0];
  if (!trouve) return { ok: false, error: 'Élément introuvable : il a peut-être déjà été supprimé.' };
  progFeuille_(nom, entetes).deleteRow(trouve._ligne);
  progToucher_();
  const r = vue(); r.supprime = id; return r;
}
function progOrdre_(liste) { return String(liste.reduce(function (m, o) { return Math.max(m, +o['Ordre'] || 0); }, 0) + 1); }
function progBool_(v) { return v === true || String(v).toUpperCase() === 'OUI' || String(v) === 'true'; }
function progIsoJour_(valeur) {
  if (valeur instanceof Date) return Utilities.formatDate(valeur, 'Europe/Paris', 'yyyy-MM-dd');
  const v = String(valeur || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}
// Les jours du festival : du premier au dernier jour des réglages (sans dates réglées : le jour même).
function progJours_() {
  const r = lireReglages_();
  const debut = progIsoJour_(r.premier_jour) || progIsoJour_(r.dernier_jour) || Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'), fin = progIsoJour_(r.dernier_jour) || debut;
  const jours = [];
  for (let t = Date.parse(debut + 'T12:00:00Z'), n = 0; t <= Date.parse(fin + 'T12:00:00Z') && n < 31; t += 86400000, n++) jours.push(new Date(t).toISOString().slice(0, 10));
  return jours;
}
function progMinutes_(hhmm) { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm)); return m ? (+m[1]) * 60 + (+m[2]) : -1; }
function progJourIndex_(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso)); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : -1; }
// Un créneau en minutes « absolues » : une fin avant le début veut dire « après minuit » (le jour suivant).
function progIntervalle_(c) {
  const j = progJourIndex_(c['Jour']), d = progMinutes_(c['Début']), f = progMinutes_(c['Fin']);
  if (j < 0 || d < 0 || f < 0) return null;
  return { debut: j * 1440 + d, fin: j * 1440 + f + (f < d ? 1440 : 0), apresMinuit: f < d, egal: f === d };
}
// Les fiches qu'on peut placer : artistes et ateliers ACCEPTÉS. Un atelier se place intervention par intervention (celles qui sont acceptées).
function progReponsesAteliers_() {
  const sortie = {}, f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  if (!f || f.getLastRow() < 2) return sortie;
  const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); }), iId = entetes.indexOf('id');
  if (iId < 0) return sortie;
  f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues().forEach(function (l) {
    const o = {}; entetes.forEach(function (h, k) { o[h] = String(l[k] === undefined || l[k] === null ? '' : l[k]).trim(); });
    sortie[String(l[iId])] = o;
  });
  return sortie;
}
function progDecisionsToutes_() {
  const sortie = {}, f = classeur_().getSheetByName(ONGLET_INTERVENTIONS);
  if (!f || f.getLastRow() < 2) return sortie;
  f.getRange(2, 1, f.getLastRow() - 1, 3).getValues().forEach(function (l) {
    const id = String(l[0]); if (!sortie[id]) sortie[id] = { 1: 'À étudier', 2: 'À étudier' };
    if (DECISIONS_INTERVENTION.indexOf(String(l[2])) >= 0 && (+l[1] === 1 || +l[1] === 2)) sortie[id][+l[1]] = String(l[2]);
  });
  return sortie;
}
function progInterventions_(rep, decisions) {
  const val = function (lib) { return String(rep[lib] || '').trim(); };
  const nombre = /^2/.test(val(LIB_INTERVENTIONS)) ? 2 : 1, meme = nombre === 2 && val(LIB_MEME_ATELIER) === 'Oui';
  const dec = decisions || { 1: 'À étudier', 2: 'À étudier' };
  const t1 = val(LIB_TITRE_ATELIER), d1 = val(LIB_DESC_ATELIER);
  const items = [{ num: 1, titre: t1, description: d1, decision: dec[1] }];
  if (nombre === 2) items.push({ num: 2, titre: meme ? t1 : val(LIB_DEUXIEME + LIB_TITRE_ATELIER), description: meme ? d1 : val(LIB_DEUXIEME + LIB_DESC_ATELIER), decision: dec[2] });
  return items;
}
function progFiches_() {
  const lignesTab = {};
  POLES_PLANNING.forEach(function (pole) { eqLireOnglet_(TABS[pole]).forEach(function (o) { lignesTab[String(o.submission_id)] = o; }); });
  let reponses = null, decisions = null;
  return eqSuiviLignes_().filter(function (l) { return POLES_PLANNING.indexOf(String(l['Pôle'])) >= 0 && l['Sélection'] === 'Accepté'; }).map(function (l) {
    const o = lignesTab[String(l.id)] || null;
    const f = { id: String(l.id), pole: String(l['Pôle']), nom: String((o && o.name) || l['Projet'] || ''), interventions: [], _ligne: o };
    if (f.pole === 'Atelier') {
      if (!reponses) { reponses = progReponsesAteliers_(); decisions = progDecisionsToutes_(); }
      progInterventions_(reponses[f.id] || {}, decisions[f.id]).forEach(function (it) { if (it.decision === 'Accepté') f.interventions.push(it); });
    }
    return f;
  });
}
function progLibelleCreneau_(c, fiche) {
  if (!fiche) return '(fiche introuvable ou plus acceptée)';
  const it = fiche.interventions.filter(function (x) { return String(x.num) === String(c['Intervention']); })[0];
  return fiche.nom + (it && it.titre ? ' : ' + it.titre : '');
}
// Les alertes : rouge = à corriger, jaune = à savoir.
function progAlertes_(creneaux, fichesParId, lieuxParId, jours) {
  const par = {}, ajouter = function (id, niveau, texte) { (par[id] = par[id] || []).push({ niveau: niveau, texte: texte }); };
  const actifs = [];
  creneaux.forEach(function (c) {
    const id = c['Id créneau'], iv = progIntervalle_(c);
    if (!iv) { ajouter(id, 'rouge', 'Jour ou heure invalide.'); return; }
    if (iv.egal) ajouter(id, 'rouge', 'La fin est égale au début.');
    else if (iv.apresMinuit) ajouter(id, 'jaune', 'Finit après minuit (le jour suivant).');
    if (!c['Id lieu'] || !lieuxParId[c['Id lieu']]) ajouter(id, 'rouge', 'Lieu manquant.');
    if (jours.indexOf(c['Jour']) < 0) ajouter(id, 'jaune', 'Ce jour est en dehors des dates du festival.');
    if (!fichesParId[c['Id fiche']]) ajouter(id, 'rouge', 'La fiche n’est plus acceptée.');
    if (c['Statut'] !== 'annulé' && !iv.egal) actifs.push({ c: c, iv: iv });
  });
  for (let i = 0; i < actifs.length; i++) for (let j = i + 1; j < actifs.length; j++) {
    const a = actifs[i], b = actifs[j];
    if (!(a.iv.debut < b.iv.fin && b.iv.debut < a.iv.fin)) continue;
    const ida = a.c['Id créneau'], idb = b.c['Id créneau'], na = progLibelleCreneau_(a.c, fichesParId[a.c['Id fiche']]), nb = progLibelleCreneau_(b.c, fichesParId[b.c['Id fiche']]);
    if (a.c['Id lieu'] && a.c['Id lieu'] === b.c['Id lieu']) { ajouter(ida, 'rouge', 'Chevauche « ' + nb + ' » au même lieu.'); ajouter(idb, 'rouge', 'Chevauche « ' + na + ' » au même lieu.'); }
    else if (a.c['Id fiche'] === b.c['Id fiche']) { ajouter(ida, 'rouge', 'Même personne à deux endroits en même temps : « ' + nb + ' ».'); ajouter(idb, 'rouge', 'Même personne à deux endroits en même temps : « ' + na + ' ».'); }
  }
  return par;
}
function progPublicationEtat_() {
  const props = PropertiesService.getScriptProperties();
  const version = +props.getProperty(cleProp_('programme_version')) || 0, date = props.getProperty(cleProp_('programme_date')) || '', modifie = props.getProperty(cleProp_('programme_modifie')) || '';
  return { version: version, date: date, non_publie: !!modifie && (!date || modifie > date) };
}
function progPlanningVue_() {
  const fiches = progFiches_(), lieux = progLire_(ONGLET_LIEUX, LIEUX_ENTETES), creneaux = progLire_(ONGLET_PLANNING, PLANNING_ENTETES), jours = progJours_();
  const fichesParId = {}, lieuxParId = {};
  fiches.forEach(function (f) { fichesParId[f.id] = f; });
  lieux.forEach(function (l) { lieuxParId[l['Id lieu']] = l; });
  const alertes = progAlertes_(creneaux, fichesParId, lieuxParId, jours);
  const places = {};
  creneaux.forEach(function (c) { places[c['Id fiche'] + '|' + (c['Intervention'] || '')] = true; });
  const nonPlaces = [];
  fiches.forEach(function (f) {
    if (f.pole === 'Atelier' && f.interventions.length) f.interventions.forEach(function (it) { if (!places[f.id + '|' + it.num]) nonPlaces.push({ id: f.id, nom: f.nom, pole: f.pole, intervention: it.num, titre: it.titre }); });
    else if (!places[f.id + '|']) nonPlaces.push({ id: f.id, nom: f.nom, pole: f.pole, intervention: '', titre: '' });
  });
  return {
    ok: true, jours: jours,
    fiches: fiches.map(function (f) { return { id: f.id, pole: f.pole, nom: f.nom, interventions: f.interventions.map(function (it) { return { num: it.num, titre: it.titre }; }) }; }),
    lieux: lieux.map(function (l) { return { id: l['Id lieu'], nom: l['Nom'] }; }),
    creneaux: creneaux.map(function (c) {
      return { id: c['Id créneau'], fiche: c['Id fiche'], intervention: c['Intervention'], jour: c['Jour'], debut: c['Début'], fin: c['Fin'], lieu: c['Id lieu'],
        lieu_nom: lieuxParId[c['Id lieu']] ? lieuxParId[c['Id lieu']]['Nom'] : '', inscription: progBool_(c['Sur inscription']), places: c['Places'], statut: c['Statut'], note: c['Note publique'],
        visible: progBool_(c['Visible dans l’app']), nom: progLibelleCreneau_(c, fichesParId[c['Id fiche']]), alertes: alertes[c['Id créneau']] || [] };
    }),
    non_places: nonPlaces, publication: progPublicationEtat_()
  };
}
function progCreneauEcrire_(d) {
  const fiches = progFiches_(), fiche = fiches.filter(function (f) { return f.id === clean_(d.fiche); })[0];
  if (!fiche) return { ok: false, error: 'Choisis une fiche acceptée dans la liste.' };
  let intervention = '';
  if (fiche.pole === 'Atelier') {
    intervention = String(d.intervention || '').trim();
    if (!fiche.interventions.some(function (it) { return String(it.num) === intervention; })) return { ok: false, error: 'Choisis une intervention acceptée de cet atelier.' };
  }
  const jour = progIsoJour_(d.jour);
  if (!jour) return { ok: false, error: 'Choisis le jour.' };
  if (progMinutes_(d.debut) < 0) return { ok: false, error: 'L’heure de début doit être au format 20:30.' };
  if (progMinutes_(d.fin) < 0) return { ok: false, error: 'L’heure de fin doit être au format 22:00.' };
  const lieuId = clean_(d.lieu);
  if (lieuId && !progLire_(ONGLET_LIEUX, LIEUX_ENTETES).some(function (l) { return l['Id lieu'] === lieuId; })) return { ok: false, error: 'Ce lieu n’existe pas (il a peut-être été supprimé).' };
  const statut = d.statut ? String(d.statut) : 'prévu';
  if (STATUTS_CRENEAU.indexOf(statut) < 0) return { ok: false, error: 'Statut inconnu : prévu, modifié ou annulé.' };
  const inscription = progBool_(d.inscription);
  let places = '';
  if (inscription) {
    places = String(d.places === undefined || d.places === null ? '' : d.places).trim();
    if (!/^\d{1,4}$/.test(places) || +places < 1) return { ok: false, error: 'Indique le nombre de places (un nombre de 1 à 9999).' };
  }
  const existant = clean_(d.id) ? progLire_(ONGLET_PLANNING, PLANNING_ENTETES).filter(function (c) { return c['Id créneau'] === clean_(d.id); })[0] : null;
  if (clean_(d.id) && !existant) return { ok: false, error: 'Ce créneau n’existe plus : recharge la page.' };
  const maintenant = progMaintenant_();
  const ligne = { 'Id créneau': existant ? existant['Id créneau'] : progId_('cr-'), 'Id fiche': fiche.id, 'Intervention': intervention, 'Jour': jour, 'Début': String(d.debut), 'Fin': String(d.fin), 'Id lieu': lieuId, 'Sur inscription': inscription ? 'OUI' : 'NON', 'Places': places, 'Statut': statut, 'Note publique': progLigneUnique_(d.note, 200), 'Visible dans l’app': progBool_(d.visible) ? 'OUI' : 'NON', 'Créé le': existant ? existant['Créé le'] : maintenant, 'Modifié le': maintenant };
  progEcrireLigne_(ONGLET_PLANNING, PLANNING_ENTETES, ligne, existant ? existant._ligne : 0);
  const r = progPlanningVue_(); r.creneau_id = ligne['Id créneau']; return r;
}
// ---- Lieux, infos, contacts
function progLieuxVue_() {
  return {
    ok: true,
    lieux: progLire_(ONGLET_LIEUX, LIEUX_ENTETES).map(function (l) { return { id: l['Id lieu'], nom: l['Nom'], description: l['Description'], acces: l['Accès'] }; }),
    infos: progLire_(ONGLET_INFOS, INFOS_ENTETES).map(function (i) { return { id: i['Id info'], titre: i['Titre'], texte: i['Texte'], visible: progBool_(i['Visible dans l’app']) }; }),
    contacts: progLire_(ONGLET_CONTACTS, CONTACTS_ENTETES).map(function (c) { return { id: c['Id contact'], nom: c['Nom'], role: c['Rôle'], telephone: c['Téléphone'], visible: progBool_(c['Visible dans l’app']) }; }),
    publication: progPublicationEtat_()
  };
}
function progEcrireTable_(nom, entetes, prefixe, idEnvoye, construire) {
  const toutes = progLire_(nom, entetes), existant = idEnvoye ? toutes.filter(function (o) { return o[entetes[0]] === idEnvoye; })[0] : null;
  if (idEnvoye && !existant) return { ok: false, error: 'Cet élément n’existe plus : recharge la page.' };
  const ligne = construire(existant, toutes);
  if (typeof ligne === 'string') return { ok: false, error: ligne };
  ligne[entetes[0]] = existant ? existant[entetes[0]] : progId_(prefixe);
  progEcrireLigne_(nom, entetes, ligne, existant ? existant._ligne : 0);
  const r = progLieuxVue_(); r.element_id = ligne[entetes[0]]; return r;
}
function progLieuEcrire_(d) {
  return progEcrireTable_(ONGLET_LIEUX, LIEUX_ENTETES, 'lx-', clean_(d.id), function (existant, toutes) {
    const nom = progLigneUnique_(d.nom, 80);
    if (!nom) return 'Donne un nom au lieu.';
    return { 'Nom': nom, 'Description': progTexte_(d.description, 400), 'Accès': progLigneUnique_(d.acces, 120), 'Ordre': existant ? existant['Ordre'] : progOrdre_(toutes) };
  });
}
function progLieuSupprimer_(id) {
  const n = progLire_(ONGLET_PLANNING, PLANNING_ENTETES).filter(function (c) { return c['Id lieu'] === id; }).length;
  if (n) return { ok: false, error: 'Ce lieu est utilisé par ' + n + ' créneau' + (n > 1 ? 'x' : '') + '. Change d’abord leur lieu.' };
  return progSupprimer_(ONGLET_LIEUX, LIEUX_ENTETES, id, progLieuxVue_);
}
function progInfoEcrire_(d) {
  return progEcrireTable_(ONGLET_INFOS, INFOS_ENTETES, 'in-', clean_(d.id), function (existant, toutes) {
    const titre = progLigneUnique_(d.titre, 80), texte = progTexte_(d.texte, 2000);
    if (!titre) return 'Donne un titre à l’info.';
    if (!texte) return 'Écris le texte de l’info.';
    return { 'Titre': titre, 'Texte': texte, 'Ordre': existant ? existant['Ordre'] : progOrdre_(toutes), 'Visible dans l’app': (d.visible === undefined ? true : progBool_(d.visible)) ? 'OUI' : 'NON' };
  });
}
function progContactEcrire_(d) {
  return progEcrireTable_(ONGLET_CONTACTS, CONTACTS_ENTETES, 'ct-', clean_(d.id), function (existant, toutes) {
    const nom = progLigneUnique_(d.nom, 80), role = progLigneUnique_(d.role, 80), tel = progLigneUnique_(d.telephone, 25);
    if (!nom) return 'Donne un nom au contact.';
    if (!/^[+0-9 ().-]{6,25}$/.test(tel)) return 'Le téléphone doit contenir 6 à 25 chiffres, espaces ou + . - ( ).';
    return { 'Nom': nom, 'Rôle': role, 'Téléphone': tel, 'Visible dans l’app': progBool_(d.visible) ? 'OUI' : 'NON', 'Ordre': existant ? existant['Ordre'] : progOrdre_(toutes) };   // caché de l'app tant qu'on ne coche pas
  });
}
// ---- Publication : ce qui part vers l'app est construit champ par champ (liste blanche). Jamais d'email, de téléphone personnel, de contrat, de montant ou de donnée interne.
function progLien_(v) { const t = progLigneUnique_(v, 300); return /^https:\/\/[^\s]+$/i.test(t) ? t : ''; }
function progInstagram_(v) { const t = progLigneUnique_(v, 300); return /^https:\/\/[^\s]+$/i.test(t) || /^@?[A-Za-z0-9._]{1,30}$/.test(t) ? t : ''; }
function progDossierPublic_() {
  const racine = racineEdition_(), it = racine.getFoldersByName('Programme public');
  const dossier = it.hasNext() ? it.next() : racine.createFolder('Programme public');
  dossier.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return dossier;
}
// La photo principale d'une fiche : le fichier « …-principale.jpg » du sous-dossier Photos du dossier Drive de la personne (à défaut, la première image).
function progPhotoSource_(ligne) {
  const m = String((ligne && ligne.drive_folder) || '').match(/folders\/([-\w]{6,})/);
  if (!m) return null;
  try {
    const dossierPhotos = eqSousDossier_(dossierMediasDe_(DriveApp.getFolderById(m[1])), 'Photos');
    if (!dossierPhotos) return null;
    const fichiers = eqFichiersImages_(dossierPhotos, /\.(jpe?g|png|webp)$/i);
    return fichiers.filter(function (f) { return /-principale\.(jpe?g|png|webp)$/i.test(f.getName()); })[0] || fichiers[0] || null;
  } catch (err) { return null; }
}
// Seule la copie est publique : l'original reste privé, dans le dossier de la personne.
function progCopierPhoto_(dossier, idFiche, source) {
  if (!source) return null;
  try {
    // Une copie déjà faite et de même taille est gardée (son adresse ne change pas d'une publication à l'autre) ; sinon on la refait.
    const nom = 'photo-' + idFiche + '.jpg', existantes = dossier.getFilesByName(nom);
    let copie = null;
    while (existantes.hasNext()) { const f = existantes.next(); if (!copie && f.getSize() === source.getSize()) copie = f; else f.setTrashed(true); }
    if (!copie) copie = source.makeCopy(nom, dossier);
    copie.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const id = copie.getId();
    return { id: id, url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w800' };
  } catch (err) { return null; }
}
function progFichePublique_(f, photo, reponses, decisions) {
  const o = f._ligne || {};
  if (f.pole === 'Artiste') {
    return { id: f.id, pole: 'Artiste', nom: progLigneUnique_(f.nom, 120), categorie: progLigneUnique_(o.artist_type, 80), sous_titre: progLigneUnique_(o.subtitle, 200), presentation: progTexte_(o.post_content, 6000), bio: progTexte_(o.bio, 6000), photo: photo, liens: { instagram: progInstagram_(o.instagram), site: progLien_(o.website), video: progLien_(o.video_url) } };
  }
  const interventions = progInterventions_(reponses[f.id] || {}, decisions[f.id]).filter(function (it) { return it.decision === 'Accepté'; }).map(function (it) { return { numero: it.num, intitule: progLigneUnique_(it.titre, 200), description: progTexte_(it.description, 6000) }; });
  return { id: f.id, pole: 'Atelier', nom: progLigneUnique_(f.nom, 120), photo: photo, interventions: interventions };
}
function progPublier_() {
  const fiches = progFiches_(), fichesParId = {}, lieux = progLire_(ONGLET_LIEUX, LIEUX_ENTETES), lieuxParId = {}, jours = progJours_();
  fiches.forEach(function (f) { fichesParId[f.id] = f; });
  lieux.forEach(function (l) { lieuxParId[l['Id lieu']] = l; });
  const tous = progLire_(ONGLET_PLANNING, PLANNING_ENTETES);
  const rouges = (function () { const a = progAlertes_(tous, fichesParId, lieuxParId, jours); let n = 0; Object.keys(a).forEach(function (k) { a[k].forEach(function (x) { if (x.niveau === 'rouge') n++; }); }); return n; })();
  const visibles = tous.filter(function (c) { return progBool_(c['Visible dans l’app']) && fichesParId[c['Id fiche']]; });
  const idsFiches = {}; visibles.forEach(function (c) { idsFiches[c['Id fiche']] = true; });
  const reponses = progReponsesAteliers_(), decisions = progDecisionsToutes_();
  const dossierPublic = Object.keys(idsFiches).length ? progDossierPublic_() : null, fichesPubliques = [], sansPhoto = [];
  Object.keys(idsFiches).forEach(function (id) {
    const f = fichesParId[id], photo = progCopierPhoto_(dossierPublic, id, progPhotoSource_(f._ligne));
    if (!photo) sansPhoto.push(f.nom);
    fichesPubliques.push(progFichePublique_(f, photo, reponses, decisions));
  });
  const props = PropertiesService.getScriptProperties(), version = (+props.getProperty(cleProp_('programme_version')) || 0) + 1, maintenant = progMaintenant_();
  const programme = {
    ok: true, version: version, publie_le: maintenant, edition: { id: edition_().id, nom: String(lireReglages_().edition || edition_().nom) }, jours: jours,
    lieux: lieux.map(function (l) { return { id: l['Id lieu'], nom: progLigneUnique_(l['Nom'], 80), description: progTexte_(l['Description'], 400), acces: progLigneUnique_(l['Accès'], 120) }; }),
    infos: progLire_(ONGLET_INFOS, INFOS_ENTETES).filter(function (i) { return progBool_(i['Visible dans l’app']); }).map(function (i) { return { id: i['Id info'], titre: progLigneUnique_(i['Titre'], 80), texte: progTexte_(i['Texte'], 2000) }; }),
    contacts: progLire_(ONGLET_CONTACTS, CONTACTS_ENTETES).filter(function (c) { return progBool_(c['Visible dans l’app']); }).map(function (c) { return { id: c['Id contact'], nom: progLigneUnique_(c['Nom'], 80), role: progLigneUnique_(c['Rôle'], 80), telephone: progLigneUnique_(c['Téléphone'], 25) }; }),
    fiches: fichesPubliques,
    creneaux: visibles.map(function (c) {
      const iv = progIntervalle_(c);
      return { id: c['Id créneau'], fiche: c['Id fiche'], intervention: c['Intervention'] ? +c['Intervention'] : null, jour: c['Jour'], debut: c['Début'], fin: c['Fin'], apres_minuit: !!(iv && iv.apresMinuit), lieu: c['Id lieu'], sur_inscription: progBool_(c['Sur inscription']), places: c['Places'] ? +c['Places'] : null, statut: c['Statut'], note: c['Note publique'] };
    })
  };
  const texte = JSON.stringify(programme), f = progFeuille_(ONGLET_PROGRAMME_PUBLIE, ['Partie', 'JSON publié']);
  if (f.getLastRow() > 1) f.getRange(2, 1, f.getLastRow() - 1, 2).clearContent();
  const morceaux = []; for (let i = 0; i < texte.length; i += 45000) morceaux.push([morceaux.length + 1, texte.slice(i, i + 45000)]);
  f.getRange(2, 1, morceaux.length, 2).setNumberFormat('@').setValues(morceaux.map(function (m) { return [String(m[0]), m[1]]; }));
  props.setProperty(cleProp_('programme_version'), String(version)); props.setProperty(cleProp_('programme_date'), maintenant);
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Programme publié', edition_().nom, 'version ' + version + ' : ' + programme.creneaux.length + ' créneau(x), ' + fichesPubliques.length + ' fiche(s)');
  let base = ''; try { base = ScriptApp.getService().getUrl(); } catch (err) { base = ''; }
  return { ok: true, version: version, date: maintenant, creneaux: programme.creneaux.length, fiches: fichesPubliques.length, photos: fichesPubliques.length - sansPhoto.length, sans_photo: sansPhoto, alertes_rouges: rouges, adresse: base ? base + '?action=programme' + (paramEdition_() ? '&' + paramEdition_() : '') : '', publication: progPublicationEtat_() };
}
// Ce que l'app lit (publique, lecture seule) : la dernière version publiée, telle quelle.
function programmePublic_() {
  const f = classeur_().getSheetByName(ONGLET_PROGRAMME_PUBLIE);
  if (!f || f.getLastRow() < 2) return { ok: false, error: 'Le programme n’est pas encore publié.' };
  const texte = f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().map(function (l) { return String(l[1]); }).join('');
  try { return JSON.parse(texte); } catch (err) { return { ok: false, error: 'Le programme publié est illisible : publie-le de nouveau.' }; }
}

// ---------- Adresse d'envoi des emails (administrateur) ----------
function eqExpediteurLire_() {
  const exp = adresseExpediteur_(), al = aliasesGmail_();
  return { ok: true, adresse: exp, aliases: al.liste, branchee: !!exp && al.liste.indexOf(exp) >= 0, erreur: al.erreur, compte: (function () { try { return Session.getEffectiveUser().getEmail(); } catch (err) { return ''; } })() };
}
function eqExpediteurEcrire_(adresse) {
  const a = String(adresse || '').trim().toLowerCase();
  if (a && !/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/.test(a)) return { ok: false, error: 'Cette adresse n’est pas valide.' };
  PropertiesService.getScriptProperties().setProperty('adresse_expediteur', a);
  eqJournalReglage_('Administrateur', 'Adresse d’envoi', a || 'adresse du compte', a ? 'réglée' : 'retirée (envoi comme avant)');
  return eqExpediteurLire_();
}
// Un email de test, SANS filet : si l'envoi depuis l'adresse échoue, on le dit (au lieu de renvoyer en douce comme avant).
function eqExpediteurTester_(vers) {
  const exp = adresseExpediteur_();
  if (!exp) return { ok: false, error: 'Aucune adresse d’envoi n’est réglée : les emails partent du compte du Portail.' };
  const al = aliasesGmail_();
  if (al.erreur) return { ok: false, error: 'Google n’a pas encore donné l’autorisation (lance autoriserEnvoiGmail dans Apps Script, puis redéploie) : ' + al.erreur.slice(0, 160) };
  if (al.liste.indexOf(exp) < 0) return { ok: false, error: 'Cette adresse n’est pas branchée dans le Gmail du Portail (Gmail, Réglages, Comptes et importation, « Envoyer en tant que »).', aliases: al.liste };
  const cible = vers || String(lireReglages_().email_test || '').trim() || (function () { try { return Session.getEffectiveUser().getEmail(); } catch (err) { return ''; } })();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(cible)) return { ok: false, error: 'Indique une adresse pour recevoir le test.' };
  try {
    GmailApp.sendEmail(cible, 'Test d’envoi du Portail', 'Si tu lis ce message, le Portail peut envoyer depuis ' + exp + '.\n\nRegarde où il est arrivé (boîte de réception ou courrier indésirable).', { from: exp, name: String(lireReglages_().nom_expediteur || FESTIVAL) });
  } catch (err) { return { ok: false, error: 'Gmail a refusé l’envoi : ' + String(err && err.message ? err.message : err).slice(0, 200) }; }
  return { ok: true, vers: cible, depuis: exp };
}

// ---------- Options premium et licence (administrateur) ----------
function eqOptionEcrire_(cle, actif) {
  if (!OPTIONS_PREMIUM.some(function (x) { return x.cle === cle; })) return { ok: false, error: 'Option inconnue.' };
  const o = optionsLire_(); o[cle] = !!actif;
  PropertiesService.getScriptProperties().setProperty('options', JSON.stringify(o));
  invaliderConfig_();
  eqJournalReglage_('Administrateur', 'Option premium', cle, actif ? 'activée' : 'coupée');
  return { ok: true, options: optionsEtat_() };
}
function eqLicenceEcrire_(d) {
  const client = String(d.client || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80), fin = String(d.fin || '').trim();
  if (fin && !/^\d{4}-\d{2}-\d{2}$/.test(fin)) return { ok: false, error: 'La date de fin doit être au format 2027-12-31.' };
  PropertiesService.getScriptProperties().setProperty('licence', JSON.stringify({ client: client, fin: fin, pause: d.pause === true }));
  invaliderConfig_();
  eqJournalReglage_('Administrateur', 'Licence', client || 'client', (fin ? 'fin ' + fin : 'sans date') + (d.pause === true ? ', EN PAUSE' : ''));
  return { ok: true, licence: licenceEtat_() };
}
// ---------- Éditions : une édition = son Sheet, son dossier Drive, ses réglages et ses inscriptions. Une édition archivée se lit, elle ne s'écrit plus. ----------
const EQ_STATUTS_EDITION = ['brouillon', 'ouverte', 'fermee', 'archivee'];
const EQ_OPS_PROGRAMME = ['planning_lire', 'lieux_lire', 'creneau_ecrire', 'creneau_supprimer', 'lieu_ecrire', 'lieu_supprimer', 'info_ecrire', 'info_supprimer', 'contact_ecrire', 'contact_supprimer', 'programme_publier'];
const EQ_OPS_ECRITURE = ['type_atelier_changer', 'langue_emails', 'dossier_modifier', 'pdf_refaire', 'sousref_creer', 'sousref_modifier', 'sousref_inviter', 'sousref_reinitialiser', 'sousref_supprimer', 'invitation_regler', 'benevole_marquer', 'document_ajouter', 'remplir_lien', 'email_ignorer', 'bplan_creneau_ecrire', 'bplan_creneau_supprimer', 'bplan_affecter', 'bplan_envoyer', 'contrat_signe_ajouter', 'questions_ecrire', 'creneau_ecrire', 'creneau_supprimer', 'lieu_ecrire', 'lieu_supprimer', 'info_ecrire', 'info_supprimer', 'contact_ecrire', 'contact_supprimer', 'programme_publier', 'invitations_envoyer', 'status', 'send_email', 'send_libre', 'email_reessayer', 'personne_ajouter', 'creer_suivi', 'pole_ecrire', 'reglages_ecrire', 'texte_ecrire', 'donnees_ecrire', 'contrat_envoyer', 'contrat_personne_retirer', 'contrat_personne_televerser', 'profil_supprimer', 'benevole_pole_definitif', 'intervention_decider', 'benevole_contrat_relancer', 'valeurs_validees_appliquer', 'nouvelle_edition', 'sauvegarde_restaurer'];
function eqEditionsLire_() {
  return { ok: true, courante: edition_().id, defaut: editionParDefaut_().id, editions: editionsLire_().map(function (x) { return { id: x.id, nom: x.nom, statut: x.statut, creee: x.creee || '' }; }) };
}
function eqEditionCreer_(nom) {
  const v = eqValiderValeur_('nom', nom);
  if (!v.ok) return { ok: false, error: v.error };
  const liste = editionsLire_();
  if (liste.some(function (x) { return String(x.nom).toLowerCase() === v.valeur.toLowerCase(); })) return { ok: false, error: 'Une édition porte déjà ce nom.' };
  const source = edition_();
  const numero = liste.reduce(function (m, x) { const n = +String(x.id).replace(/^e/, ''); return n > m ? n : m; }, 1) + 1;
  const id = 'e' + numero;
  // 1. Le dossier Drive, à côté de celui de l'édition de départ, puis une COPIE du Sheet (réglages, pôles, questions, textes d'emails, tarifs, référentes).
  let parent = null;
  try { const it = DriveApp.getFolderById(source.folderId).getParents(); parent = it.hasNext() ? it.next() : null; } catch (err) { parent = null; }
  const dossier = parent ? parent.createFolder(v.valeur) : DriveApp.createFolder(v.valeur);
  const copie = DriveApp.getFileById(source.sheetId).makeCopy(v.valeur, dossier);
  const nouvelle = { id: id, nom: v.valeur, sheetId: copie.getId(), folderId: dossier.getId(), statut: 'brouillon', creee: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy'), par: EQ_AUTEUR || 'Administrateur' };
  liste.push(nouvelle); editionsEcrire_(liste);
  // 2. On travaille dans la nouvelle édition : les inscriptions et les traces ne sont PAS copiées, les formulaires partent fermés.
  choisirEdition_(id);
  const classeur = classeur_(), vides = [];
  eqOngletsAVider_().concat(['Anciens textes de conditions']).forEach(function (nomOnglet) {
    const f = classeur.getSheetByName(nomOnglet);
    if (!f || f.getLastRow() < 2) return;
    const n = f.getLastRow() - 1;
    f.getRange(2, 1, n, Math.max(f.getLastColumn(), 1)).clearContent();
    vides.push({ onglet: nomOnglet, lignes: n });
  });
  eqEcrireReglage_('edition', v.valeur);
  ['date_reponses', 'date_limite_dossier'].forEach(function (k) { eqEcrireReglage_(k, ''); });
  ['candidatures_ouvertes', 'formulaire_final_ouvert', 'benevoles_ouverts'].forEach(function (k) { eqEcrireReglage_(k, 'NON'); });
  try { if (ScriptApp.getProjectTriggers().length < 15) ScriptApp.newTrigger('surSuiviModifie').forSpreadsheet(classeur).onEdit().create(); } catch (errDecl) { Logger.log('Déclencheur : ' + errDecl.message); }
  eqJournalReglage_('Administrateur', 'Édition créée', v.valeur, 'copie de « ' + source.nom + ' » : réglages gardés, inscriptions non copiées, formulaires fermés');
  return { ok: true, edition: { id: id, nom: v.valeur, statut: 'brouillon' }, editions: eqEditionsLire_().editions, vides: vides };
}
function eqEditionStatut_(id, statut) {
  if (EQ_STATUTS_EDITION.indexOf(statut) < 0) return { ok: false, error: 'Statut inconnu.' };
  const liste = editionsLire_(), cible = liste.filter(function (x) { return x.id === id; })[0];
  if (!cible) return { ok: false, error: 'Édition inconnue.' };
  if (cible.statut === statut) return { ok: true, editions: eqEditionsLire_().editions };
  choisirEdition_(id);
  let sauvegarde = '';
  if (statut === 'archivee') {   // une dernière sauvegarde avant de la figer : si elle échoue, rien ne change
    try { sauvegarde = eqSauvegardeCreer_('avant archivage').nom; } catch (err) { return { ok: false, error: 'La sauvegarde de fin n’a pas pu être faite : l’édition n’est pas archivée. ' + String(err && err.message ? err.message : err).slice(0, 120) }; }
  }
  const stock = liste.map(function (x) { return x.id === id ? Object.assign({}, x, { statut: statut }) : x; });
  editionsEcrire_(stock);
  eqJournalReglage_('Administrateur', 'Statut d’édition', cible.nom, cible.statut + ' → ' + statut + (sauvegarde ? ' (sauvegarde : ' + sauvegarde + ')' : ''));
  return { ok: true, editions: eqEditionsLire_().editions, sauvegarde: sauvegarde };
}

// ---------- Nouvelle édition : sauvegarde, puis les inscriptions sont vidées (réglages, pôles, textes et mot de passe administrateur restent) ----------
const EQ_PHRASE_NOUVELLE_EDITION = 'NOUVELLE ÉDITION';
function eqOngletsAVider_() {
  const noms = Object.keys(TABS).map(function (k) { return TABS[k]; });
  ['Toutes les inscriptions', P_TABS.CANDIDATURES, P_TABS.SUIVI, P_TABS.JOURNAL, P_TABS.CONTRATS, P_TABS.LIENS, P_TABS.IBAN, 'Activité Portail', 'Interventions', 'Brouillons dossier', 'Contrats signés bénévoles', 'Invitations', 'Planning', 'Contacts', 'Programme publié'].forEach(function (n) { if (noms.indexOf(n) < 0) noms.push(n); });
  return noms;
}
function eqNouvelleEditionApercu_() {
  const classeur = classeur_();
  const lignes = [];
  eqOngletsAVider_().forEach(function (nom) {
    const f = classeur.getSheetByName(nom);
    const n = f ? Math.max(0, f.getLastRow() - 1) : 0;
    if (n > 0) lignes.push({ onglet: nom, lignes: n });
  });
  return { ok: true, lignes: lignes, total: lignes.reduce(function (s, l) { return s + l.lignes; }, 0), phrase: EQ_PHRASE_NOUVELLE_EDITION, edition: String(lireReglages_().edition || FESTIVAL) };
}
function eqNouvelleEdition_(confirmation, nouveauNom) {
  if (String(confirmation || '').trim() !== EQ_PHRASE_NOUVELLE_EDITION) return { ok: false, error: 'Écris exactement « ' + EQ_PHRASE_NOUVELLE_EDITION + ' » pour confirmer.' };
  let nom = '';
  if (String(nouveauNom || '').trim()) {
    const v = eqValiderValeur_('nom', nouveauNom);
    if (!v.ok) return { ok: false, error: v.error };
    nom = v.valeur;
  }
  const edition = String(lireReglages_().edition || FESTIVAL);
  // 1. La sauvegarde d'abord (même dossier et même nommage que les autres). Si elle échoue, rien n'est vidé.
  let nomCopie;
  try { nomCopie = eqSauvegardeCreer_('avant nouvelle édition').nom; }
  catch (err) { return { ok: false, error: "La copie de sauvegarde n'a pas pu être faite : rien n'a été vidé. " + String(err && err.message ? err.message : err).slice(0, 120) }; }
  // 2. On vide le contenu des onglets (les titres, les listes déroulantes et la mise en forme restent).
  const classeur = classeur_();
  const vides = [];
  eqOngletsAVider_().forEach(function (nomOnglet) {
    const f = classeur.getSheetByName(nomOnglet);
    if (!f || f.getLastRow() < 2) return;
    const n = f.getLastRow() - 1;
    f.getRange(2, 1, n, Math.max(f.getLastColumn(), 1)).clearContent();
    vides.push({ onglet: nomOnglet, lignes: n });
  });
  // 3. Réglages de l'édition : les dates repartent à zéro, le nom change si tu en as donné un.
  eqEcrireReglage_('date_reponses', '');
  eqEcrireReglage_('date_limite_dossier', '');
  if (nom) eqEcrireReglage_('edition', nom);
  // 4. Les profils de démonstration et leurs traces disparaissent avec le reste.
  const props = PropertiesService.getScriptProperties();
  clesDeEdition_(props, /^(demo_|regen_)/).forEach(function (k) { props.deleteProperty(k); });
  eqJournalReglage_('Administrateur', 'Nouvelle édition', edition, (nom || edition) + ' (copie : ' + nomCopie + ', ' + vides.reduce(function (s, l) { return s + l.lignes; }, 0) + ' lignes vidées)');
  return { ok: true, sauvegarde: nomCopie, vides: vides, edition: nom || edition };
}


// =====================================================================
// CORBEILLE DES PROFILS (v3.71) : toute référente peut mettre à la corbeille une personne de SON pôle ; rien n'est perdu.
// Les lignes du Sheet sont copiées dans l'onglet « Corbeille » (une ligne par ligne d'origine), le dossier Drive est DÉPLACÉ dans le dossier
// « Corbeille » de l'édition. L'administrateur peut restaurer (lignes remises dans leurs onglets, dossier remis à sa place).
// =====================================================================
const ONGLET_CORBEILLE = 'Corbeille';
const CORBEILLE_ENTETES = ['Date', 'Par', 'Id', 'Projet', 'Onglet', 'Entêtes', 'Valeurs', 'Drive', 'État'];
function eqCorbeilleDossier_() {
  const racine = racineEdition_();
  const t = racine.getFoldersByName('Corbeille');
  return t.hasNext() ? t.next() : racine.createFolder('Corbeille');
}
// Déplace un fichier ou un dossier dans « Corbeille » ; retourne l'id de son ancien dossier parent (pour pouvoir le remettre).
function eqCorbeilleDeplacer_(idDrive) {
  const cible = eqCorbeilleDossier_();
  let element, ancien = '';
  try { element = DriveApp.getFolderById(idDrive); element.getName(); } catch (err) { element = DriveApp.getFileById(idDrive); }
  try { const p = element.getParents(); if (p.hasNext()) ancien = p.next().getId(); } catch (err) { /* parent inconnu */ }
  element.moveTo(cible);
  return ancien;
}
function eqCorbeilleArchiver_(id, nom, trouves, drive) {
  const classeur = classeur_();
  const f = creerOnglet_(classeur, ONGLET_CORBEILLE, CORBEILLE_ENTETES, []);
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const par = (typeof EQ_AUTEUR !== 'undefined' && EQ_AUTEUR) ? EQ_AUTEUR : 'Équipe';
  const lignes = [];
  trouves.forEach(function (t) {
    const entetes = t.feuille.getRange(1, 1, 1, t.feuille.getLastColumn()).getValues()[0].map(String);
    t.lignes.forEach(function (r) {
      const valeurs = t.feuille.getRange(r, 1, 1, entetes.length).getValues()[0].map(function (v) { return v instanceof Date ? Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd HH:mm:ss') : v; });
      let json = JSON.stringify(valeurs);
      if (json.length > 45000) json = JSON.stringify(valeurs.map(function (v) { return typeof v === 'string' && v.length > 3000 ? v.slice(0, 3000) : v; }));
      lignes.push([quand, par, String(id), nom, t.nom, JSON.stringify(entetes), json, '', 'Supprimé']);
    });
  });
  if (lignes.length) lignes[0][7] = JSON.stringify(drive || []);
  lignes.forEach(function (l) { f.appendRow(l.map(function (v) { return String(v).length > 49000 ? String(v).slice(0, 49000) : v; })); });
}
function eqCorbeilleLire_() {
  const f = classeur_().getSheetByName(ONGLET_CORBEILLE);
  if (!f || f.getLastRow() < 2) return { ok: true, items: [] };
  const l = f.getRange(2, 1, f.getLastRow() - 1, CORBEILLE_ENTETES.length).getValues(), par = {}, ordre = [];
  l.forEach(function (v) {
    const id = String(v[2]);
    if (String(v[8]) !== 'Supprimé') return;
    if (!par[id]) { par[id] = { id: id, projet: String(v[3]), date: String(v[0]), par: String(v[1]), onglets: [] }; ordre.push(id); }
    par[id].onglets.push(String(v[4]));
  });
  return { ok: true, items: ordre.map(function (id) { return par[id]; }) };
}
function eqProfilRestaurer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Profil inconnu.' };
  const classeur = classeur_(), f = classeur.getSheetByName(ONGLET_CORBEILLE);
  if (!f || f.getLastRow() < 2) return { ok: false, error: 'La corbeille est vide.' };
  const l = f.getRange(2, 1, f.getLastRow() - 1, CORBEILLE_ENTETES.length).getValues();
  let nb = 0, drive = [];
  l.forEach(function (v, i) {
    if (String(v[2]) !== String(id) || String(v[8]) !== 'Supprimé') return;
    const cible = classeur.getSheetByName(String(v[4]));
    if (!cible) return;
    const anciens = JSON.parse(String(v[5])), valeurs = JSON.parse(String(v[6]));
    const actuels = cible.getLastColumn() > 0 ? cible.getRange(1, 1, 1, cible.getLastColumn()).getValues()[0].map(String) : anciens;
    const ligne = actuels.map(function (h) { const k = anciens.indexOf(h); return k >= 0 ? valeurs[k] : ''; });
    cible.appendRow(ligne);
    f.getRange(i + 2, 9).setValue('Restauré');
    if (v[7]) { try { drive = drive.concat(JSON.parse(String(v[7]))); } catch (err) { /* pas de dossier à remettre */ } }
    nb++;
  });
  if (!nb) return { ok: false, error: 'Rien à restaurer pour cette personne.' };
  let dossiers = 0;
  drive.forEach(function (d) {
    const idDrive = typeof d === 'string' ? d : d.id;   // m2.5 : { id, p } = remis dans son dossier d'origine (Administratif / pôle, Médias / pôle)
    let place = null;
    if (d && d.p) { try { place = DriveApp.getFolderById(d.p); place.getName(); } catch (e) { place = null; } }
    try { const el = (function () { try { const x = DriveApp.getFolderById(idDrive); x.getName(); return x; } catch (e) { return DriveApp.getFileById(idDrive); } })(); el.moveTo(place || racineEdition_()); dossiers++; } catch (err) { /* resté dans Corbeille : à remettre à la main */ }
  });
  try { memoVider_(); } catch (err) { /* le cache se reconstruit tout seul */ }
  eqJournalReglage_('Administrateur', 'Profil restauré', id, nb + ' lignes, ' + dossiers + ' éléments Drive');
  return { ok: true, lignes: nb, drive: dossiers };
}

// =====================================================================
// ACCUEIL ET INVITÉ MODIFIÉS PAR LA RÉFÉRENTE (v3.71) : même contrôle que le formulaire, sans date limite.
// =====================================================================
function eqAccueilModifier_(id, accueil) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Participant inconnu.' };
  let tab = '', o = null;
  // m2.5 : tous les pôles qui ont un accueil (artistes, ateliers, et ceux qui acceptent un invité)
  let pole = '';
  Object.keys(TABS).forEach(function (k) { const t = TABS[k]; if (o || t === 'Bénévoles' || !poleAccueil_(k)) return; const x = eqLireOnglet_(t).filter(function (r) { return String(r.submission_id) === id; })[0]; if (x) { o = x; tab = t; pole = k; } });
  if (!o) return { ok: false, error: "Participant introuvable, ou son pôle n'a ni accueil ni invité." };
  try {
    const r = accueilEcrire_(id, pole, tab, String(o.name || ''), accueil, 'Équipe');
    return { ok: true, accueil: r.accueil, accueil_data: r.accueil_data };
  } catch (err) { return { ok: false, error: err.message }; }
}


// =====================================================================
// m2.5 : CONTRAT SIGNÉ AJOUTÉ PAR L'ÉQUIPE. Pour un contrat reçu par email ou sur papier (photo ou scan) :
// rangé dans le dossier Administratif de la personne, comme s'il venait du formulaire, et noté dans « Contrat signé » (le statut du dossier le compte).
// =====================================================================
// m2.8 : l'équipe ajoute elle-même un document reçu par email ou sur papier : contrat signé, preuve de paiement, assurance, hygiène.
// Rangé dans le dossier de la personne comme s'il venait du formulaire. Règle du pôle vérifiée avant (eqPermission_).
const EQ_DOCUMENTS = {
  contrat: { col: 'contract_file', slot: 'contrat-signe', nom: 'Le contrat signé', max: 10, journal: 'Contrat signé ajouté' },
  preuve: { col: 'payment_proof', slot: 'preuve-de-paiement', nom: 'La preuve de paiement', max: 5, journal: 'Preuve de paiement ajoutée' },
  assurance: { col: 'insurance_file', slot: 'assurance-rc', nom: "L'attestation d'assurance", max: 5, journal: 'Assurance ajoutée' },
  hygiene: { col: 'hygiene_file', slot: 'hygiene-haccp', nom: "Le justificatif d'hygiène", max: 5, journal: 'Justificatif d’hygiène ajouté' }
};
function eqDocumentAjouter_(id, tab, doc, contenu) {
  const d = EQ_DOCUMENTS[doc];
  if (!d) return { ok: false, error: 'Document inconnu.' };
  if (!eqIdValide_(id)) return { ok: false, error: 'Participant inconnu.' };
  const onglets = Object.keys(TABS).map(function (k) { return TABS[k]; }).filter(function (t) { return t !== 'Bénévoles'; });
  if (onglets.indexOf(tab) < 0) return { ok: false, error: 'Onglet inconnu.' };
  const o = eqLireOnglet_(tab).filter(function (r) { return String(r.submission_id) === id; })[0];
  if (!o) return { ok: false, error: "Ce participant n'a pas encore de dossier final : le document se range dans son dossier une fois le dossier reçu." };
  const dossier = folderFromUrl_(o.drive_folder);
  if (!dossier) return { ok: false, error: 'Dossier Drive introuvable pour ce participant.' };
  let lien;
  try { lien = saveDocument_(dossier, contenu, String(o.name || ''), d.slot, d.nom, d.max); }
  catch (err) { return { ok: false, error: err.message }; }
  const maj = { submission_id: id }; maj[d.col] = lien;
  updateExisting_(classeur_(), tab, maj);
  try { memoVider_(); } catch (err) { /* le cache se reconstruit tout seul */ }
  eqJournalReglage_(typeof EQ_AUTEUR !== 'undefined' && EQ_AUTEUR ? EQ_AUTEUR : 'Équipe', d.journal, id, String(o.name || ''));
  return { ok: true, doc: doc, lien: lien, contrat: doc === 'contrat' ? lien : undefined };
}
function eqContratSigneAjouter_(id, tab, contenu) { return eqDocumentAjouter_(id, tab, 'contrat', contenu); }

// =====================================================================
// PLANNING DES BÉNÉVOLES (m2.6) : créneaux par équipe, affectation, un email par bénévole avec son agenda (.ics), page personnelle.
// Onglet « Créneaux bénévoles » : une ligne par créneau ; la colonne « Bénévoles » garde les id, séparés par des virgules.
// Onglet « Plannings envoyés » : pour chaque bénévole, la date du dernier envoi et l'empreinte de son planning (on ne renvoie qu'aux plannings qui ont changé).
// Module « Planning des bénévoles » coupé dans l'administration : toutes ces opérations sont refusées.
// =====================================================================
const BPLAN_ONGLET = 'Créneaux bénévoles';
const BPLAN_ENTETES = ['id', 'Jour', 'Début', 'Fin', 'Équipe', 'Lieu', 'Places', 'Bénévoles', 'Chantier', 'Notes'];
const BPLAN_ENVOIS = 'Plannings envoyés';
const BPLAN_ENVOIS_ENTETES = ['id', 'Bénévole', 'Envoyé le', 'Empreinte'];
const EQ_OPS_BPLAN = ['bplan_lire', 'bplan_creneau_ecrire', 'bplan_creneau_supprimer', 'bplan_affecter', 'bplan_envoyer'];
function bplanFeuille_() { return creerOnglet_(classeur_(), BPLAN_ONGLET, BPLAN_ENTETES, []); }
function bplanHeure_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'HH:mm');
  const m = /^(\d{1,2})(?:[:h](\d{2})?)?$/.exec(String(v || '').trim().toLowerCase());
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return '';
  return ('0' + m[1]).slice(-2) + ':' + (m[2] || '00');
}
function bplanJour_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd');
  const s = String(v || '').trim(), m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '');
}
function bplanCreneaux_() {
  const f = classeur_().getSheetByName(BPLAN_ONGLET);
  if (!f || f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, BPLAN_ENTETES.length).getValues().map(function (l, i) {
    return { id: String(l[0]), jour: bplanJour_(l[1]), debut: bplanHeure_(l[2]), fin: bplanHeure_(l[3]), equipe: String(l[4] || ''), lieu: String(l[5] || ''),
      places: Math.max(0, parseInt(l[6], 10) || 0), benevoles: String(l[7] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean),
      chantier: String(l[8] || '').trim().toUpperCase() === 'OUI', notes: String(l[9] || ''), _ligne: i + 2 };
  }).filter(function (c) { return c.id && c.jour; }).sort(function (a, b) { return (a.jour + a.debut + a.equipe).localeCompare(b.jour + b.debut + b.equipe); });
}
// Les bénévoles retenus (Accepté ou Confirmé), avec leurs jours de disponibilité (jj/mm) et leurs équipes.
function bplanBenevoles_() {
  const suivi = {};
  eqSuiviLignes_().forEach(function (s) { if (s['Pôle'] === POLE_BENEVOLE) suivi[String(s.id)] = s; });
  return eqLireOnglet_('Bénévoles').map(function (o) {
    const id = String(o.submission_id), s = suivi[id];
    if (!s || ['Accepté', 'Confirmé'].indexOf(String(s['Sélection'])) < 0) return null;
    return { id: id, prenom: String(o.first_name || s['Prénom'] || ''), nom: String(o.last_name || s['Nom'] || ''), email: String(o.email || s['Email'] || ''),
      equipes: [o.volunteer_final_team, o.volunteer_team_1, o.volunteer_team_2].map(function (t) { return String(t || ''); }).filter(function (t, i, a) { return t && a.indexOf(t) === i; }),
      pole_definitif: String(o.volunteer_final_team || ''), jours: eqJoursDispo_(o.volunteer_dates) };
  }).filter(Boolean).sort(function (a, b) { return (a.prenom + a.nom).localeCompare(b.prenom + b.nom); });
}
function bplanEquipes_() {
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const l = lignesListe_(r.postes_benevoles, 30).map(function (x) { const i = x.indexOf(':'); return (i > 0 ? x.slice(0, i) : x).trim(); }).filter(Boolean);
  return l.length ? l : ['Accueil', 'Bar', 'Cuisine', 'Montage'];
}
function bplanEnvois_() {
  const f = classeur_().getSheetByName(BPLAN_ENVOIS), sortie = {};
  if (!f || f.getLastRow() < 2) return sortie;
  f.getRange(2, 1, f.getLastRow() - 1, 4).getValues().forEach(function (l, i) { if (l[0]) sortie[String(l[0])] = { date: String(l[2] || ''), empreinte: String(l[3] || ''), ligne: i + 2 }; });
  return sortie;
}
// Les créneaux d'un bénévole, triés, et l'empreinte qui dit si son planning a changé depuis le dernier envoi.
function bplanDe_(id, creneaux) {
  const siens = (creneaux || bplanCreneaux_()).filter(function (c) { return c.benevoles.indexOf(String(id)) >= 0; });
  const empreinte = siens.map(function (c) { return [c.id, c.jour, c.debut, c.fin, c.equipe, c.lieu].join('|'); }).join(';');
  return { creneaux: siens, empreinte: empreinte };
}
// ---- m2.25 (comme MJ v3.104) : la référente des bénévoles gère elle-même ses sous-référentes (comptes « Planning bénévoles », limités à leurs équipes).
// Elle ne peut toucher qu'à ces comptes-là : jamais aux autres comptes, ni à leurs pôles.
const EQ_OPS_SOUSREF = ['sousref_lire', 'sousref_creer', 'sousref_modifier', 'sousref_inviter', 'sousref_reinitialiser', 'sousref_supprimer'];
function eqEstSousRef_(c) { return !!c && c.role === 'referente' && (c.poles || []).length === 1 && c.poles[0] === EQ_POLE_PLANNING_BEN; }
function eqSousRefVue_() {
  return { ok: true, equipes_possibles: bplanEquipes_(), comptes: eqComptesLire_().filter(eqEstSousRef_).map(function (c) { return { id: c.id, nom: c.nom, email: c.email || '', equipes: c.equipes || [], invite_le: c.invite_le || '', doit_changer: !!c.doit_changer }; }) };
}
function eqSousRefSuite_(r) {
  if (!r || r.ok === false) return r;
  const sortie = eqSousRefVue_();
  if (r.code_initial) { sortie.code_initial = r.code_initial; sortie.compte_id = r.compte_id; }
  if (r.envoye_a !== undefined) { sortie.envoye_a = r.envoye_a; sortie.reel = r.reel; }
  return sortie;
}
function eqSousRef_(op, data) {
  if (op === 'sousref_lire') return eqSousRefVue_();
  if (op === 'sousref_creer') return eqSousRefSuite_(eqCompteCreer_(data.nom, 'referente', [EQ_POLE_PLANNING_BEN], data.email, data.equipes));
  const id = clean_(data.id), c = eqComptesLire_().filter(function (x) { return x.id === id; })[0];
  if (!eqEstSousRef_(c)) return { ok: false, error: 'Ce compte n’est pas une sous-référente de ton équipe.' };
  if (op === 'sousref_modifier') return eqSousRefSuite_(eqCompteModifier_(id, data.nom, 'referente', [EQ_POLE_PLANNING_BEN], data.email, data.equipes));
  if (op === 'sousref_inviter') return eqSousRefSuite_(eqCompteInviter_(id));
  if (op === 'sousref_reinitialiser') return eqSousRefSuite_(eqCompteReinitialiser_(id));
  if (op === 'sousref_supprimer') return eqSousRefSuite_(eqCompteSupprimer_(id));
  return { ok: false, error: 'Opération inconnue.' };
}
// m2.25 : la référente des bénévoles et les organisatrices principales voient toutes les équipes ; une sous-référente (pôle « Planning bénévoles ») ne voit que ses équipes.
let EQ_EQUIPES = null;   // null = toutes les équipes ; sinon la liste des équipes de la sous-référente connectée
let EQ_BPLAN_EMAILS = true;
function bplanDansMesEquipes_(equipe) { return EQ_EQUIPES === null || EQ_EQUIPES.indexOf(String(equipe)) >= 0; }
function bplanVue_() {
  const restreint = EQ_EQUIPES !== null;   // une sous-référente ne voit que les créneaux de ses équipes, et pas les emails des bénévoles
  const tous = bplanCreneaux_(), creneaux = tous.filter(function (c) { return bplanDansMesEquipes_(c.equipe); }), benevoles = bplanBenevoles_(), envois = bplanEnvois_();
  if (restreint || !EQ_BPLAN_EMAILS) benevoles.forEach(function (b) { delete b.email; });
  const etat = {};
  benevoles.forEach(function (b) {
    const d = bplanDe_(b.id, tous), e = envois[b.id];
    b.mien = !restreint || d.creneaux.some(function (c) { return bplanDansMesEquipes_(c.equipe); });   // m2.25 : la sous-référente envoie le planning des bénévoles de ses équipes
    b.nb = d.creneaux.length;
    etat[b.id] = !d.creneaux.length ? 'aucun' : (!e ? 'a_envoyer' : (e.empreinte === d.empreinte ? 'envoye' : 'change'));
    b.envoi = etat[b.id]; b.envoye_le = e ? e.date : '';
  });
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const equipes = restreint ? bplanEquipes_().concat(EQ_EQUIPES).filter(function (x, i, t) { return x && t.indexOf(x) === i && bplanDansMesEquipes_(x); }) : bplanEquipes_();
  return { ok: true, creneaux: creneaux.map(function (c) { const x = Object.assign({}, c); delete x._ligne; return x; }), benevoles: benevoles, equipes: equipes, restreint: restreint,
    jours: volJoursFestival_(), chantier: volJoursChantier_(), contact: String(r.email_benevoles || ''), edition: String(r.edition || FESTIVAL),
    a_envoyer: benevoles.filter(function (b) { return b.mien && (etat[b.id] === 'a_envoyer' || etat[b.id] === 'change'); }).length, quota: quotaEmails_() };
}
function bplanCreneauEcrire_(d) {
  const jour = bplanJour_(d.jour), debut = bplanHeure_(d.debut), fin = bplanHeure_(d.fin);
  if (!jour) return { ok: false, error: 'Choisis le jour du créneau.' };
  if (!debut || !fin) return { ok: false, error: 'Indique l’heure de début et de fin (par exemple 10:00 et 14:00).' };
  const equipe = clean_(d.equipe).slice(0, 80);
  if (!equipe) return { ok: false, error: 'Choisis l’équipe du créneau.' };
  if (!bplanDansMesEquipes_(equipe)) return { ok: false, error: 'Tu ne peux modifier que les créneaux de ton équipe.' };
  const places = parseInt(d.places, 10);
  if (!(places >= 1 && places <= 200)) return { ok: false, error: 'Le nombre de places doit aller de 1 à 200.' };
  const f = bplanFeuille_(), existants = bplanCreneaux_();
  const id = clean_(d.id) || ('cr-' + Utilities.getUuid().slice(0, 8));
  const avant = existants.filter(function (c) { return c.id === id; })[0];
  if (avant && !bplanDansMesEquipes_(avant.equipe)) return { ok: false, error: 'Tu ne peux modifier que les créneaux de ton équipe.' };
  if (avant && avant.benevoles.length > places) return { ok: false, error: 'Il y a déjà ' + avant.benevoles.length + ' bénévoles sur ce créneau : retire-en avant de baisser le nombre de places.' };
  const chantier = d.chantier === true || String(d.chantier).toUpperCase() === 'OUI' || volJoursChantier_().indexOf(jour) >= 0;
  const ligne = [id, jour, debut, fin, equipe, clean_(d.lieu).slice(0, 120), places, avant ? avant.benevoles.join(', ') : '', chantier ? 'OUI' : 'NON', clean_(d.notes).slice(0, 400)];
  if (avant) f.getRange(avant._ligne, 1, 1, BPLAN_ENTETES.length).setNumberFormat('@').setValues([ligne.map(String)]);
  else f.getRange(f.getLastRow() + 1, 1, 1, BPLAN_ENTETES.length).setNumberFormat('@').setValues([ligne.map(String)]);
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Planning bénévoles', avant ? 'créneau modifié' : 'créneau ajouté', equipe + ' ' + jour + ' ' + debut + '-' + fin);
  return Object.assign(bplanVue_(), { id: id });
}
function bplanCreneauSupprimer_(id) {
  const c = bplanCreneaux_().filter(function (x) { return x.id === String(id); })[0];
  if (!c || !bplanDansMesEquipes_(c.equipe)) return { ok: false, error: 'Créneau introuvable.' };
  bplanFeuille_().deleteRow(c._ligne);
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Planning bénévoles', 'créneau supprimé', c.equipe + ' ' + c.jour + ' ' + c.debut + '-' + c.fin + (c.benevoles.length ? ' (' + c.benevoles.length + ' bénévole(s) retiré(s))' : ''));
  return bplanVue_();
}
// Ajouter ou retirer quelqu'un. Pas disponible ce jour-là, ou déjà pris à la même heure : on prévient, et on n'ajoute qu'avec « confirmer ».
function bplanAffecter_(d) {
  const creneaux = bplanCreneaux_(), c = creneaux.filter(function (x) { return x.id === clean_(d.creneau); })[0];
  if (!c || !bplanDansMesEquipes_(c.equipe)) return { ok: false, error: 'Créneau introuvable.' };
  const id = clean_(d.benevole), b = bplanBenevoles_().filter(function (x) { return x.id === id; })[0];
  if (!b) return { ok: false, error: 'Bénévole introuvable ou pas encore accepté.' };
  let liste = c.benevoles.slice();
  if (d.retirer === true) liste = liste.filter(function (x) { return x !== id; });
  else {
    if (liste.indexOf(id) >= 0) return { ok: false, error: b.prenom + ' est déjà sur ce créneau.' };
    if (liste.length >= c.places) return { ok: false, complet: true, error: 'Ce créneau est complet (' + c.places + ' places). Ajoute une place d’abord.' };
    const avertissements = [];
    const jj = c.jour.slice(8, 10) + '/' + c.jour.slice(5, 7);
    if (b.jours.length && b.jours.indexOf(jj) < 0) avertissements.push(b.prenom + ' n’a pas dit être disponible le ' + jj + '.');
    const chevauche = creneaux.filter(function (x) { return x.id !== c.id && x.jour === c.jour && x.benevoles.indexOf(id) >= 0 && x.debut < (c.fin > c.debut ? c.fin : '24:00') && c.debut < (x.fin > x.debut ? x.fin : '24:00'); })[0];
    if (chevauche) avertissements.push(b.prenom + ' est déjà sur le créneau ' + chevauche.equipe + ' de ' + chevauche.debut + ' à ' + chevauche.fin + '.');
    if (avertissements.length && d.confirmer !== true) return { ok: false, a_confirmer: true, avertissements: avertissements, error: avertissements.join(' ') };
    liste.push(id);
  }
  bplanFeuille_().getRange(c._ligne, 8).setNumberFormat('@').setValue(liste.join(', '));
  return bplanVue_();
}
// ---- L'agenda : un fichier .ics avec un rappel une heure avant chaque créneau (le téléphone rappelle, pas besoin d'emails de rappel).
function bplanIcsTexte_(t) { return String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function bplanIcsPlier_(ligne) {   // lignes de 75 caractères au plus (règle du format)
  const sortie = []; let reste = ligne;
  while (reste.length > 74) { sortie.push(reste.slice(0, 74)); reste = ' ' + reste.slice(74); }
  sortie.push(reste);
  return sortie.join('\r\n');
}
function bplanIcs_(creneaux, prenom, contact) {
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const nomFestival = String(r.edition || FESTIVAL);
  const stamp = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Portail Festival//Planning benevoles//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + bplanIcsTexte_(nomFestival + ' · bénévole')];
  creneaux.forEach(function (c) {
    const d = c.jour.replace(/-/g, ''), deb = c.debut.replace(':', '') + '00';
    let finJour = d;
    if (c.fin <= c.debut) { const x = new Date(c.jour + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); finJour = x.toISOString().slice(0, 10).replace(/-/g, ''); }   // créneau de nuit
    l.push('BEGIN:VEVENT', 'UID:' + c.id + '-' + String(prenom || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase() + '@portail-festival', 'DTSTAMP:' + stamp,
      'DTSTART:' + d + 'T' + deb, 'DTEND:' + finJour + 'T' + c.fin.replace(':', '') + '00',
      'SUMMARY:' + bplanIcsTexte_((c.chantier ? 'Chantier · ' : 'Bénévole · ') + c.equipe + ' · ' + nomFestival),
      'LOCATION:' + bplanIcsTexte_(c.lieu || nomFestival),
      'DESCRIPTION:' + bplanIcsTexte_((c.lieu ? 'Rendez-vous : ' + c.lieu + ', 15 minutes avant.\n' : '') + (c.notes ? c.notes + '\n' : '') + (contact ? 'Un souci ? ' + contact : '')),
      'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:' + bplanIcsTexte_('Dans une heure : ' + c.equipe), 'END:VALARM', 'END:VEVENT');
  });
  l.push('END:VCALENDAR');
  return l.map(bplanIcsPlier_).join('\r\n') + '\r\n';
}
function bplanJourLong_(iso) {
  const j = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], m = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const d = new Date(iso + 'T12:00:00Z');
  return j[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + m[d.getUTCMonth()];
}
function bplanHeureFr_(h) { return String(h || '').replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h'); }
// Le texte d'un planning, pour l'email (une ligne par créneau).
function bplanTexte_(creneaux) {
  return creneaux.map(function (c) { return '• ' + bplanJourLong_(c.jour).replace(/^./, function (x) { return x.toUpperCase(); }) + ', ' + bplanHeureFr_(c.debut) + ' à ' + bplanHeureFr_(c.fin) + ' : ' + c.equipe + (c.chantier ? ' (chantier)' : '') + (c.lieu ? ', rendez-vous ' + c.lieu : ''); }).join('\n');
}
function lienPlanningBenevole_(id) {
  const b = String(lireReglages_().lien_formulaire_final || '').trim();
  if (!b) return '';
  return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'p=' + jetonDossier_(id) + (paramEdition_() ? '&' + paramEdition_() : '');
}
// Un email par bénévole : la liste de ses créneaux, son lien personnel, et le fichier agenda joint.
// Par défaut, seulement ceux dont le planning est nouveau ou a changé ; « tous » renvoie à tout le monde. On s'arrête avant la limite d'emails de Google.
function bplanEnvoyer_(d) {
  const vue = bplanVue_(), creneaux = bplanCreneaux_(), envois = bplanEnvois_();
  const modele = lireTextes_()['benevole_planning'] || { objet: TEXTES_DEFAUT.filter(function (t) { return t[0] === 'benevole_planning'; })[0][1], corps: TEXTES_DEFAUT.filter(function (t) { return t[0] === 'benevole_planning'; })[0][2] };
  const cibles = vue.benevoles.filter(function (b) { return b.mien; }).filter(function (b) { return Array.isArray(d.ids) && d.ids.length ? d.ids.indexOf(b.id) >= 0 && b.nb > 0 : (d.tous === true ? b.nb > 0 : (b.envoi === 'a_envoyer' || b.envoi === 'change')); });
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const f = creerOnglet_(classeur_(), BPLAN_ENVOIS, BPLAN_ENVOIS_ENTETES, []);
  let envoyes = 0, erreurs = 0, restants = 0;
  const details = [];
  cibles.forEach(function (b) {
    if (MailApp.getRemainingDailyQuota() < 3) { restants++; return; }
    const ligne = trouverSuivi_(b.id);
    if (!ligne) { erreurs++; details.push(b.prenom + ' : pas de ligne de suivi.'); return; }
    const sien = bplanDe_(b.id, creneaux);
    const vars = { prenom: b.prenom, edition: String(r.edition || FESTIVAL), planning: bplanTexte_(sien.creneaux), lien_planning: lienPlanningBenevole_(b.id), contact_benevoles: String(r.email_benevoles || ''), lien_whatsapp: String(r.lien_whatsapp_benevoles || '') };
    const objet = remplirTexte_(modele.objet, vars, false, false).texte, corps = remplirTexte_(modele.corps, vars, false, false).texte;
    const ics = Utilities.newBlob(bplanIcs_(sien.creneaux, b.prenom, vars.contact_benevoles), 'text/calendar', 'mon-planning-benevole.ics');
    const res = envoyerLibre_(ligne, objet, corps, ics, 'Planning bénévoles');
    if (res.statut !== 'Envoyé') { erreurs++; details.push(b.prenom + ' : ' + res.detail); return; }
    envoyes++;
    const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
    const e = envois[b.id];
    const valeurs = [[b.id, (b.prenom + ' ' + b.nom).trim(), quand, sien.empreinte]];
    if (e) f.getRange(e.ligne, 1, 1, 4).setNumberFormat('@').setValues(valeurs);
    else { f.getRange(f.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues(valeurs); envois[b.id] = { ligne: f.getLastRow() }; }
  });
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Planning bénévoles', 'plannings envoyés', envoyes + ' envoyé(s), ' + erreurs + ' erreur(s), ' + restants + ' restant(s)');
  return Object.assign(bplanVue_(), { envoyes: envoyes, erreurs: erreurs, restants: restants, details: details.slice(0, 10), mode: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST' });
}
// ---- Page personnelle (lien ?p=…) : le planning d'un bénévole, sans rien de privé sur les autres (prénoms seulement).
function planningBenevolePublic_(jeton) {
  if (!optionActive_('planning_benevoles')) return { ok: false, error: 'Le planning des bénévoles n’est pas activé.' };
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return { ok: false, error: 'Ce lien n’est pas valide.' };
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  let id = '';
  if (f && f.getLastRow() >= 2) f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(function (l) { if (!id && String(l[0]) === j) id = String(l[1]); });
  const s = id ? trouverSuivi_(id) : null;
  if (!s || s['Pôle'] !== POLE_BENEVOLE || ['Accepté', 'Confirmé'].indexOf(String(s['Sélection'])) < 0) return { ok: false, error: 'Ce lien n’est pas valide ou n’est plus actif. Écris à l’équipe des bénévoles.' };
  const creneaux = bplanCreneaux_(), prenoms = {};
  bplanBenevoles_().forEach(function (b) { prenoms[b.id] = b.prenom; });
  const siens = bplanDe_(id, creneaux).creneaux;
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  return { ok: true, prenom: String(s['Prénom'] || ''), edition: String(r.edition || FESTIVAL), contact: String(r.email_benevoles || ''), whatsapp: String(r.lien_whatsapp_benevoles || ''),
    creneaux: siens.map(function (c) { return { jour: c.jour, debut: c.debut, fin: c.fin, equipe: c.equipe, lieu: c.lieu, chantier: c.chantier, notes: c.notes, avec: c.benevoles.filter(function (x) { return x !== id; }).map(function (x) { return prenoms[x] || ''; }).filter(Boolean) }; }),
    ics: bplanIcs_(siens, String(s['Prénom'] || ''), String(r.email_benevoles || '')) };
}

// =====================================================================
// m2.8 : pôle, onglets « Emails » et « Vérifier ». Un email tel que la personne le reçoit (prénom d'exemple Léa),
// un test vers sa propre adresse, et la liste de ce qui manque pour ce pôle avec l'endroit où le régler.
// Rien n'est enregistré : la ligne d'exemple n'a pas d'id, donc aucun lien personnel n'est créé.
// =====================================================================
const EQ_EMAILS_POLE = ['recue', 'acceptee', 'attente', 'refusee', 'final_recu', 'confirmee'];
function eqLigneExemple_(pole) {
  return { id: '', 'Pôle': pole, 'Prénom': 'Léa', 'Nom': 'Exemple', 'Projet': 'Ton projet', 'Email': 'lea@exemple.fr', 'Formule': '', 'Origine': '' };
}
function eqEmailExemple_(pole, cle) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (EQ_EMAILS_POLE.indexOf(cle) < 0) return { ok: false, error: 'Email inconnu.' };
  const em = construireEmail_(cle, eqLigneExemple_(pole));
  const libelle = (typeof EQ_LIBELLES_TEXTES !== 'undefined' && EQ_LIBELLES_TEXTES[cle]) || cle;
  if (em.erreur) {
    const manque = String(em.erreur).replace(/^À compléter : /, '').replace(/ \(pôle : .*$/, '');
    return { ok: true, pole: pole, cle: cle, libelle: libelle, complet: false, manque: manque, manquants: em.manquants || [], objet: '', corps: '' };
  }
  const o = em.options;
  return { ok: true, pole: pole, cle: cle, libelle: libelle, complet: true, manque: '', objet: String(o.subject || '').replace(/^\[TEST pour [^\]]*\] /, ''), corps: String(o.body || ''), corps_html: String(o.htmlBody || '') };
}
function eqEmailTestMoi_(pole, cle, vers) {
  vers = String(vers || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(vers)) return { ok: false, error: 'Indique ton adresse email pour recevoir le test.' };
  if (CATEGORIES.indexOf(pole) < 0 || EQ_EMAILS_POLE.indexOf(cle) < 0) return { ok: false, error: 'Email inconnu.' };
  const em = construireEmail_(cle, eqLigneExemple_(pole));
  if (em.erreur) return { ok: false, error: em.erreur };
  const o = em.options; o.to = vers; o.subject = '[TEST] ' + String(o.subject || '').replace(/^\[TEST pour [^\]]*\] /, '');
  try { envoyerMail_(o); } catch (err) { return { ok: false, error: 'Gmail a refusé l’envoi : ' + String(err && err.message ? err.message : err).slice(0, 200) }; }
  return { ok: true, vers: vers };
}
// m2.10 : ce qui empêche les emails de partir, pour tous les pôles affichés (ceux de la référente seulement).
// Réponse : general = réglages communs (date des réponses, date limite, lien du dossier, nom), poles = [{ pole, manquants, ou }].
// Rien n'est envoyé : chaque email est préparé avec une ligne d'exemple (Léa), sans id.
const EQ_MANQUES_GENERAUX = ['edition', 'lien_final', 'date_limite', 'date_reponses'];
function eqEmailsManques_(sess) {
  const general = [], poles = [];
  CATEGORIES.forEach(function (nom) {
    if (sess && !eqPeutPole_(sess, nom)) return;
    const p = lirePole_(nom);
    if (String(p.affiche || 'OUI').trim().toUpperCase() === 'NON') return;
    const m = [];
    EQ_EMAILS_POLE.forEach(function (cle) {
      let em = null;
      try { em = construireEmail_(cle, eqLigneExemple_(nom)); } catch (err) { em = null; }
      ((em && em.manquants) || []).forEach(function (k) {
        if (EQ_MANQUES_GENERAUX.indexOf(k) >= 0) { if (general.indexOf(k) < 0) general.push(k); }
        else if (m.indexOf(k) < 0) m.push(k);
      });
    });
    poles.push({ pole: nom, manquants: m, ou: m.map(function (k) { return EMPLACEMENT_CHAMP[k] || k; }) });
  });
  return { ok: true, general: general, general_ou: general.map(function (k) { return EMPLACEMENT_CHAMP[k] || k; }), poles: poles };
}
// Chaque contrôle : { ok, libelle, ou, champ } ; « champ » = le réglage du pôle où aller (le Portail y emmène).
function eqPoleVerifier_(pole) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  const r = lireReglages_(), p = lirePole_(pole);
  const payant = String(p.payant || '').toUpperCase() === 'OUI';
  const c = [];
  const ajouter = function (ok, libelle, ou, onglet, champ) { c.push({ ok: !!ok, libelle: libelle, ou: ok ? '' : ou, onglet: onglet || 'infos', champ: champ || '' }); };
  const plein = function (v) { return String(v == null ? '' : v).trim() !== ''; };
  ajouter(String(p.affiche || 'OUI').toUpperCase() !== 'NON', 'Le pôle est affiché sur le formulaire', 'Infos : « Pôle affiché sur le formulaire »', 'infos', 'affiche');
  ajouter(poleOuvert_(p), 'Les candidatures du pôle sont ouvertes', 'Infos : l’interrupteur « Candidatures du pôle » en haut', 'infos', '');
  ajouter(p.payant === 'OUI' || p.payant === 'NON', 'Payant ou gratuit est choisi', 'Infos : « Payant ou gratuit »', 'infos', 'payant');
  if (payant) {
    ajouter(plein(p.montant), 'Le montant est écrit', 'Infos : « Montant »', 'infos', 'montant');
    if (String(p.paiement_mode || '').toLowerCase() === 'virement') ajouter(plein(p.virement), 'Les infos pour le virement sont écrites', 'Infos : « Infos pour le virement »', 'infos', 'virement');
    else ajouter(plein(p.lien), 'Le lien de paiement est écrit', 'Infos : « Lien de paiement »', 'infos', 'lien');
  }
  ajouter(plein(p.referent), 'Le nom de la référente est écrit', 'Infos : « Nom de la référente »', 'infos', 'referent');
  ajouter(plein(p.email_referent), 'L’email de la référente est écrit', 'Infos : « Email de la référente »', 'infos', 'email_referent');
  ajouter(plein(p.conditions), 'Les conditions de participation sont écrites', 'Infos : « Conditions de participation »', 'infos', 'conditions');
  ajouter(plein(r.lien_formulaire_final), 'Le lien du dossier final est réglé', 'Réglages, Général : « Lien du formulaire du dossier final »', 'general', 'lien_formulaire_final');
  ajouter(plein(p.whatsapp) || plein(r.lien_whatsapp), 'Un groupe WhatsApp est donné (facultatif)', 'Infos : « Lien du groupe WhatsApp du pôle »', 'infos', 'whatsapp');
  EQ_EMAILS_POLE.forEach(function (cle) {
    const ex = eqEmailExemple_(pole, cle);
    ajouter(ex.ok && ex.complet, 'Email « ' + ((ex && ex.libelle) || cle) + ' » complet', ex.ok ? 'Il manque : ' + ex.manque : (ex.error || ''), 'emails', cle);
  });
  return { ok: true, pole: pole, controles: c, nb_manquants: c.filter(function (x) { return !x.ok && !/facultatif/.test(x.libelle); }).length };
}

// =====================================================================
// m2.8 : IMPORTER UN FESTIVAL (administrateur seulement)
// Sources : les exemples (remplit seulement ce qui est vide), un autre Portail, même d'une version plus ancienne (adresse de son
// Sheet, même compte Google ou partagé avec lui), ou un fichier de réglages exporté. Un pôle qui n'a pas le même nom se range à la main.
// Copié : réglages (sauf ceux propres à ce Portail), pôles, textes des emails (communs et par pôle), questions.
// Jamais copié : les personnes, les dossiers, les emails envoyés, les fichiers du Drive, les contrats, les IBAN, les listes d'emails.
// Avant d'écrire : sauvegarde complète « avant import ». « Annuler l'import » remet les réglages de cette sauvegarde (pas les données).
// =====================================================================
const IMP_PHRASE = 'IMPORTER', IMP_PHRASE_ANNULER = 'ANNULER', IMP_PROP_SAUVEGARDE = 'import_sauvegarde';
// Réglages propres à CE Portail ou personnels : jamais importés.
const IMP_CLES_EXCLUES = ['mode_envoi', 'email_test', 'mot_de_passe_equipe', 'lien_portail', 'lien_formulaire_final', 'emails_de_test', 'liste_doree', 'liste_noire', 'demarrage_fait', 'lien_dossier_images', 'invitation_code', 'invitation_fin', 'invitation_pole'];
// Réglages qui sont des dates : décalés du nombre d'années choisi.
const IMP_CLES_DATES = ['premier_jour', 'dernier_jour', 'date_reponses', 'date_limite_dossier', 'jours_chantier', 'presence_debut', 'presence_fin'];
const IMP_COLONNES_DATES = ['Ouverture', 'Fermeture'];

function impIdSheet_(texte) {
  const t = String(texte || '').trim();
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(t) || /^([a-zA-Z0-9_-]{20,})$/.exec(t);
  return m ? m[1] : '';
}
function impValeur_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd') : v; }
// Lit les onglets de réglages d'un classeur (ce Portail, un autre, une sauvegarde) : un « instantané » sans aucune donnée de personne.
function impInstantane_(classeur, source) {
  const lire = function (nom) { const f = classeur.getSheetByName(nom); return f && f.getLastRow() >= 1 ? f.getDataRange().getValues() : []; };
  const reglages = {};
  lire(P_TABS.REGLAGES).slice(1).forEach(function (l) { const k = String(l[0] || '').trim(); if (k) reglages[k] = impValeur_(l[1]); });
  const pl = lire(P_TABS.POLES), entetes = (pl[0] || []).map(function (h) { return String(h).trim(); });
  const poles = pl.slice(1).filter(function (l) { return String(l[0] || '').trim(); }).map(function (l) {
    const o = {}; entetes.forEach(function (h, i) { if (h) o[h] = impValeur_(l[i]); }); return o;
  });
  const textes = lire(P_TABS.TEXTES).slice(1).filter(function (l) { return String(l[0] || '').trim(); }).map(function (l) { return [String(l[0]), String(l[1] || ''), String(l[2] || '')]; });
  const textesPole = lire(P_TABS.TEXTES_POLE).slice(1).filter(function (l) { return String(l[0] || '').trim() && String(l[1] || '').trim(); }).map(function (l) { return [String(l[0]), String(l[1]), String(l[2] || ''), String(l[3] || '')]; });
  const questions = lire(ONGLET_QUESTIONS).slice(1).filter(function (l) { return String(l[0] || '').trim(); }).map(function (l) { return [String(l[0]), String(l[1] || '')]; });
  return { format: 'portail-reglages-1', source: source || '', version: VERSION, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm'), reglages: reglages, poles: poles, textes: textes, textes_pole: textesPole, questions: questions };
}
// Les exemples : de quoi tester et un modèle de ce qu'on écrit. Seules les cases VIDES sont remplies.
function impExemples_() {
  const an = new Date().getFullYear() + 1;
  const cond = function (nom) {
    return 'Conditions de participation, pôle ' + nom + ' (EXEMPLE à remplacer par tes vraies conditions)\n\n' +
      '1. Ce que le festival offre : l’accès au festival pendant toute sa durée, le camping, et une place dans le programme.\n' +
      '2. Ce que tu t’engages à faire : être présent·e aux horaires prévus, respecter le lieu, les autres et le matériel.\n' +
      '3. Annulation : préviens ta référente au plus tôt. Après le dossier final, une annulation sans raison grave peut te fermer la prochaine édition.\n' +
      '4. Photos : le festival peut utiliser tes photos et ton texte pour sa communication.\n' +
      '5. Sélection : le nombre de places est limité. Toutes les candidatures reçoivent une réponse.';
  };
  const poles = CATEGORIES.map(function (c) {
    return { 'Pôle': c, 'Conditions (texte complet)': cond(nomAffiche_(c)), 'Référent': 'Camille (exemple)', 'Email référent': 'referente@exemple.fr' };
  });
  return { format: 'portail-reglages-1', source: 'exemples', exemples: true, reglages: {
    edition: 'Festival Exemple ' + an, premier_jour: an + '-07-15', dernier_jour: an + '-07-18',
    date_reponses: '15 mars ' + an, date_limite_dossier: '15 mai ' + an,
    infos_benevoles: 'Ton engagement : 4 heures par jour au maximum (EXEMPLE).\nCe qui est offert : l’entrée, le camping et un repas par jour de mission.\nPrésence : la veille du festival pour le montage, si tu peux.',
    texte_donnees: 'Tes réponses servent seulement à organiser ce festival. Elles ne sont ni vendues ni données (EXEMPLE à adapter).'
  }, poles: poles, textes: [], textes_pole: [], questions: [] };
}
function impDecalerTexte_(v, ans) {
  if (!ans) return v;
  return String(v == null ? '' : v).replace(/\b(19|20)(\d\d)\b/g, function (x) { return String(Number(x) + ans); });
}
// Prépare ce qui sera écrit, et ce qui ne le sera pas. Aucun écrit ici.
function impPreparer_(src, options) {
  options = options || {};
  const ans = Math.max(0, Math.min(3, Number(options.decalage_annees == null ? 1 : options.decalage_annees) || 0));
  const exemples = !!src.exemples;
  const actuels = lireReglages_();
  const cible = { reglages: {}, poles: {}, textes: [], textes_pole: [], questions: [] };
  const ignores = [], dates = [];
  Object.keys(src.reglages || {}).forEach(function (k) {
    if (IMP_CLES_EXCLUES.indexOf(k) >= 0) { ignores.push(k); return; }
    let v = src.reglages[k];
    if (IMP_CLES_DATES.indexOf(k) >= 0 && !exemples) { const nv = impDecalerTexte_(v, ans); if (String(nv) !== String(v)) dates.push({ cle: k, avant: String(v), apres: String(nv) }); v = nv; }
    if (exemples && String(actuels[k] == null ? '' : actuels[k]).trim()) return;   // exemples : seulement les cases vides
    if (String(actuels[k] == null ? '' : actuels[k]) !== String(v == null ? '' : v)) cible.reglages[k] = v;
  });
  // Pôles : même nom, ou la correspondance choisie dans l'aperçu. Un pôle sans correspondance n'est pas copié.
  const choix = options.correspondance || {};
  const correspondance = {}, inconnus = [];
  (src.poles || []).forEach(function (p) {
    const nom = String(p['Pôle'] || '').trim(); if (!nom) return;
    let vers = Object.prototype.hasOwnProperty.call(choix, nom) ? String(choix[nom] || '') : (CATEGORIES.indexOf(nom) >= 0 ? nom : '');
    if (vers && CATEGORIES.indexOf(vers) < 0) vers = '';
    correspondance[nom] = vers;
    if (!vers) { inconnus.push(nom); return; }
    const o = {};
    Object.keys(p).forEach(function (h) {
      if (h === 'Pôle' || POLES_HEADERS.indexOf(h) < 0) return;
      let v = p[h];
      if (IMP_COLONNES_DATES.indexOf(h) >= 0 && !exemples) v = impDecalerTexte_(v, ans);
      o[h] = v;
    });
    cible.poles[vers] = o;
  });
  const vers = function (pole) { return Object.prototype.hasOwnProperty.call(correspondance, pole) ? correspondance[pole] : (CATEGORIES.indexOf(pole) >= 0 ? pole : ''); };
  cible.textes = (src.textes || []).filter(function (t) { return t[0]; });
  cible.textes_pole = (src.textes_pole || []).map(function (t) { return [vers(t[0]), t[1], t[2], t[3]]; }).filter(function (t) { return t[0]; });
  cible.questions = (src.questions || []).map(function (q) { return [vers(q[0]), q[1]]; }).filter(function (q) { return q[0]; });
  return { cible: cible, ignores: ignores, dates: dates, correspondance: correspondance, inconnus: inconnus, decalage: exemples ? 0 : ans, exemples: exemples };
}
function impSource_(data) {
  const type = String(data.source || '');
  if (type === 'exemples') return { ok: true, src: impExemples_() };
  if (type === 'fichier') {
    let j = data.fichier;
    try { if (typeof j === 'string') j = JSON.parse(j); } catch (err) { return { ok: false, error: 'Ce fichier n’est pas un fichier de réglages du Portail.' }; }
    if (!j || j.format !== 'portail-reglages-1') return { ok: false, error: 'Ce fichier n’est pas un fichier de réglages du Portail (format inconnu).' };
    return { ok: true, src: j };
  }
  if (type === 'portail') {
    const id = impIdSheet_(data.adresse);
    if (!id) return { ok: false, error: 'Colle l’adresse du Google Sheet de l’autre festival (elle contient /d/…).' };
    if (id === edition_().sheetId) return { ok: false, error: 'C’est le Sheet de ce Portail : choisis celui de l’autre festival.' };
    let c = null;
    try { c = SpreadsheetApp.openById(id); } catch (err) { return { ok: false, error: 'Ce Sheet ne s’ouvre pas. Il doit être sur le même compte Google que ce Portail, ou partagé avec lui (le Portail ne change jamais un partage).' }; }
    if (!c.getSheetByName(P_TABS.REGLAGES) || !c.getSheetByName(P_TABS.POLES)) return { ok: false, error: 'Ce Sheet n’a pas les onglets « Réglages » et « Pôles » d’un Portail.' };
    return { ok: true, src: impInstantane_(c, c.getName()) };
  }
  return { ok: false, error: 'Choisis d’où importer.' };
}
function impApercu_(data) {
  const s = impSource_(data); if (!s.ok) return s;
  const p = impPreparer_(s.src, data);
  const nbQuestions = p.cible.questions.length;
  return { ok: true, source: s.src.source || '', exemples: p.exemples, decalage: p.decalage,
    reglages: Object.keys(p.cible.reglages), ignores: p.ignores, dates: p.dates,
    poles: Object.keys(p.cible.poles), correspondance: p.correspondance, inconnus: p.inconnus, categories: CATEGORIES,
    nb_textes: p.cible.textes.length, nb_textes_pole: p.cible.textes_pole.length, nb_questions: nbQuestions,
    phrase: IMP_PHRASE, sauvegarde_precedente: String(PropertiesService.getScriptProperties().getProperty(IMP_PROP_SAUVEGARDE) || '') ? true : false };
}
// Écrit un instantané préparé dans ce Portail.
function impEcrire_(cible, exemples) {
  const c = classeur_();
  // Réglages (clé / valeur) : la ligne existante est mise à jour, une clé nouvelle est ajoutée.
  const fr = c.getSheetByName(P_TABS.REGLAGES);
  cacheInvalider_();   // m2.32 : on écrit ici, le cache est vidé
  if (fr && Object.keys(cible.reglages).length) {
    const lignes = fr.getLastRow() >= 2 ? fr.getRange(2, 1, fr.getLastRow() - 1, 2).getValues() : [];
    Object.keys(cible.reglages).forEach(function (k) {
      const i = lignes.findIndex(function (l) { return String(l[0]).trim() === k; });
      if (i >= 0) fr.getRange(i + 2, 2).setValue(cible.reglages[k]);
      else { fr.appendRow([k, cible.reglages[k]]); lignes.push([k, cible.reglages[k]]); }
    });
  }
  // Pôles : par en-tête ; exemples : seulement les cases vides.
  const fp = c.getSheetByName(P_TABS.POLES);
  if (fp && Object.keys(cible.poles).length) {
    const tout = fp.getDataRange().getValues(), ent = tout[0].map(function (h) { return String(h).trim(); });
    Object.keys(cible.poles).forEach(function (pole) {
      const i = tout.findIndex(function (l, k) { return k > 0 && String(l[0]).trim() === pole; });
      if (i < 0) return;
      const o = cible.poles[pole];
      Object.keys(o).forEach(function (h) {
        const col = ent.indexOf(h); if (col < 0) return;
        if (exemples && String(tout[i][col] == null ? '' : tout[i][col]).trim()) return;
        fp.getRange(i + 1, col + 1).setValue(o[h]);
      });
    });
  }
  // Textes communs, textes par pôle, questions : remplacés en entier quand la source en a.
  const remplacer = function (nom, entetes, lignes) {
    if (!lignes.length) return;
    const f = creerOnglet_(c, nom, entetes, []);
    if (f.getLastRow() >= 2) f.getRange(2, 1, f.getLastRow() - 1, Math.max(entetes.length, f.getLastColumn())).clearContent();
    f.getRange(2, 1, lignes.length, entetes.length).setValues(lignes.map(function (l) { const x = l.slice(0, entetes.length); while (x.length < entetes.length) x.push(''); return x; }));
  };
  if (!exemples) {
    remplacer(P_TABS.TEXTES, ['Clé', 'Objet', 'Corps'], cible.textes);
    remplacer(P_TABS.TEXTES_POLE, ['Pôle', 'Clé', 'Objet', 'Texte'], cible.textes_pole);
    remplacer(ONGLET_QUESTIONS, ['Pôle', 'Questions (ne pas modifier à la main)', 'Mis à jour'], cible.questions.map(function (q) { return [q[0], q[1], Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm')]; }));
  }
  memoVider_();
}
function impAppliquer_(data) {
  if (String(data.confirmation || '').trim() !== IMP_PHRASE) return { ok: false, error: 'Écris exactement « ' + IMP_PHRASE + ' » pour confirmer.' };
  const s = impSource_(data); if (!s.ok) return s;
  const p = impPreparer_(s.src, data);
  let sauvegarde = null;
  try { sauvegarde = eqSauvegardeCreer_('avant import'); } catch (err) { return { ok: false, error: 'La sauvegarde n’a pas pu être faite : rien n’est importé. ' + String(err && err.message ? err.message : err).slice(0, 200) }; }
  PropertiesService.getScriptProperties().setProperty(IMP_PROP_SAUVEGARDE, sauvegarde.id);
  impEcrire_(p.cible, p.exemples);
  eqJournalReglage_('Administrateur', 'Import', String(s.src.source || ''), Object.keys(p.cible.reglages).length + ' réglages, ' + Object.keys(p.cible.poles).length + ' pôles (sauvegarde : ' + sauvegarde.nom + ')');
  return { ok: true, sauvegarde: sauvegarde.nom, reglages: Object.keys(p.cible.reglages).length, poles: Object.keys(p.cible.poles).length, textes: p.cible.textes.length + p.cible.textes_pole.length, questions: p.cible.questions.length };
}
// Remet les réglages, pôles, textes et questions de la sauvegarde « avant import ». Les inscriptions arrivées depuis ne bougent pas.
function impAnnuler_(confirmation) {
  if (String(confirmation || '').trim() !== IMP_PHRASE_ANNULER) return { ok: false, error: 'Écris exactement « ' + IMP_PHRASE_ANNULER + ' » pour confirmer.' };
  const id = String(PropertiesService.getScriptProperties().getProperty(IMP_PROP_SAUVEGARDE) || '');
  if (!id) return { ok: false, error: 'Aucun import à annuler.' };
  let c = null;
  try { c = SpreadsheetApp.openById(id); } catch (err) { return { ok: false, error: 'La sauvegarde « avant import » est introuvable dans le Drive.' }; }
  const inst = impInstantane_(c, 'sauvegarde avant import');
  if (!Object.keys(inst.reglages).length || !inst.poles.length) return { ok: false, error: 'La sauvegarde « avant import » est illisible : rien n’est changé.' };
  const cible = { reglages: {}, poles: {}, textes: inst.textes, textes_pole: inst.textes_pole, questions: inst.questions };
  const actuels = lireReglages_();
  Object.keys(actuels).concat(Object.keys(inst.reglages)).forEach(function (k) {
    const v = Object.prototype.hasOwnProperty.call(inst.reglages, k) ? inst.reglages[k] : '';
    if (String(actuels[k] == null ? '' : actuels[k]) !== String(v == null ? '' : v)) cible.reglages[k] = v;
  });
  inst.poles.forEach(function (p) { const nom = String(p['Pôle'] || ''); if (CATEGORIES.indexOf(nom) < 0) return; const o = {}; Object.keys(p).forEach(function (h) { if (h !== 'Pôle') o[h] = p[h]; }); cible.poles[nom] = o; });
  // Un onglet vide dans la sauvegarde (rien de réglé) le redevient ici.
  const vider = function (nom, n) { if (n) return; const f = classeur_().getSheetByName(nom); if (f && f.getLastRow() >= 2) f.getRange(2, 1, f.getLastRow() - 1, f.getLastColumn()).clearContent(); };
  impEcrire_(cible, false);
  vider(P_TABS.TEXTES_POLE, inst.textes_pole.length); vider(ONGLET_QUESTIONS, inst.questions.length);
  PropertiesService.getScriptProperties().deleteProperty(IMP_PROP_SAUVEGARDE);
  memoVider_();
  eqJournalReglage_('Administrateur', 'Import annulé', '', 'réglages remis comme avant l’import');
  return { ok: true };
}

// ---------- m2.8 : clôturer l'édition : sauvegarde, puis les trois formulaires fermés. Rien n'est effacé. ----------
const EQ_PHRASE_CLOTURER = 'CLÔTURER';
function eqEditionCloturer_(confirmation) {
  if (String(confirmation || '').trim().toUpperCase() !== EQ_PHRASE_CLOTURER) return { ok: false, error: 'Écris exactement « ' + EQ_PHRASE_CLOTURER + ' » pour confirmer.' };
  let s = null;
  try { s = eqSauvegardeCreer_('clôture'); } catch (err) { return { ok: false, error: 'La sauvegarde n’a pas pu être faite : rien n’est clôturé.' }; }
  const fr = classeur_().getSheetByName(P_TABS.REGLAGES);
  cacheInvalider_();   // m2.32 : on écrit ici, le cache est vidé
  const lignes = fr.getLastRow() >= 2 ? fr.getRange(2, 1, fr.getLastRow() - 1, 1).getValues() : [];
  ['candidatures_ouvertes', 'formulaire_final_ouvert', 'benevoles_ouverts'].forEach(function (k) {
    const i = lignes.findIndex(function (l) { return String(l[0]).trim() === k; });
    if (i >= 0) fr.getRange(i + 2, 2).setValue('NON'); else fr.appendRow([k, 'NON']);
  });
  memoVider_();
  eqJournalReglage_('Administrateur', 'Clôture de l’édition', '', 'formulaires fermés (sauvegarde : ' + s.nom + ')');
  return { ok: true, sauvegarde: s.nom };
}

// ---------- m2.8 : effacer les données personnelles (sur demande seulement, jamais automatique) ----------
// Vide les onglets de personnes (comme une nouvelle édition) ET met à la corbeille les sauvegardes, qui en contiennent aussi.
// Réglages, pôles, textes et questions restent. Les dossiers des personnes dans le Drive ne sont pas touchés : à supprimer à la main.
const EQ_PHRASE_EFFACER = 'EFFACER';
function eqDonneesEffacerApercu_() {
  const a = eqNouvelleEditionApercu_();
  let nbSauv = 0;
  try { nbSauv = eqSauvegardeListe_().length; } catch (err) { nbSauv = 0; }
  return { ok: true, lignes: a.lignes, total: a.total, sauvegardes: nbSauv, phrase: EQ_PHRASE_EFFACER };
}
function eqDonneesEffacer_(confirmation) {
  if (String(confirmation || '').trim().toUpperCase() !== EQ_PHRASE_EFFACER) return { ok: false, error: 'Écris exactement « ' + EQ_PHRASE_EFFACER + ' » pour confirmer.' };
  const classeur = classeur_();
  let n = 0;
  eqOngletsAVider_().forEach(function (nom) {
    const f = classeur.getSheetByName(nom);
    if (f && f.getLastRow() >= 2) { n += f.getLastRow() - 1; f.getRange(2, 1, f.getLastRow() - 1, f.getLastColumn()).clearContent(); }
  });
  let s = 0;
  try { eqSauvegardeListe_().forEach(function (x) { try { DriveApp.getFileById(x.id).setTrashed(true); s++; } catch (err) { /* déjà partie */ } }); } catch (err) { /* pas de dossier de sauvegardes */ }
  PropertiesService.getScriptProperties().deleteProperty(IMP_PROP_SAUVEGARDE);
  memoVider_();
  eqJournalReglage_('Administrateur', 'Données personnelles effacées', '', n + ' lignes, ' + s + ' sauvegardes à la corbeille');
  return { ok: true, lignes: n, sauvegardes: s };
}

// =====================================================================
// m2.54 (MJ, 17 déc) : la RÉFÉRENTE MODIFIE UN DOSSIER REÇU depuis le Portail (bouton « Modifier le dossier » de la fiche).
// Mêmes champs que le lien personnel (textes, personnes du groupe, téléphone, besoins techniques, musiciens volants, hébergement), sans date limite.
// La fiche (Doc + PDF) et la fiche technique créée dans le formulaire sont refaites ; les liens Drive restent les mêmes.
// Chaque changement est noté dans « Modifications dossier » avec le nom de la référente.
// =====================================================================
function eqDossierRecu_(id) {
  if (!eqIdValide_(id)) return null;
  const classeur = classeur_();
  for (let i = 0; i < CATEGORIES.length; i++) {
    const pole = CATEGORIES[i], tab = TABS[pole];
    if (!tab || tab === 'Bénévoles') continue;
    const ligne = existingRow_(classeur, tab, id);
    if (ligne) return { pole: pole, tab: tab, ligne: ligne, d: { id: id, pole: pole, projet: String(ligne.name || ''), prenom: String(ligne.first_name || ''), nom: String(ligne.last_name || '') } };
  }
  return null;
}
function eqDossierContenu_(id) {
  const x = eqDossierRecu_(id);
  if (!x) return { ok: false, error: 'Le dossier final de cette personne n’est pas encore reçu.' };
  return { ok: true, pole: x.pole, projet: x.d.projet, contenu: contenuModifiable_(x.pole, x.tab, x.ligne), groupe: contenuGroupe_(x.tab, x.ligne), membres_max: CONTENU_MEMBRES_MAX,
    fiche_technique: String(x.ligne.technical_sheet || ''), ft_refaisable: (function () { try { return !!ftReponsesLire_(folderFromUrl_(x.ligne.drive_folder)); } catch (e) { return false; } })() };
}
function eqDossierModifier_(id, data) {
  const x = eqDossierRecu_(id);
  if (!x) return { ok: false, error: 'Le dossier final de cette personne n’est pas encore reçu.' };
  try {
    const r = modifierContenuDossier_({ valeurs: data.valeurs, groupe: data.groupe, photos: {} }, { d: x.d, qui: EQ_AUTEUR || 'Équipe' });
    cacheInvalider_();
    if (r.rien) return { ok: true, rien: true };
    return Object.assign(eqDossierContenu_(id), { ok: true, enregistre: true });
  } catch (err) { return { ok: false, error: err.message }; }
}
// « Refaire le PDF » : la fiche (Doc et PDF) et la fiche technique créée dans le formulaire, avec les réponses du Sheet. Mêmes liens.
function eqPdfRefaire_(id) {
  const x = eqDossierRecu_(id);
  if (!x) return { ok: false, error: 'Le dossier final de cette personne n’est pas encore reçu.' };
  const classeur = classeur_();
  let url = '';
  try { url = reconstruireUneFiche_(classeur, x.tab, x.ligne); } catch (err) { return { ok: false, error: 'La fiche n’a pas pu être refaite : ' + err.message }; }
  const apres = existingRow_(classeur, x.tab, id) || x.ligne;
  let ft = { fait: false };
  try { ft = { fait: !!ftReponsesLire_(folderFromUrl_(apres.drive_folder)), raison: String(apres.technical_sheet || '').trim() ? 'pdf_artiste' : 'aucune' }; } catch (e) { /* pas de dossier */ }
  try {
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), id, x.pole, x.d.projet, 'PDF refaits', '', 'Fiche' + (ft.fait ? ' et fiche technique' : ''), EQ_AUTEUR || 'Équipe']);
  } catch (e) { /* journal facultatif */ }
  cacheInvalider_();
  return { ok: true, fiche: url, lien_pdf: lienPdfFiche_(url, apres.drive_folder), fiche_technique: String(apres.technical_sheet || ''), ft_refaite: ft.fait, ft_raison: ft.fait ? '' : ft.raison };
}

// =====================================================================
// m2.64 (Holly, 18 déc) : DÉMO EN LIGNE. Réglage « demo_publique » = OUI (seulement sur le Portail de démo, jamais chez un client).
// La page de connexion montre « Entrer dans la démo » : une session « Visiteur démo » sans mot de passe.
// Le visiteur essaie tout (statuts, emails en mode TEST, planning…) sauf ce qui changerait la démo pour tout le monde :
// réglages, textes des emails, pôles, comptes, questions, données, nouvelle édition, sauvegardes. L'Administration reste fermée.
// =====================================================================
const EQ_OPS_DEMO_INTERDITES = ['pole_ecrire', 'reglages_ecrire', 'texte_ecrire', 'donnees_ecrire', 'questions_ecrire', 'valeurs_validees_appliquer', 'nouvelle_edition', 'sauvegarde_restaurer', 'sousref_creer', 'sousref_modifier', 'sousref_inviter', 'sousref_reinitialiser', 'sousref_supprimer', 'profil_supprimer', 'programme_publier', 'invitations_envoyer', 'mon_code_changer', 'passerelle_regler', 'passerelle_listes', 'demo_creer', 'demo_supprimer', 'entraide_masquer', 'type_atelier_changer'];
function demoPubliqueActive_() {
  try { return String(lireReglages_().demo_publique || '').trim().toUpperCase() === 'OUI' && String(lireReglages_().mode_envoi || 'TEST').trim().toUpperCase() !== 'REEL'; } catch (e) { return false; }
}
function demoEntrer_() {
  if (!demoPubliqueActive_()) return { ok: false, error: 'La démo n’est pas ouverte sur ce Portail.' };
  const jeton = eqNouveauJeton_();
  CacheService.getScriptCache().put('eq_jeton_' + jeton, JSON.stringify({ c: 'demo' }), EQ_SESSION_SECONDES);
  try { eqJournaliserConnexion_(jeton); } catch (e) { /* journal facultatif */ }
  return { ok: true, token: jeton, compte: { nom: 'Visiteur démo', role: 'maitre', poles: [], doit_changer: false, demo: true } };
}

// m2.64 : la liste des repas (dossiers reçus des pôles avec accueil). Chaque référente ne voit que ses pôles ; l'organisation voit tout.
function eqRepasListe_(sess) {
  const cfg = repasConfig_();
  if (!cfg) return { ok: true, actif: false };
  const classeur = classeur_(), parJour = {}, personnes = [];
  cfg.jours.forEach(function (j) { parJour[j] = {}; cfg.repas.forEach(function (r) { parJour[j][r] = { total: 0, regimes: {} }; }); });
  CATEGORIES.forEach(function (pole) {
    const tab = TABS[pole];
    if (!tab || tab === 'Bénévoles') return;
    if (sess.poles && sess.poles.length && sess.role !== 'maitre' && sess.poles.indexOf(pole) < 0) return;
    const f = classeur.getSheetByName(tab);
    if (!f || f.getLastRow() < 2) return;
    const v = f.getDataRange().getValues(), H = v[0].map(function (h) { return String(h).trim(); });
    const cols = columnsFor_(tab), cle = function (k) { const c = cols.filter(function (x) { return x.key === k; })[0]; return c ? H.indexOf(c.label) : -1; };
    const iData = cle('accueil_data'), iNom = cle('name'), iP = cle('first_name'), iN = cle('last_name');
    if (iData < 0) return;
    for (let r = 1; r < v.length; r++) {
      let d = {}; try { d = JSON.parse(String(v[r][iData] || '{}')) || {}; } catch (e) { d = {}; }
      const o = repasLire_(d.repas);
      if (!Object.keys(o).length) continue;
      const regime = String(d.regime || '').trim() || 'Non précisé';
      const nom = [iP >= 0 ? v[r][iP] : '', iN >= 0 ? v[r][iN] : ''].join(' ').trim() || (iNom >= 0 ? String(v[r][iNom]) : '');
      const projet = iNom >= 0 ? String(v[r][iNom] || '') : '';
      Object.keys(o).forEach(function (j) { if (!parJour[j]) return; o[j].forEach(function (rp) { const c = parJour[j][rp]; if (!c) return; c.total++; c.regimes[regime] = (c.regimes[regime] || 0) + 1; c.groupes = c.groupes || {}; c.groupes[pole] = (c.groupes[pole] || 0) + 1; }); });
      personnes.push({ nom: nom, projet: projet, pole: pole, regime: regime, allergies: String(d.allergies || ''), repas: o });
    }
  });
  // m2.81 : les repas des bénévoles, d'après leur planning : un repas compte quand un de leurs créneaux couvre l'heure de ce repas
  // (petit-déjeuner 7 h-10 h, déjeuner 11 h 30-14 h 30, dîner 18 h 30-21 h 30). Une seule fois par personne et par repas.
  const fenetre = function (nomRepas) { const n = String(nomRepas || '').toLowerCase(); if (n.indexOf('petit') === 0 || n.indexOf('bru') === 0) return [420, 600]; if (n.indexOf('déj') === 0 || n.indexOf('dej') === 0) return [690, 870]; if (n.indexOf('dîn') === 0 || n.indexOf('din') === 0 || n.indexOf('sou') === 0) return [1110, 1290]; return null; };
  const minutes = function (h) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(h || '')); return m ? (+m[1]) * 60 + (+m[2]) : -1; };
  let benevolesRepas = 0;
  if (sess.role === 'maitre' || !(sess.poles && sess.poles.length) || sess.poles.indexOf(POLE_BENEVOLE) >= 0) {
    try {
      const vus = {};
      bplanCreneaux_().forEach(function (c) {
        if (!parJour[c.jour]) return;
        const d0 = minutes(c.debut); let d1 = minutes(c.fin); if (d0 < 0 || d1 < 0) return; if (d1 <= d0) d1 += 1440;
        cfg.repas.forEach(function (rp) {
          const w = fenetre(rp); if (!w || d1 <= w[0] || d0 >= w[1]) return;
          c.benevoles.forEach(function (b) { const k = c.jour + '|' + rp + '|' + b; if (vus[k]) return; vus[k] = true;
            const cc = parJour[c.jour][rp]; cc.total++; cc.regimes['Non précisé'] = (cc.regimes['Non précisé'] || 0) + 1; cc.groupes = cc.groupes || {}; cc.groupes[POLE_BENEVOLE] = (cc.groupes[POLE_BENEVOLE] || 0) + 1; benevolesRepas++; });
        });
      });
    } catch (e) { /* pas de planning des bénévoles */ }
  }
  personnes.sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
  return { ok: true, actif: true, jours: cfg.jours, repas: cfg.repas, regimes: cfg.regimes, par_jour: parJour, personnes: personnes, repas_benevoles: benevolesRepas };
}

// m2.65 (Holly, 18 déc) : la référente Workshops change le type d'atelier d'une personne (Immersion -> Découverte, ou l'inverse), au cas par cas.
// Seule la colonne « Formule » du Suivi change : le dossier final suit (questions de l'immersion ou non). Les réponses déjà envoyées restent.
function eqTypeAtelierInfo_(id) {
  const s = trouverSuivi_(id);
  const t = typesAtelier_();
  if (!s || s['Pôle'] !== 'Atelier' || !t.actif) return null;
  return { nom1: t.nom1, nom2: t.nom2, actuel: String(s['Formule'] || '').trim() === t.nom2 ? '2' : '1' };
}
function eqTypeAtelierChanger_(id, type) {
  if (!eqIdValide_(id) || ['1', '2'].indexOf(type) < 0) return { ok: false, error: 'Type inconnu.' };
  const t = typesAtelier_();
  if (!t.actif) return { ok: false, error: 'Le 2e type d’atelier n’est pas activé (Mise en route).' };
  const s = trouverSuivi_(id);
  if (!s || s['Pôle'] !== 'Atelier') return { ok: false, error: 'Cette personne n’est pas dans les Workshops.' };
  const f = feuilleSuivi_(), H = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0], col = H.indexOf('Formule') + 1;
  const ids = f.getRange(2, 1, f.getLastRow() - 1, 1).getValues();
  let rang = -1; for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) { rang = i + 2; break; }
  if (rang < 0 || col < 1) return { ok: false, error: 'Ligne introuvable.' };
  f.getRange(rang, col).setValue(type === '2' ? t.nom2 : t.nom1);
  cacheInvalider_();
  return { ok: true, type_atelier: eqTypeAtelierInfo_(id) };
}

// =====================================================================
// m2.73 (décidé le 10 déc, fait le 19 déc) : CHANGER DE PÔLE un PARTICIPANT (dossier final reçu).
// 1) Aperçu (confirmer: false) : ce qui manquera dans le nouveau pôle, et ce qui n'y a pas de colonne (gardé en note).
// 2) Confirmé : la ligne passe dans l'onglet du nouveau pôle (colonnes communes reprises). Avant, une copie complète de l'ancienne ligne
//    est gardée dans l'onglet « Changements de pôle » : rien n'est perdu. Suivi, Candidatures, « Toutes les inscriptions » et dossier Drive suivent. Noté.
// 3) S'il manque des réponses : un email « complète ton dossier » est PRÉPARÉ (jamais envoyé seul), avec le lien personnel ; le lien personnel
//    montre les questions du nouveau pôle (besoins techniques), à remplir.
// =====================================================================
const ONGLET_CHANGEMENTS_POLE = 'Changements de pôle';
const POLE_CHANGE_SYSTEME = ['category', 'name', 'drive_folder', 'media_folder', 'document_url', 'submission_id', 'timestamp', 'consent'];
function eqPoleChangeManques_(cible, ligne) {
  const tabC = TABS[cible];
  const colsC = columnsFor_(tabC).map(function (c) { return c.key; });
  const imp = (CONTENU_TECH_POLE[tabC] || []).slice();
  if (cible === 'Artiste') imp.unshift('artist_type'); else imp.unshift('title_pro');
  if (tabC === 'Ateliers') imp.unshift('atelier_type');
  const lib = {}; CONTENU_TECH.forEach(function (c) { lib[c[0]] = c[2]; });
  return imp.filter(function (k) { return colsC.indexOf(k) >= 0 && !String(ligne[k] == null ? '' : ligne[k]).trim(); })
    .map(function (k) { const col = columnsFor_(tabC).filter(function (c) { return c.key === k; })[0]; return { key: k, label: lib[k] || (col ? col.label : k) }; });
}
function eqChangerPoleParticipant_(sess, id, nouveau, confirmer, preparerEmail) {
  const x = eqDossierRecu_(id);
  if (!x) return { ok: false, error: 'Dossier final introuvable.' };
  const cible = eqPoleNom_(nouveau);
  if (!cible || CATEGORIES.indexOf(cible) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (cible === x.pole) return { ok: false, error: 'La fiche est déjà dans ce pôle.' };
  if (cible === POLE_BENEVOLE || x.pole === POLE_BENEVOLE || !TABS[cible] || TABS[cible] === 'Bénévoles') return { ok: false, error: 'Les bénévoles ne changent pas de pôle ici.' };
  const classeur = classeur_(), tabA = x.tab, tabC = TABS[cible];
  const colsA = columnsFor_(tabA), colsC = columnsFor_(tabC);
  const clesC = colsC.map(function (c) { return c.key; });
  // ce qui n'a pas de colonne dans le nouveau pôle (et n'est pas vide) : gardé en note sur la nouvelle ligne
  const perdus = colsA.filter(function (c) { return clesC.indexOf(c.key) < 0 && String(x.ligne[c.key] == null ? '' : x.ligne[c.key]).trim(); })
    .map(function (c) { return { key: c.key, label: c.label, valeur: String(x.ligne[c.key]) }; });
  const manques = eqPoleChangeManques_(cible, x.ligne);
  if (!confirmer) return { ok: true, apercu: true, avant: x.pole, pole: cible, projet: x.d.projet, manques: manques, perdus: perdus.map(function (p) { return { label: p.label, valeur: p.valeur.slice(0, 200) }; }) };
  // 1) copie complète de l'ancienne ligne (rien n'est perdu)
  const fA = classeur.getSheetByName(tabA);
  const valsA = fA.getDataRange().getValues(), HA = valsA[0];
  const iRef = HA.indexOf('Référence d’inscription');
  let rangA = -1; for (let i = 1; i < valsA.length; i++) if (valsA[i][iRef] === id) { rangA = i + 1; break; }
  if (rangA < 0) return { ok: false, error: 'Ligne du dossier introuvable.' };
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), PAR = sess.nom || (sess.id === 'commun' ? 'Orga' : 'Équipe');
  const arch = creerOnglet_(classeur, ONGLET_CHANGEMENTS_POLE, ['Date', 'Id', 'Ancien pôle', 'Nouveau pôle', 'Projet', 'Par', 'Ancienne ligne complète (JSON)'], []);
  const ancienne = {}; HA.forEach(function (h, j) { if (h) ancienne[h] = valsA[rangA - 1][j] instanceof Date ? Utilities.formatDate(valsA[rangA - 1][j], 'Europe/Paris', 'dd/MM/yyyy HH:mm') : valsA[rangA - 1][j]; });
  arch.appendRow([quand, id, x.pole, cible, x.d.projet, PAR, JSON.stringify(ancienne).slice(0, 49000)]);
  // 2) la nouvelle ligne dans l'onglet du nouveau pôle
  const fC = ensureSheet_(classeur, tabC);
  const HC = fC.getRange(1, 1, 1, fC.getLastColumn()).getValues()[0];
  const ligneC = HC.map(function (h) {
    const col = colsC.filter(function (c) { return c.label === h; })[0];
    if (!col) return '';
    if (col.key === 'category') return cible;
    const j = HA.indexOf(h);
    if (j >= 0) return valsA[rangA - 1][j];
    const ca = colsA.filter(function (c) { return c.key === col.key; })[0];
    if (ca) { const k = HA.indexOf(ca.label); if (k >= 0) return valsA[rangA - 1][k]; }
    return '';
  });
  fC.appendRow(ligneC);
  const rangC = fC.getLastRow();
  if (perdus.length) { try { fC.getRange(rangC, Math.max(1, HC.indexOf(colsC.filter(function (c) { return c.key === 'name'; })[0].label) + 1)).setNote('Venu de « ' + nomAffiche_(x.pole) + ' » le ' + quand + '. Réponses sans colonne ici :\n' + perdus.map(function (p) { return p.label + ' : ' + p.valeur; }).join('\n').slice(0, 20000)); } catch (e) { /* note facultative */ } }
  // 3) l'ancienne ligne quitte l'onglet de l'ancien pôle (sa copie complète est dans « Changements de pôle »)
  fA.deleteRow(rangA);
  // 4) Suivi, Candidatures, Toutes les inscriptions : le pôle suit
  const majPole = function (nomOnglet, cleId, clePole) {
    const f = classeur.getSheetByName(nomOnglet); if (!f || f.getLastRow() < 2) return;
    const H = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0], iI = H.indexOf(cleId), iP = H.indexOf(clePole);
    if (iI < 0 || iP < 0) return;
    const ids = f.getRange(2, iI + 1, f.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) f.getRange(i + 2, iP + 1).setValue(cible);
  };
  majPole(P_TABS.SUIVI, 'id', 'Pôle');
  majPole(P_TABS.CANDIDATURES, 'id', 'Pôle');
  try { const colCat = columnsFor_('Toutes les inscriptions').filter(function (c) { return c.key === 'category'; })[0]; majPole('Toutes les inscriptions', 'Référence d’inscription', colCat ? colCat.label : 'Catégorie'); } catch (e) { /* onglet absent */ }
  // 5) dossier Drive : déplacé dans « Candidatures/<nouveau pôle> » (jamais copié ni supprimé)
  let noteDrive = '';
  try {
    const cand = classeur.getSheetByName(P_TABS.CANDIDATURES), H = CANDIDATURES_HEADERS;
    let url = '';
    if (cand && cand.getLastRow() >= 2) cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues().some(function (v) { if (String(v[H.indexOf('id')]) === id) { url = String(v[H.indexOf('Dossier Drive')] || ''); return true; } return false; });
    if (url) folderFromUrl_(url).moveTo(subfolder_(subfolder_(racineEdition_(), 'Candidatures'), cible.replace(/[\\\/:*?"<>|]/g, '-')));
  } catch (err) { noteDrive = ' (dossier Drive non déplacé : ' + err.message + ')'; }
  // 6) la fiche (Doc et PDF) refaite avec le nouveau pôle, mêmes liens
  try { const nl = existingRow_(classeur, tabC, id); if (nl) reconstruireUneFiche_(classeur, tabC, nl); } catch (err) { Logger.log('Changer de pôle : fiche : ' + err.message); }
  // 7) journal
  try {
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([quand, id, cible, x.d.projet, 'Pôle (dossier final reçu)', x.pole, cible + noteDrive + (manques.length ? ' · à compléter : ' + manques.map(function (m) { return m.label; }).join(', ') : ''), PAR]);
  } catch (err) { Logger.log('Changer de pôle : journal : ' + err.message); }
  // 8) email préparé s'il manque des réponses (jamais envoyé seul)
  let email = false;
  if (manques.length && preparerEmail) {
    try {
      PropertiesService.getScriptProperties().setProperty(cleProp_('manq_' + id), manques.map(function (m) { return m.label; }).join('\n'));
      const s = trouverSuivi_(id);
      if (s) { const r = preparerEmail_('complement_pole', s); email = !!(r !== false); }
    } catch (err) { Logger.log('Changer de pôle : email : ' + err.message); }
  }
  cacheInvalider_();
  return { ok: true, pole: cible, avant: x.pole, note: noteDrive, manques: manques, email_prepare: email };
}
