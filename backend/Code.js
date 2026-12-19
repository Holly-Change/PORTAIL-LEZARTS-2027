/**

 * PORTAIL FESTIVAL : modèle pour un nouveau client

 * Inscriptions, bénévoles, photos et besoins techniques.

 *

 * INSTALLATION

 * 1. Coller ce code dans le nouveau projet Apps Script du Sheet 2027.

 * 2. Exécuter initialiser2027 et accepter les autorisations Google.

 * 3. Déployer comme application Web, exécutée en tant que propriétaire.

 * 4. Reporter la nouvelle URL /exec dans le formulaire HTML.

 *

 * Les identifiants du Sheet et du dossier 2027 sont déjà renseignés.

 */



// =====================================================================

// 01. RÉGLAGES DE L’ÉDITION

// =====================================================================

// ===================== À REMPLIR POUR CHAQUE CLIENT =====================
// Les 4 lignes suivantes sont les SEULES à changer dans le code pour un nouveau client. Tout le reste se règle dans le Portail.
const FESTIVAL = 'Mon Festival 2027';                 // nom par défaut (remplacé par « Nom de l'édition » dans le Portail)

const ACCESS_CODE = 'CODE-A-CHANGER';                // vérifié par le script seulement (il n'est plus écrit dans index.html)

const ROOT_FOLDER_ID = 'ID-DU-DOSSIER-DRIVE';         // l'identifiant du dossier Drive principal du client

const SHEET_ID = 'ID-DU-SHEET';                      // l'identifiant du Sheet de la 1re édition (les éditions suivantes sont dans la liste des éditions)
// ========================================================================

// ---- Éditions : chaque édition a son Sheet et son dossier Drive. Le script, les comptes, le mot de passe administrateur et les options sont ceux du CLIENT.
// La liste est gardée dans les propriétés du script (pas dans un onglet que le client peut modifier). L'édition 1 vient toujours des deux constantes ci-dessus.
const EDITION_UN = 'e1';
let EDITION_COURANTE = null;   // l'édition sur laquelle travaille CETTE exécution (chaque appel la choisit au départ)
function editionsLire_() {
  let stock = [];
  try { stock = JSON.parse(PropertiesService.getScriptProperties().getProperty('editions') || '[]'); } catch (err) { stock = []; }
  const un = Object.assign({ id: EDITION_UN, nom: String(FESTIVAL), statut: 'ouverte', creee: '' }, stock.filter(function (x) { return x.id === EDITION_UN; })[0] || {}, { id: EDITION_UN, sheetId: SHEET_ID, folderId: ROOT_FOLDER_ID });
  return [un].concat(stock.filter(function (x) { return x.id !== EDITION_UN; }));
}
function editionsEcrire_(liste) {
  const texte = JSON.stringify(liste);
  if (texte.length > 8500) throw new Error('Trop d’éditions dans la liste : archive ou supprime les plus anciennes.');
  PropertiesService.getScriptProperties().setProperty('editions', texte);
}
function editionParDefaut_() {
  const ouvertes = editionsLire_().filter(function (x) { return x.statut === 'ouverte'; });
  return ouvertes.length === 1 ? ouvertes[0] : editionsLire_()[0];
}
function edition_() { return EDITION_COURANTE || editionsLire_()[0]; }
// Choisit l'édition de cet appel. Un identifiant vide : la valeur par défaut qu'on donne (l'édition 1 pour les anciens liens).
function choisirEdition_(id, parDefaut) {
  const liste = editionsLire_();
  let choisie = null;
  if (String(id || '').trim()) {
    choisie = liste.filter(function (x) { return x.id === String(id).trim(); })[0];
    if (!choisie) throw new Error('Édition inconnue. Demande un lien à jour.');
  } else choisie = parDefaut === 'ouverte' ? editionParDefaut_() : liste[0];
  if (!EDITION_COURANTE || EDITION_COURANTE.id !== choisie.id) { EDITION_COURANTE = choisie; memoVider_(); }
  return choisie;
}
// ---- Options premium : un interrupteur par fonction, au niveau du CLIENT. Elles sont gardées dans les propriétés du script, pas dans un onglet du Sheet :
// le client ne peut pas les modifier lui-même, et le serveur les vérifie (cacher un bouton ne suffirait pas).
const OPTIONS_PREMIUM = [
  { cle: 'bilingue', nom: 'Formulaires bilingues FR / EN', construit: true },
  { cle: 'connexion_pole', nom: 'Connexion par pôle pour les référentes', construit: true },
  { cle: 'recap', nom: 'Récap quotidien aux référentes', construit: true },
  { cle: 'personnalisation', nom: 'Personnalisation visuelle (logo et grande image)', construit: true },
  { cle: 'exports_filtres', nom: 'Exports filtrés (CSV de la liste filtrée)', construit: true },
  { cle: 'inviter', nom: 'Inviter à nouveau', construit: true },
  // m2.6 : les modules du Portail, chacun avec son interrupteur (un module coupé disparaît du formulaire, du Portail et des emails)
  { cle: 'programme', nom: 'Module Programme et lieux (planning des artistes)', construit: true },
  { cle: 'planning_benevoles', nom: 'Module Planning des bénévoles (créneaux, emails, agenda)', construit: true },
  { cle: 'chantier', nom: 'Module Journées chantier (avant le festival)', construit: true },
  { cle: 'invites', nom: 'Module Invités (au dossier final)', construit: true },
  { cle: 'medias', nom: 'Module Médias (photos et fiche média pour la communication)', construit: true },
  { cle: 'stats', nom: 'Tableau de statistiques', construit: false },
  { cle: 'rappels_documents', nom: 'Rappels automatiques des documents manquants', construit: false },
  { cle: 'support', nom: 'Support prioritaire (pour mémoire)', construit: false }
];
function optionsLire_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('options') || '{}'); } catch (err) { return {}; } }
// Une option jamais réglée est ACTIVE : le Portail déjà en service ne perd rien. Chez un nouveau client, on coupe ce qui n'est pas vendu.
function optionActive_(cle) { if (typeof demoPubliqueActive_ === 'function' && demoPubliqueActive_()) return true;   /* m2.77 : la démo publique a tous les modules (le serveur aussi, pas seulement le menu) */
  const o = optionsLire_(); return o[cle] === undefined ? true : !!o[cle]; }
function optionsEtat_() { return OPTIONS_PREMIUM.map(function (x) { return { cle: x.cle, nom: x.nom, construit: x.construit, actif: optionActive_(x.cle) }; }); }
function optionsActives_() { const sortie = {}; OPTIONS_PREMIUM.forEach(function (x) { sortie[x.cle] = optionActive_(x.cle); }); return sortie; }
// ---- Licence : date de fin par client, rappel dans l'administration, et une mise en pause (à la main) si c'est impayé.
function licenceLire_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('licence') || '{}'); } catch (err) { return {}; } }
function licenceEtat_() {
  const l = licenceLire_(), pause = l.pause === true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(l.fin || ''))) return { definie: false, client: String(l.client || ''), pause: pause };
  const fin = new Date(l.fin + 'T23:59:59'), jours = Math.ceil((fin.getTime() - Date.now()) / 86400000);
  return { definie: true, client: String(l.client || ''), fin: l.fin, jours: jours, expiree: jours < 0, bientot: jours >= 0 && jours <= 30, pause: pause };
}
function portailEnPause_() { return licenceLire_().pause === true; }
function racineEdition_() { return DriveApp.getFolderById(edition_().folderId); }
function paramEdition_() { return edition_().id === EDITION_UN ? '' : 'e=' + edition_().id; }
// Une clé de propriété ou de cache qui appartient à UNE édition : l'édition 1 garde ses clés d'avant (rien ne bouge pour un Portail déjà en service).
function cleProp_(k) { return edition_().id === EDITION_UN ? k : k + '__' + edition_().id; }
function clesDeEdition_(props, prefixes) {
  const fin = edition_().id === EDITION_UN ? null : '__' + edition_().id;
  return props.getKeys().filter(function (k) {
    if (fin) return k.slice(-fin.length) === fin && prefixes.test(k);
    return k.indexOf('__') < 0 && prefixes.test(k);
  });
}

const VERSION = 'm2.80';

const CATEGORIES = ['Artiste', 'Atelier', 'Bien-être', 'Artisan', "Services", 'Restauration', 'Autre'];
const FT_POLES = ['Artiste'];   // m2.22 : pôles dont la fiche technique est un PDF (le sien, ou créé dans le formulaire)

const TABS = {

  'Artiste': 'Artistes', 'Atelier': 'Ateliers', 'Bien-être': 'Bien-être',

  'Artisan': 'Artisanat', "Services": 'Services',

  'Restauration': 'Restauration', 'Autre': 'Autres', 'Bénévole': 'Bénévoles'

};

// =====================================================================

// 02. COLONNES : ordre, libellés et largeur

// Les clés sont utilisées par le code. Les libellés s’affichent dans Sheets.

// =====================================================================

const COLUMNS = [

  { key: "category", label: "Catégorie", group: "contact", width: 160 },

  { key: "name", label: "Artiste / groupe / stand", group: "contact", width: 240 },

  { key: "phone", label: "Téléphone", group: "contact", width: 160 },

  { key: "email", label: "Email", group: "contact", width: 250 },

  { key: "first_name", label: "Prénom du contact", group: "contact", width: 160 },

  { key: "last_name", label: "Nom du contact", group: "contact", width: 170 },

  { key: "post_title", label: "Titre de la page", group: "presentation", width: 240 },

  { key: "title_pro", label: "Activité / titre professionnel", group: "presentation", width: 220 },

  { key: "artist_type", label: "Type d’artiste", group: "presentation", width: 190 },

  { key: "subtitle", label: "Sous-titre", group: "presentation", width: 260 },

  { key: "post_content", label: "Présentation", group: "presentation", width: 360 },

  { key: "bio", label: "Bio du groupe / de la personne", group: "presentation", width: 340 },

  { key: "member_1_name", label: "Membre 1 · Nom", group: "members", width: 200 },

  { key: "member_1_bio", label: "Membre 1 · Bio", group: "members", width: 340 },

  { key: "member_1_portrait", label: "Membre 1 · Portrait", group: "members", width: 220 },

  { key: "member_2_name", label: "Membre 2 · Nom", group: "members", width: 200 },

  { key: "member_2_bio", label: "Membre 2 · Bio", group: "members", width: 340 },

  { key: "member_2_portrait", label: "Membre 2 · Portrait", group: "members", width: 220 },

  { key: "member_3_name", label: "Membre 3 · Nom", group: "members", width: 200 },

  { key: "member_3_bio", label: "Membre 3 · Bio", group: "members", width: 340 },

  { key: "member_3_portrait", label: "Membre 3 · Portrait", group: "members", width: 220 },

  { key: "member_4_name", label: "Membre 4 · Nom", group: "members", width: 200 },

  { key: "member_4_bio", label: "Membre 4 · Bio", group: "members", width: 340 },

  { key: "member_4_portrait", label: "Membre 4 · Portrait", group: "members", width: 220 },

  { key: "member_5_name", label: "Membre 5 · Nom", group: "members", width: 200 },

  { key: "member_5_bio", label: "Membre 5 · Bio", group: "members", width: 340 },

  { key: "member_5_portrait", label: "Membre 5 · Portrait", group: "members", width: 220 },

  { key: "member_6_name", label: "Membre 6 · Nom", group: "members", width: 200 },

  { key: "member_6_bio", label: "Membre 6 · Bio", group: "members", width: 340 },

  { key: "member_6_portrait", label: "Membre 6 · Portrait", group: "members", width: 220 },

  { key: "member_7_name", label: "Membre 7 · Nom", group: "members", width: 200 },

  { key: "member_7_bio", label: "Membre 7 · Bio", group: "members", width: 340 },

  { key: "member_7_portrait", label: "Membre 7 · Portrait", group: "members", width: 220 },

  { key: "member_8_name", label: "Membre 8 · Nom", group: "members", width: 200 },

  { key: "member_8_bio", label: "Membre 8 · Bio", group: "members", width: 340 },

  { key: "member_8_portrait", label: "Membre 8 · Portrait", group: "members", width: 220 },

  { key: "featured_image", label: "Photo principale", group: "photos", width: 220 },

  { key: "gallery_folder", label: "Dossier galerie", group: "photos", width: 220 },

  { key: "gallery_formats", label: "Formats de la galerie", group: "photos", width: 220 },

  { key: "first_name_2", label: "Prénom de la deuxième personne", group: "second", width: 200 },

  { key: "last_name_2", label: "Nom de la deuxième personne", group: "second", width: 200 },

  { key: "instagram", label: "Instagram", group: "links", width: 220 },

  { key: "facebook", label: "Facebook", group: "links", width: 220 },

  { key: "website", label: "Site web", group: "links", width: 220 },

  { key: "other_link", label: "Autre lien", group: "links", width: 220 },

  { key: "video_url", label: "Vidéo", group: "links", width: 220 },
  { key: "photo_credit", label: "Crédit photo", group: "links", width: 200 },   // m2.17 : facultatif, dossier final

  { key: "duration", label: "Durée de la prestation", group: "artisttech", width: 170 },

  { key: "people_on_stage", label: "Personnes sur scène", group: "artisttech", width: 160 },

  { key: "sound_connections", label: "Instruments / micros / appareils", group: "artisttech", width: 320 },

  { key: "technical_sheet", label: "Fiche technique PDF", group: "artisttech", width: 220 },
  { key: "musiciens_volants", label: "Musiciens volants", group: "artisttech", width: 260 },   // m2.15 : réponse du dossier final des artistes
  { key: "atelier_type", label: "Type d'atelier", group: "workshoptech", width: 160 },   // m2.22 : 2e type d'atelier (ex. Immersion)
  { key: "atelier_type_reponses", label: "Réponses du type d'atelier", group: "workshoptech", width: 320 },
  { key: "hebergement_artiste", label: "Hébergement", group: "lodging", width: 240 },   // m2.16 : réponse facultative du dossier final des artistes ; m2.18 : sa propre rubrique (pas un besoin technique), même place dans le Sheet

  { key: "workshop_duration", label: "Durée de l’atelier", group: "workshoptech", width: 160 },

  { key: "workshop_capacity", label: "Participants maximum", group: "workshoptech", width: 170 },

  { key: "workshop_audio", label: "Micro / enceinte du festival", group: "workshoptech", width: 230 },

  { key: "workshop_electricity", label: "Électricité : appareils", group: "workshoptech", width: 280 },
  { key: "workshop_kw", label: "Électricité : puissance totale (kW)", group: "workshoptech", width: 200 },

  { key: "stand_width_m", label: "Largeur avec tente (m)", group: "standtech", width: 170 },

  { key: "stand_depth_m", label: "Profondeur avec tente (m)", group: "standtech", width: 180 },

  { key: "stand_electricity", label: "Électricité : appareils du stand", group: "standtech", width: 280 },
  { key: "stand_kw", label: "Électricité du stand : puissance totale (kW)", group: "standtech", width: 200 },

  { key: "other_needs", label: "Autres besoins / contraintes", group: "technical", width: 320 },

  { key: "volunteer_team_1", label: "Pôle bénévole 1", group: "volunteer", width: 300 },

  { key: "volunteer_team_2", label: "Pôle bénévole 2", group: "volunteer", width: 300 },

  { key: "volunteer_fallback", label: "Si pôles complets : autre équipe ?", group: "volunteer", width: 260 },
  { key: "volunteer_gender", label: "Genre", group: "volunteer", width: 150 },
  { key: "volunteer_languages", label: "Langues", group: "volunteer", width: 220 },
  { key: "volunteer_english_level", label: "Niveau d’anglais à l’oral", group: "volunteer", width: 200 },   // m2.24
  { key: "volunteer_translation", label: "Traduction des ateliers (FR ↔ EN)", group: "volunteer", width: 220 },
  { key: "volunteer_first_aid", label: "Premiers secours", group: "volunteer", width: 260 },
  { key: "volunteer_deja_venu", label: "A déjà participé au festival", group: "volunteer", width: 260 },
  { key: "volunteer_deja_venu_detail", label: "Éditions et pôles déjà faits", group: "volunteer", width: 300 },
  { key: "volunteer_other_festivals", label: "Bénévole dans d’autres festivals", group: "volunteer", width: 360 },
  { key: "volunteer_dates", label: "Dates de disponibilité", group: "volunteer", width: 300 },
  { key: "volunteer_lodging", label: "Hébergement", group: "volunteer", width: 200 },
  { key: "volunteer_license", label: "Permis B (postes de conduite)", group: "volunteer", width: 220 },
  { key: "volunteer_vehicle", label: "Véhicule personnel (postes de conduite)", group: "volunteer", width: 220 },
  { key: "volunteer_final_team", label: "Pôle définitif", group: "volunteer", width: 260 },
  { key: "birth_date", label: "Date de naissance", group: "volunteer", width: 120 },
  { key: "conditions_acceptees", label: "Conditions acceptées", group: "volunteer", width: 360 },
  { key: "volunteer_motivation", label: "Motivation et compétences", group: "volunteer", width: 360 },

  { key: "seo_title", label: "Titre SEO", group: "seo", width: 260 },

  { key: "post_excerpt", label: "Description courte", group: "seo", width: 340 },

  { key: "slug", label: "Slug", group: "seo", width: 220 },

  { key: "alt_text", label: "Texte alternatif · photo principale", group: "seo", width: 280 },

  { key: "alt_gallery", label: "Textes alternatifs · galerie", group: "seo", width: 300 },

  { key: "consent", label: "Accord de publication", group: "admin", width: 170 },

  { key: "contract_file", label: "Contrat signé", group: "admin", width: 220 },
  { key: "payment_proof", label: "Preuve de paiement", group: "admin", width: 220 },
  { key: "hygiene_file", label: "Justificatif d’hygiène alimentaire", group: "admin", width: 220 },
  { key: "hygiene_note", label: "Hygiène : dispense (explication)", group: "admin", width: 260 },
  { key: "insurance_note", label: "Assurance : explication", group: "admin", width: 260 },
  { key: "accueil", label: "Accueil et invité", group: "admin", width: 360 },
  { key: "accueil_data", label: "Accueil (données du formulaire)", group: "admin", width: 120 },
  { key: "insurance_file", label: "Assurance responsabilité civile", group: "admin", width: 220 },
  { key: "timestamp", label: "Date d’inscription", group: "admin", width: 180 },

  { key: "drive_folder", label: "Dossier Drive", group: "links", width: 260 },
  { key: "media_folder", label: "Dossier Médias", group: "links", width: 260 },

  { key: "submission_id", label: "Référence d’inscription", group: "admin", width: 280 },

  { key: "volunteer_portrait", label: "Portrait bénévole", group: "volunteer", width: 230 },

  { key: "document_url", label: "Fiche de présentation", group: "links", width: 260 },

];

const HEADERS = COLUMNS.map(column => column.key);



// Dernière erreur de création de fiche (renvoyée au formulaire pour le diagnostic)

let LAST_DOC_ERROR = '';

function docErrorMessage_(label) {

  return label + ' non créée' + (LAST_DOC_ERROR ? ' : ' + LAST_DOC_ERROR : '') + '. Réessaie cet envoi.';

}



// =====================================================================

// 03. CONTRÔLE DU DÉPLOIEMENT

// =====================================================================

// m2.17 : installation automatique. À la première page ouverte après une nouvelle version, le script fait lui-même
// ce que fait installerPortail (colonnes, réglages manquants, déclencheurs), une seule fois par version et par édition.
// Seulement pour un Portail déjà installé une fois (onglet Réglages présent) : la toute première installation reste manuelle
// (Google demande alors les autorisations). Une erreur ne bloque jamais la page : on réessaiera à la prochaine ouverture.
function installationAutomatique_() {
  try {
    const props = PropertiesService.getScriptProperties(), cle = cleProp_('version_installee');
    if (props.getProperty(cle) === VERSION) return;
    if (!classeur_().getSheetByName(P_TABS.REGLAGES)) return;
    const verrou = LockService.getScriptLock();
    if (!verrou.tryLock(100)) return;   // une autre page s'en occupe déjà
    try {
      if (props.getProperty(cle) === VERSION) return;
      installerPortail();
      props.setProperty(cle, VERSION);
    } finally { verrou.releaseLock(); }
  } catch (err) { try { console.log('Installation automatique : ' + (err && err.message || err)); } catch (e2) { /* rien */ } }
  finally { try { memoVider_(); reinitialiserMemosExecution_(); } catch (e3) { /* rien */ } }
}
function doGet(e) {
  EDITION_COURANTE = null; memoVider_();
  try { choisirEdition_((e && e.parameter && e.parameter.e) || '', 'ouverte'); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  installationAutomatique_();   // m2.17 : après une mise à jour, fait une fois ce que fait installerPortail (plus besoin de cliquer sur Exécuter)
  if (e && e.parameter && e.parameter.action === 'programme') {
    if (portailEnPause_()) return json_({ ok: false, error: 'Ce Portail est en pause. Contacte l’organisation du festival.' });
    if (edition_().statut === 'brouillon') return json_({ ok: false, error: 'Cette édition n’est pas encore ouverte.' });
    return json_(programmePublic_());
  }
  if (e && e.parameter && (e.parameter.action === 'config' || e.parameter.action === 'conditions_pdf') && portailEnPause_()) return json_({ ok: false, error: 'Ce Portail est en pause. Contacte l’organisation du festival.' });
  if (e && e.parameter && (e.parameter.action === 'config' || e.parameter.action === 'conditions_pdf') && (edition_().statut === 'archivee' || edition_().statut === 'brouillon')) return json_({ ok: false, error: edition_().statut === 'archivee' ? 'Cette édition est terminée.' : 'Cette édition n’est pas encore ouverte.' });
  if (e && e.parameter && e.parameter.action === 'config') return json_(configPublique_());
  // m2.28 : le logo du festival en image (data:) pour fabriquer l'icône de l'application installée (téléphone et ordinateur).
  // Le logo est déjà public (il s'affiche sur la page de connexion). Gardé 6 h en cache.
  if (e && e.parameter && e.parameter.action === 'icone_app') return json_(iconeApp_());
  if (e && e.parameter && e.parameter.action === 'conditions_pdf') {
    try { return json_(pdfConditions_(e.parameter.pole)); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  }

  return json_({

    ok: true,

    version: VERSION,

    festival: FESTIVAL,

    sheet_bind: classeur_() ? 'ok' : 'AUCUN SHEET LIÉ',
    ouvert: etatOuverture_()

  });

}



// =====================================================================

// 04. RÉCEPTION DES INSCRIPTIONS

// =====================================================================

// =====================================================================
// RÈGLES : âge minimum des bénévoles et limites contre les envois en rafale
// =====================================================================
// Premier jour du festival (réglage « premier_jour ») : l'âge minimum des bénévoles se compte à cette date. Sans date réglée : aujourd'hui.
function festivalDebut_() { let v = ''; try { v = String(lireReglages_().premier_jour || '').trim(); } catch (err) { v = ''; } if (v instanceof Date) v = Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd'); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
const AGE_MINIMUM_BENEVOLE = 18;
let LIMITE_DEMANDES_HEURE = 400, LIMITE_DEMANDES_EMAIL = 6;   // par heure pour tout le monde, et par adresse email sur 6 heures

function verifierNaissance_(iso) {
  const s = String(iso || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return 'La date de naissance est obligatoire.';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return "La date de naissance n'est pas valide.";
  if (s < '1900-01-01' || s > Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd')) return "La date de naissance n'est pas valide.";
  const debut = festivalDebut_();
  const limite = (Number(debut.slice(0, 4)) - AGE_MINIMUM_BENEVOLE) + debut.slice(4);
  if (s > limite) return 'Les bénévoles doivent avoir ' + AGE_MINIMUM_BENEVOLE + ' ans révolus au premier jour du festival.';
  return '';
}
// Un envoi en rafale (robot) remplit le Sheet, le Drive et la limite d'emails du jour. Un renvoi après une coupure (même identifiant) ne compte pas.
function limiterDemandes_(kind, data) {
  const cache = CacheService.getScriptCache();
  const email = clean_(data.email).toLowerCase();
  const vu = 'rate_vu_' + String(data.submission_id || '');
  if (data.submission_id && cache.get(vu)) return;
  const heure = Math.floor(Date.now() / 3600000);
  const cleH = 'rate_' + kind + '_h' + heure;
  const nbH = Number(cache.get(cleH) || 0) + 1;
  if (nbH > LIMITE_DEMANDES_HEURE) throw new Error('Beaucoup de demandes en ce moment. Réessaie dans une heure.');
  let cleE = '', nbE = 0;
  if (email && !emailsLibres_()[email]) {
    cleE = 'rate_' + kind + '_e_' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email)).slice(0, 20);
    nbE = Number(cache.get(cleE) || 0) + 1;
    if (nbE > LIMITE_DEMANDES_EMAIL) throw new Error('Trop de demandes avec cette adresse email. Réessaie dans quelques heures.');
  }
  cache.put(cleH, String(nbH), 3600);
  if (cleE) cache.put(cleE, String(nbE), 21600);
  if (data.submission_id) cache.put(vu, '1', 21600);
}

// Une seule ouverture du classeur et une seule lecture de chaque onglet de réglages par requête (chaque requête est une exécution neuve :
// la mémoire est vidée à chaque écriture de réglages et au début de chaque requête).
let MEMO = {};
function memoVider_() { MEMO = {}; }
function invaliderConfig_() { memoVider_(); CacheService.getScriptCache().remove(cleProp_('cfg_public')); cacheInvalider_(); }
// m2.32 : petit cache partagé (CacheService) pour aller plus vite. Réglages et textes : 5 min ; listes : 30 s.
// Tout changement le vide : chaque écriture du Portail (eqVerrouille_), chaque formulaire reçu, chaque modification faite à la main dans le Sheet (surSuiviModifie).
function cacheGeneration_() { try { return CacheService.getScriptCache().get(cleProp_('cache_gen')) || '0'; } catch (err) { return 'x'; } }
function cacheInvalider_() { try { CacheService.getScriptCache().put(cleProp_('cache_gen'), String(Date.now()) + Math.random().toString(36).slice(2, 6), 21600); } catch (err) { /* sans cache : tout est relu */ } }
function cacheLire_(cle, secondes, lire) {
  let c = null, k = '';
  try { c = CacheService.getScriptCache(); k = cleProp_('c_' + cle + '_' + cacheGeneration_()); const v = c.get(k); if (v) return JSON.parse(v); } catch (err) { c = null; }
  const r = lire();
  try { if (c) { const j = JSON.stringify(r); if (j.length < 95000) c.put(k, j, secondes); } } catch (err) { /* trop gros : pas gardé */ }
  return r;
}
function classeur_() { return MEMO.classeur || (MEMO.classeur = SpreadsheetApp.openById(edition_().sheetId)); }
// Copie profonde : celui qui reçoit le résultat peut le modifier sans abîmer la mémoire.
function memoLire_(cle, lire) { if (MEMO[cle] === undefined) MEMO[cle] = JSON.stringify(lire()); return JSON.parse(MEMO[cle]); }

function doPost(e) {
  EDITION_COURANTE = null;
  memoVider_();

  let stage = 'parse';

  reinitialiserMemosExecution_();   // chaque appel est une exécution neuve : on ne garde rien d'un appel précédent
  const lock = LockService.getScriptLock();

  try {

    const data = JSON.parse(e.postData.contents);

    stage = 'security';

    if (data.honeypot) throw new Error('Requête rejetée.');
    // L'édition de cet appel : le lien porte « e » ; sans lui, un ancien lien (jeton) va à l'édition 1, un formulaire public à l'édition ouverte.
    choisirEdition_(data.e, (data.kind === 'team' || data.dossier_token || data.token) ? '' : 'ouverte');
    if (data.kind !== 'team') cacheInvalider_();   // m2.32 : un formulaire reçu change les listes
    // Une édition en brouillon n'est pas encore ouverte au public, une édition archivée est terminée : seule l'équipe peut les consulter.
    if (data.kind !== 'team' && portailEnPause_()) throw new Error('Ce Portail est en pause. Contacte l’organisation du festival.');
    if (data.kind !== 'team' && edition_().statut === 'archivee') throw new Error('Cette édition est terminée.');
    if (data.kind !== 'team' && edition_().statut === 'brouillon') throw new Error('Cette édition n’est pas encore ouverte.');
    if (!data.kind && (clean_(data.dossier_token) || data.category)) data.kind = 'participant';   // anciennes pages gardées en mémoire : le dossier final n'envoyait pas son type
    if (data.kind === 'application') { stage = 'application'; limiterDemandes_('application', data); const rc = recevoirCandidature_(data); if (rc && rc.ok !== false) langueRetenir_(clean_(data.submission_id), clean_(data.langue)); return json_(rc); }   // m2.54 : langue gardée pour les emails
    if (data.kind === 'team') { stage = 'team'; return json_(equipe_(data)); }
    if (data.kind === 'invitation_lookup') { stage = 'invitation'; return json_(invitationLookup_(data)); }
    if (data.kind === 'verifier_code') {   // v3.77 : le code partagé n'est plus dans la page publique, il est vérifié ici (avec une limite d'essais)
      const cache = CacheService.getScriptCache(), essais = Number(cache.get('essais_code') || 0);
      if (essais >= 60) return json_({ ok: false, error: 'Trop d\'essais. Réessaie dans quelques minutes ou utilise ton lien personnel.' });
      cache.put('essais_code', String(essais + 1), 600);
      if (!codePartageActif_()) return json_({ ok: false, error: "Le code partagé n'est plus accepté. Utilise le lien personnel reçu par email." });
      return clean_(data.access_code).toUpperCase() === ACCESS_CODE ? json_({ ok: true }) : json_({ ok: false, error: 'Ce code ne correspond pas. Vérifie le message que tu as reçu.' });
    }
    if (data.kind === 'dossier_lookup') { stage = 'lookup'; return json_(rechercherDossier_(data)); }
    if (data.kind === 'planning_benevole') { stage = 'planning_benevole'; return json_(planningBenevolePublic_(data.token)); }   // m2.6 : page personnelle du bénévole
    if (data.kind === 'contrat_benevole') { stage = 'contrat_benevole'; return json_(contratBenevoleDeposer_(data)); }
    if (/^entraide_/.test(String(data.kind || ''))) {   // m2.53 : page publique Entraide (covoiturage, logement partagé)
      stage = 'entraide';
      if (portailEnPause_()) return json_({ ok: false, error: 'Ce Portail est en pause.' });
      if (data.kind === 'entraide_liste') return json_(entraideListe_());
      if (data.kind === 'entraide_publier') return json_(entraidePublier_(data));
      if (data.kind === 'entraide_contact') return json_(entraideContact_(data));
      if (data.kind === 'entraide_mienne') return json_(entraideLireMienne_(data));
      if (data.kind === 'entraide_modifier') return json_(entraideModifier_(data));
      return json_({ ok: false, error: 'Demande inconnue.' });
    }
    if (data.kind === 'dossier_passerelle') { stage = 'passerelle'; return json_(dossierPasserelle_(data)); }   // m2.46
    if (data.kind === 'dossier_brouillon') { stage = 'brouillon'; return json_(brouillonDossier_(data)); }
    if (data.kind === 'dossier_modifier_accueil') { stage = 'modif-accueil'; return json_(modifierAccueilDossier_(data)); }
    if (data.kind === 'dossier_modifier_contenu') { stage = 'modif-contenu'; return json_(modifierContenuDossier_(data)); }   // m2.34 : textes et photos
    if (data.kind === 'dossier_fichier') { stage = 'envoi-temporaire'; return json_(envoiTemporaireEcrire_(data)); }
    if (data.kind === 'dossier_fichier_retirer') { stage = 'envoi-temporaire'; return json_(envoiTemporaireRetirer_(data)); }

    // Dossier final : le lien personnel suffit (et fixe la candidature et le pôle). Sans lien, le code partagé, tant qu'il est accepté.
    let dossierLie = null, parInvitation = false;
    if (data.kind === 'participant' && clean_(data.invitation)) {
      // m2.14 : lien d'invitation (un seul pour tous les pôles) : la personne est déjà acceptée, elle remplit directement son dossier final.
      // Marche même quand les candidatures et le dossier final sont fermés. « Nouveau lien » dans le Portail rend l'ancien inutilisable.
      if (!invitationLienValide_(clean_(data.invitation))) throw new Error("Ce lien n'est plus valable. Demande le nouveau lien au festival.");
      parInvitation = true;
      const deja = suiviParEmailPole_(clean_(data.email), clean_(data.category));   // même email dans le même pôle = la même personne
      if (deja) {
        if (String(deja['Dossier final'] || '') === 'Reçu') throw new Error('Ton dossier est déjà reçu. Pour le changer, utilise le lien reçu par email, ou écris au festival.');
        data.submission_id = String(deja.id);
      }
    } else if (data.kind === 'participant' && clean_(data.dossier_token)) {
      dossierLie = dossierPourJeton_(clean_(data.dossier_token));
      if (!dossierLie) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
      data.submission_id = dossierLie.id;
      data.category = dossierLie.pole;
      langueRetenir_(dossierLie.id, clean_(data.langue));   // m2.54
    } else {
      if (data.kind === 'participant' && !codePartageActif_()) throw new Error("Le code partagé n'est plus accepté. Utilise le lien personnel reçu par email.");
      if (data.kind !== 'volunteer' && clean_(data.access_code).toUpperCase() !== ACCESS_CODE) throw new Error("Code d'accès incorrect.");   // v3.77 : la candidature bénévole est publique (limitée par limiterDemandes_), sans code
    }

    if (data.kind === 'volunteer' || (data.kind === 'participant' && !dossierLie)) limiterDemandes_(data.kind, data);
    if (!parInvitation && !(dossierLie && data.par && remplirTicketLire_(clean_(data.par), dossierLie.id))) verifierOuverture_(data.kind);   // m2.7 : l'équipe qui remplit à sa place passe même si le formulaire est fermé

    if (!lock.tryLock(120000)) throw new Error('Un autre envoi est en cours. Réessaie dans un instant.');

    if (dossierLie) resoudreEnvoisDonnees_(data, dossierLie.id);   // v3.67 : les fichiers déjà envoyés (« staged:... ») sont repris tels quels

    const sheet = classeur_();

    if (!sheet) throw new Error('Ouvrir Apps Script depuis la feuille 2027 : Extensions > Apps Script.');

    const root = racineEdition_();

    if (!/^[a-zA-Z0-9-]{8,100}$/.test(data.submission_id || '')) throw new Error('Identifiant de soumission manquant.');

    const existing = existingRow_(sheet, data.kind === 'volunteer' ? 'Bénévoles' : TABS[data.category], data.submission_id);

    if (existing) {

      const volunteerFolder = data.kind === 'volunteer' && existing.drive_folder ? folderFromUrl_(existing.drive_folder) : null;

      if (data.kind === 'volunteer' && (!volunteerFolder || (data.portrait && !findVolunteerPortraitId_(volunteerFolder)))) {

        stage = 'volunteer-repair';

        return json_(saveVolunteer_(data, sheet, root, true, existing.drive_folder));

      }

      if (data.kind === 'volunteer' && !existing.document_url) {

        stage = 'volunteer-document';

        const folder = volunteerFolder;

        const documentUrl = createVolunteerSummary_(folder, existing, findVolunteerPortraitId_(folder));

        if (documentUrl) {

          updateExisting_(sheet, 'Bénévoles', { submission_id: data.submission_id, document_url: documentUrl });

          updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: data.submission_id, document_url: documentUrl });

        }

        return json_({ ok: !!documentUrl, name: existing.name, version: VERSION, folder_url: existing.drive_folder, document_url: documentUrl,

          error: documentUrl ? undefined : docErrorMessage_('Fiche') });

      }

      if (data.kind !== 'volunteer' && !existing.document_url) {

        stage = 'participant-document';

        const folder = folderFromUrl_(existing.drive_folder);

        const documentUrl = createSummary_(folder, existing, findPhotos_(folder), sheet, TABS[data.category]);

        if (documentUrl) {

          updateExisting_(sheet, TABS[data.category], { submission_id: data.submission_id, document_url: documentUrl });

          updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: data.submission_id, document_url: documentUrl });

        }

        return json_({ ok: !!documentUrl, name: existing.name, version: VERSION, folder_url: existing.drive_folder, document_url: documentUrl,

          error: documentUrl ? undefined : docErrorMessage_('Fiche') });

      }

      append_(sheet, 'Toutes les inscriptions', existing);

      return json_({ ok: true, name: existing.name, version: VERSION, folder_url: existing.drive_folder, document_url: existing.document_url });

    }

    if (data.kind === 'volunteer') {

      stage = 'volunteer';

      return json_(saveVolunteer_(data, sheet, root));

    }

    stage = 'validate';

    const category = clean_(data.category);

    const name = clean_(data.name);

    if (CATEGORIES.indexOf(category) < 0) throw new Error('Catégorie inconnue.');

    if (!name || !clean_(data.email) || !clean_(data.phone)) throw new Error('Nom, email et téléphone requis.');
    const minPresentation = PRESENTATION_MIN[category] || 0;
    if (minPresentation && clean_(data.presentation).length < minPresentation) throw new Error('La présentation doit faire au moins ' + minPresentation + ' caractères (elle en fait ' + clean_(data.presentation).length + ').');

    if (!data.featured_image || !data.consent) throw new Error('Photo principale et accord de publication requis.');

    // Pôle payant : la preuve de paiement est obligatoire (vérifiée ici avant de créer le moindre dossier Drive).
    if (String(lirePole_(category).payant || '').trim().toUpperCase() === 'OUI' && !data.payment_proof) throw new Error('La preuve de paiement est obligatoire pour ce pôle.');

    // Le contrat signé est demandé à tout le monde (réglage contrat_obligatoire = NON pour le rendre facultatif).
    if ((String(lireReglages_().contrat_obligatoire || 'OUI').trim().toUpperCase() !== 'NON' || category === 'Atelier') && !data.contract) throw new Error('Le contrat signé est obligatoire.');   // pour les Workshops, il l'est toujours

    // L'attestation d'assurance responsabilité civile est demandée à tous les pôles sauf Artiste.
    if (category !== 'Artiste' && !data.insurance && clean_(data.insurance_note).length < 10) throw new Error("L'attestation d'assurance est obligatoire pour ce pôle : ajoute-la, ou explique pourquoi tu n'en as pas.");
    // IBAN (artistes et ateliers) : facultatif. Contrôlé et rangé à part avant de créer le moindre dossier Drive. Ignoré pour les autres pôles.
    if (ibanObligatoire_(category) && !clean_(data.iban)) throw new Error("L'IBAN est obligatoire : le versement se fait par virement bancaire.");
    if (clean_(data.iban) && IBAN_POLES.indexOf(category) >= 0) {
      if (!ibanValide_(data.iban)) throw new Error("Cet IBAN ne semble pas valide. Vérifie-le, ou laisse le champ vide et préviens ta référente.");
      enregistrerIban_(data.submission_id, category, clean_(data.name), data.iban);
    }
    // Accueil et invité : artistes et ateliers, au dossier final. Contrôlé comme le formulaire, avant de créer le moindre dossier Drive.
    let accueilTexte = '';
    if (poleAccueil_(category)) {   // m2.5 : artistes, ateliers, et tout pôle qui accepte un invité
      const accueil = verifierAccueil_(category, data.accueil);
      if (accueil.erreur) throw new Error(accueil.erreur);
      accueilTexte = accueil.texte;
    }
    // Food trucks : justificatif d'hygiène alimentaire (HACCP). Un fichier OU une explication si la personne est dispensée.
    if (category === 'Restauration' && !data.hygiene_file && !clean_(data.hygiene_note)) throw new Error("Le justificatif d'hygiène alimentaire est demandé aux food trucks : ajoute-le, ou explique pourquoi tu en es dispensé·e.");

    const gallery = data.gallery || [];

    const members = data.members || [];

    const tech = data.technical || {};

    if (gallery.length > 6 || members.length > 8) throw new Error('Trop de photos ou de membres.');
    // m2.22 : fiche technique des artistes : SOIT leur PDF, SOIT celle créée dans le formulaire (jamais les deux). Vérifié avant de créer le moindre dossier.
    if (category === 'Artiste' && tech.ft_mode === 'pdf' && !tech.sheet) throw new Error('Ajoute ta fiche technique (PDF), ou choisis « Je n’en ai pas : je la crée ici ».');
    if (category === 'Artiste' && tech.ft_mode === 'creer' && !(tech.ft && typeof tech.ft === 'object')) throw new Error('Remplis ta fiche technique.');
    // m2.22 : 2e type d'atelier : ses questions sont obligatoires
    const typeAtelier = (category === 'Atelier' && dossierLie) ? typeAtelierDe_(dossierLie) : null;
    const reponsesType = typeAtelier ? (Array.isArray(tech.type_reponses) ? tech.type_reponses : []) : [];
    if (typeAtelier && typeAtelier.questions.some(function (q, k) { return !clean_((reponsesType[k] || {}).r); })) throw new Error('Réponds aux questions « ' + typeAtelier.nom + ' ».');

    if (!['Artiste', 'Atelier', "Services"].includes(category) && members.length) throw new Error('Cette catégorie ne comporte pas de groupe.');

    if (['Artiste', 'Atelier', "Services"].includes(category) && !members.length) throw new Error('Ajoute les personnes du groupe.');

    members.forEach(member => {

      if (!member.first_name || !member.last_name || !member.bio || !member.photo) {

        throw new Error('Informations de membre incomplètes.');

      }

    });



    stage = 'folders';

    const folder = categoryFolder_(root, category).createFolder(folderName_(category, name));   // Administratif / pôle / personne

    const avecMedias = optionActive_('medias');   // m2.6 : module Médias coupé = les photos restent dans le dossier de la personne
    const mediaFolder = avecMedias ? mediasCategoryFolder_(root, category).createFolder(folderName_(category, name)) : folder;   // Médias / pôle / personne

    if (avecMedias) raccourciMedias_(folder, mediaFolder, name);

    const photos = mediaFolder.createFolder('Photos');

    const originals = mediaFolder.createFolder('Originaux');

    const galleryFolder = photos.createFolder('Galerie');

    const portraitFolder = members.length ? photos.createFolder('Portraits') : null;

    stage = 'featured';

    const photoName = slug_(name).substring(0, 40);

    const featured = saveData_(photos, data.featured_image, photoName + '-principale.jpg', 'image/jpeg');

    if (data.featured_original) saveData_(originals, data.featured_original, photoName + '-originale-1.jpg', 'image/jpeg');

    stage = 'gallery';

    const galleryFiles = gallery.map((img, i) => {

      const saved = saveData_(galleryFolder, img.data, photoName + '-photo-' + (i + 2) + '.jpg', 'image/jpeg');

      if (img.original) saveData_(originals, img.original, photoName + '-originale-' + (i + 2) + '.jpg', 'image/jpeg');

      return {

        link: saved.link,

        id: saved.id,

        format: clean_(img.format) || 'square'

      };

    });

    const portraits = members.map((m, i) => {

      const personName = slug_(m.first_name + ' ' + m.last_name).substring(0, 40);

      const saved = saveData_(portraitFolder, m.photo, personName + '-portrait-' + (i + 1) + '.jpg', 'image/jpeg');

      if (m.original) saveData_(originals, m.original, personName + '-portrait-original-' + (i + 1) + '.jpg', 'image/jpeg');

      return saved;

    });

    stage = 'technical';

    let techFile = '';

    // m2.22 : toujours UN PDF au nom de la personne : « Fiche technique - <projet>.pdf », le sien ou celui fabriqué ici
    const nomFt = nomFicheTechnique_(name);
    if (category === 'Artiste' && tech.ft_mode === 'creer' && tech.ft) {
      techFile = creerFicheTechniquePdf_(folder, nomFt, { projet: name, prenom: clean_(data.first_name), nom: clean_(data.last_name), email: clean_(data.email), telephone: clean_(data.phone), membres: members, volants: clean_(tech.volants), ft: tech.ft });
    } else if ((category === 'Artiste' || category === 'Atelier') && tech.sheet) {

      const file = saveData_(folder, tech.sheet, nomFt, 'application/pdf');

      techFile = file.link;

    }

    const personne = (clean_(data.first_name) + ' ' + clean_(data.last_name)).trim() || name;
    let proofLink = '', contractLink = '', insuranceLink = '', hygieneLink = '';
    if (data.contract) contractLink = saveDocument_(folder, data.contract, personne, 'contrat-signe', 'Le contrat signé', 10);
    if (data.payment_proof) proofLink = saveDocument_(folder, data.payment_proof, personne, 'preuve-de-paiement', 'La preuve de paiement', 5);
    if (data.insurance) insuranceLink = saveDocument_(folder, data.insurance, personne, 'assurance-rc', "L'attestation d'assurance", 5);
    if (data.hygiene_file && category === 'Restauration') hygieneLink = saveDocument_(folder, data.hygiene_file, personne, 'hygiene-haccp', "Le justificatif d'hygiène", 5);
    stage = 'sheet';

    const titlePro = clean_(data.title_pro);

    const artistType = clean_(data.artist_type);

    const postTitle = category === 'Artiste' ? name : (titlePro || name);

    const seoTitle = category === 'Artiste' ? name + (artistType ? ' - ' + artistType : '') : (titlePro ? titlePro + ' - ' : '') + name;

    const role = artistType || titlePro || roleByCategory_(category);

    const row = {

      post_title: postTitle,

      post_content: clean_(data.presentation),

      post_excerpt: clean_(data.snippet),

      featured_image: featured.link,
      contract_file: contractLink,
      payment_proof: proofLink,
      insurance_file: insuranceLink,
      hygiene_file: hygieneLink,
      hygiene_note: category === 'Restauration' ? clean_(data.hygiene_note).slice(0, 500) : '',
      insurance_note: category !== 'Artiste' ? clean_(data.insurance_note).slice(0, 500) : '',
      accueil: accueilTexte,
      accueil_data: poleAccueil_(category) ? JSON.stringify(accueilDonneesPropres_(data.accueil)) : '',

      gallery_folder: galleryFolder.getUrl(),

      gallery_formats: galleryFiles.map(f => f.format).join(' | '),

      alt_text: name + ', ' + role + ' au ' + FESTIVAL,

      alt_gallery: galleryFiles.map((f,i) => name + ', ' + role + ' au ' + FESTIVAL + ' - photo ' + (i+2)).join(' | '),

      category: category,

      name: name,

      submission_id: data.submission_id,

      first_name: clean_(data.first_name),

      last_name: clean_(data.last_name),

      first_name_2: clean_(data.first_name_2),

      last_name_2: clean_(data.last_name_2),

      title_pro: titlePro,

      subtitle: clean_(data.subtitle),

      artist_type: artistType,

      bio: clean_(data.bio),

      email: clean_(data.email),

      phone: clean_(data.phone),

      instagram: clean_(data.instagram),

      facebook: clean_(data.facebook),

      website: clean_(data.website),

      other_link: clean_(data.other_link),

      video_url: clean_(data.video_url),
      photo_credit: clean_(data.photo_credit).slice(0, 150),

      seo_title: seoTitle,

      slug: slug_(seoTitle),

      consent: 'oui',

      timestamp: timestamp_(),

      drive_folder: folder.getUrl(),

      media_folder: avecMedias ? mediaFolder.getUrl() : '',

      duration: clean_(tech.duration),

      people_on_stage: clean_(tech.people),

      sound_connections: clean_(tech.sound),

      technical_sheet: techFile,
      musiciens_volants: clean_(tech.volants),
      hebergement_artiste: clean_(tech.hebergement),
      atelier_type: typeAtelier ? typeAtelier.nom : '',
      atelier_type_reponses: typeAtelier ? typeAtelier.questions.map(function (q, k) { return q + ' :\n' + clean_((reponsesType[k] || {}).r).slice(0, 4000); }).join('\n\n') : '',

      workshop_duration: clean_(tech.workshop_duration),

      workshop_capacity: clean_(tech.workshop_capacity),

      workshop_audio: clean_(tech.workshop_audio),

      workshop_electricity: clean_(tech.workshop_electricity),

      workshop_kw: clean_(tech.workshop_kw),

      stand_width_m: clean_(tech.stand_width),

      stand_depth_m: clean_(tech.stand_depth),

      stand_electricity: clean_(tech.stand_electricity),

      stand_kw: clean_(tech.stand_kw),

      other_needs: clean_(tech.other_needs)

    };

    members.forEach((member, index) => {

      const prefix = 'member_' + (index + 1);

      row[prefix + '_name'] = clean_(member.first_name) + ' ' + clean_(member.last_name);

      row[prefix + '_bio'] = clean_(member.bio);

      row[prefix + '_portrait'] = portraits[index].link;

    });



    append_(sheet, TABS[category], row);

    append_(sheet, 'Toutes les inscriptions', row);

    stage = 'document';

    const documentUrl = createSummary_(folder, row, {

      featured: featured.id, gallery: galleryFiles.map(file => file.id), portraits: portraits.map(file => file.id)

    }, sheet, TABS[category]);

    if (documentUrl) {

      updateExisting_(sheet, TABS[category], { submission_id: row.submission_id, document_url: documentUrl });

      updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: row.submission_id, document_url: documentUrl });

    }

    stage = 'fiche_media';
    if (avecMedias) createFicheMedia_(mediaFolder, row, { featured: featured.id, gallery: galleryFiles.map(file => file.id), portraits: portraits.map(file => file.id) });

    stage = 'suivi';
    try { ajouterSuiviParticipant_({ id: data.submission_id, categorie: data.category, projet: name, prenom: data.first_name, nom: data.last_name, email: data.email, dossier: folder.getUrl(), lie: !!dossierLie || (parInvitation && !!trouverSuivi_(data.submission_id)), invitation: parInvitation }, true);
      if (parInvitation) { try { prevenirDossierInvite_(category, name, clean_(data.email), documentUrl || folder.getUrl()); } catch (errPrev) { Logger.log('Prévenir la référente : ' + errPrev.message); } } } catch (errSuivi) { Logger.log('Suivi du dossier final : ' + errSuivi.message); }
    if (dossierLie && data.par) { const tk = remplirTicketLire_(clean_(data.par), dossierLie.id); if (tk) remplirTracer_(dossierLie.id, tk.par); }   // m2.7
    if (dossierLie) { try { marquerJetonUtilise_(dossierLie.rang); } catch (errJeton) { Logger.log('Jeton : ' + errJeton.message); } }
    if (documentUrl) { try { brouillonSupprimer_(data.submission_id); } catch (errBr) { Logger.log('Brouillon : ' + errBr.message); } try { envoisSupprimer_(data.submission_id); } catch (errEn) { Logger.log('Envois temporaires : ' + errEn.message); } }   // le dossier est envoyé : le brouillon n'a plus lieu d'être
    return json_({ ok: !!documentUrl, name: name, version: VERSION, folder_url: folder.getUrl(), document_url: documentUrl,

      error: documentUrl ? undefined : docErrorMessage_('Fiche de présentation') });

  } catch (err) {

    return json_({ ok: false, stage: stage, error: err.message });

  } finally {

    if (lock.hasLock()) lock.releaseLock();

  }

}



// Réponses du formulaire bénévole unique : listes de choix fermées, dates dans la fenêtre du festival, questions de conduite seulement si un poste de conduite est choisi.
const VOL_FALLBACK = ['Oui, avec plaisir !', 'Oui, selon les missions proposées.', 'Non, je préfère rester sur mes choix.'];
const VOL_GENRES = ['Femme', 'Homme', 'Autre', 'Préfère ne pas répondre'];
const VOL_DEJA_VENU = ['Oui, en tant que bénévole.', 'Oui, en tant que festivalier.', 'Oui, les deux.', 'Non.'];
const VOL_LANGUES = ['Français', 'Anglais', 'Espagnol', 'Portugais', 'Autre'];
const VOL_NIVEAUX_ANGLAIS = ['Notions', 'Bon niveau à l’oral', 'Courant ou bilingue'];   // m2.24
const VOL_HEBERGEMENT = ['Camping (tente)', 'Van ou camion aménagé', 'Je me loge par moi-même', 'Je ne sais pas encore'];
function volEstBenedriver_(nom) { return /DRIVER|CONDUCT|CHAUFFEUR/i.test(String(nom || '')); }
// Journées de présence possibles des bénévoles : réglages « presence_debut » / « presence_fin », sinon premier et dernier jour du festival (40 jours au plus).
function volPeriode_() {
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const iso = function (v) { if (v instanceof Date) v = Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd'); v = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; };
  const debut = iso(r.presence_debut) || iso(r.premier_jour), fin = iso(r.presence_fin) || iso(r.dernier_jour);
  return debut && fin && fin >= debut ? { debut: debut, fin: fin } : { debut: '', fin: '' };
}
// m2.6 : JOURNÉES CHANTIER (montage, déco, toilettes, rangement), en dehors du festival. Réglage « jours_chantier » : dates AAAA-MM-JJ séparées par des virgules.
// Le module « Journées chantier » coupé (administration) : aucune journée n'est proposée.
function volJoursChantier_() {
  if (!optionActive_('chantier')) return [];
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const fest = volJoursFestival_();
  return String(r.jours_chantier || '').split(/[,;\s]+/).map(function (x) { x = x.trim(); const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(x); return m ? m[3] + '-' + m[2] + '-' + m[1] : x; })
    .filter(function (x, i, t) { return /^\d{4}-\d{2}-\d{2}$/.test(x) && t.indexOf(x) === i && fest.indexOf(x) < 0; }).sort().slice(0, 20);
}
function volJoursFestival_() {
  const p = volPeriode_(), l = [];
  if (!p.debut) return l;
  const d0 = new Date(p.debut + 'T00:00:00Z');
  for (let i = 0; i < 40; i++) { const d = new Date(d0.getTime() + i * 86400000), s = d.toISOString().slice(0, 10); if (s > p.fin) break; l.push(s); }
  return l;
}
function verifierBenevoleReponses_(data, teams) {
  const dans = function (liste, v) { return liste.indexOf(String(v || '')) >= 0; };
  const non = function (m) { return { erreur: m }; };
  const genre = clean_(data.gender);
  if (genre && !dans(VOL_GENRES, genre)) return non('Genre invalide.');
  if (!dans(VOL_FALLBACK, clean_(data.fallback))) return non('Indique si tu acceptes une autre équipe si tes pôles sont complets.');
  const langues = (Array.isArray(data.languages) ? data.languages : []).map(clean_).filter(Boolean);
  if (!langues.length || langues.some(function (l) { return !dans(VOL_LANGUES, l); })) return non('Indique au moins une langue.');
  let langTxt = langues.join(', ');
  if (langues.indexOf('Autre') >= 0) { const a = clean_(data.languages_other); if (!a) return non('Précise ta ou tes autres langues.'); langTxt = langTxt.replace('Autre', 'Autre : ' + a); }
  const pS = clean_(data.first_aid);
  if (pS !== 'Oui' && pS !== 'Non') return non('Indique si tu as une formation aux premiers secours.');
  const psTxt = pS === 'Oui' ? 'Oui' + (clean_(data.first_aid_detail) ? ' : ' + clean_(data.first_aid_detail) : '') : 'Non';
  const dejaVenu = clean_(data.deja_venu);
  if (!dans(VOL_DEJA_VENU, dejaVenu)) return non('Indique si tu as déjà participé à ce festival.');
  const of = clean_(data.other_festivals);
  if (of !== 'Oui' && of !== 'Non') return non('Indique si tu as déjà été bénévole dans d’autres festivals.');
  const ofTxt = of === 'Oui' ? 'Oui' + (clean_(data.other_festivals_detail) ? ' : ' + clean_(data.other_festivals_detail) : '') : 'Non';
  // m2.24 : qui parle anglais dit son niveau à l'oral et s'il ou elle veut bien traduire des ateliers (français ↔ anglais)
  let anglais = '', traduction = '';
  const traducteur = [data.team_1, data.team_2].concat(Array.isArray(data.teams) ? data.teams : []).some(function (t) { return /TRADUC|TRANSLAT/i.test(String(t || '')); });   // m2.25 : poste Traduction choisi
  if (langues.indexOf('Anglais') >= 0 || traducteur) {
    anglais = clean_(data.english_level); traduction = clean_(data.translation);
    if (VOL_NIVEAUX_ANGLAIS.indexOf(anglais) < 0) return non('Indique ton niveau d’anglais à l’oral.');
    if (['Oui', 'Non', 'Peut-être'].indexOf(traduction) < 0) return non('Dis-nous si tu veux bien traduire des ateliers.');
  }
  const jours = volJoursFestival_(), chantier = volJoursChantier_();
  const dates = (Array.isArray(data.dates) ? data.dates : []).map(clean_).filter(Boolean);
  if ((jours.length || chantier.length) && (!dates.length || dates.some(function (d) { return jours.indexOf(d) < 0 && chantier.indexOf(d) < 0; }))) return non('Coche au moins une journée de disponibilité.');   // sans dates réglées : la question n'est pas posée
  const triees = jours.filter(function (d) { return dates.indexOf(d) >= 0; });
  const chantierCoches = chantier.filter(function (d) { return dates.indexOf(d) >= 0; });
  const datesTxt = !jours.length || !triees.length ? '' : triees.length === jours.length ? 'Toute la période (' + jours[0].slice(8, 10) + '/' + jours[0].slice(5, 7) + ' au ' + jours[jours.length - 1].slice(8, 10) + '/' + jours[jours.length - 1].slice(5, 7) + ')' : triees.map(function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }).join(', ');
  const datesTxtTout = [datesTxt, chantierCoches.length ? 'Chantier : ' + chantierCoches.map(function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }).join(', ') : ''].filter(Boolean).join(' · ');   // m2.6
  const heb = clean_(data.lodging);
  if (!dans(VOL_HEBERGEMENT, heb)) return non('Indique ton hébergement.');
  let permis = '', vehicule = '';
  if (teams.some(volEstBenedriver_)) {
    const lic = clean_(data.license), veh = clean_(data.vehicle);
    if ((lic !== 'Oui' && lic !== 'Non') || (veh !== 'Oui' && veh !== 'Non')) return non('Réponds aux questions sur le permis et le véhicule.');
    const dl = clean_(data.license_date);
    if (lic === 'Oui' && !/^\d{4}-\d{2}-\d{2}$/.test(dl)) return non('Indique la date d’obtention de ton permis B.');
    permis = lic === 'Oui' ? 'Oui, depuis le ' + dl.slice(8, 10) + '/' + dl.slice(5, 7) + '/' + dl.slice(0, 4) : 'Non';
    vehicule = veh;
  }
  return { erreur: '', fallback: clean_(data.fallback), genre: genre, langues: langTxt, premiers_secours: psTxt, deja_venu: dejaVenu, deja_venu_detail: dejaVenu === 'Oui, en tant que bénévole.' || dejaVenu === 'Oui, les deux.' ? clean_(data.deja_venu_detail) : '', autres_festivals: ofTxt, dates: datesTxtTout, hebergement: heb, permis: permis, vehicule: vehicule, anglais: anglais, traduction: traduction };
}

function saveVolunteer_(data, sheet, root, replaceExisting, existingFolderUrl) {

  if (!clean_(data.email) || !clean_(data.first_name) || !clean_(data.last_name) || !clean_(data.phone) || !clean_(data.motivation)) throw new Error('Informations bénévoles incomplètes.');

  const teams = data.teams || [];

  if (teams.length !== 2 || teams[0] === teams[1]) throw new Error('Choisir deux pôles distincts.');
  if (!data.portrait && !existingFolderUrl) throw new Error('Le portrait est obligatoire.');
  const erreurNaissance = verifierNaissance_(data.birth_date);
  if (erreurNaissance) throw new Error(erreurNaissance);
  const vol = verifierBenevoleReponses_(data, teams);
  if (vol.erreur) throw new Error(vol.erreur);
  const erreurEngagements = verifierEngagements_('Bénévoles', data.engagements);
  if (erreurEngagements) throw new Error(erreurEngagements);

  const name = clean_(data.first_name) + ' ' + clean_(data.last_name);

  const folderId = existingFolderUrl && String(existingFolderUrl).match(/\/folders\/([^/?#]+)/);

  const folder = folderId ? DriveApp.getFolderById(folderId[1]) : categoryFolder_(root, 'Bénévole').createFolder(folderName_('Bénévole', name));

  const portrait = data.portrait ? saveData_(folder, data.portrait, slug_(name) + '-portrait.jpg', 'image/jpeg', false) : null;

  if (data.portrait_original) saveData_(subfolder_(folder, 'Originaux'), data.portrait_original, slug_(name) + '-portrait-original.jpg', 'image/jpeg', false);

  const row = {

    submission_id: data.submission_id,

    category: 'Bénévole',

    name: name,

    first_name: clean_(data.first_name),

    last_name: clean_(data.last_name),

    email: clean_(data.email),

    phone: clean_(data.phone),

    timestamp: timestamp_(),

    volunteer_team_1: clean_(teams[0]),

    volunteer_team_2: clean_(teams[1]),
    birth_date: clean_(data.birth_date),
    conditions_acceptees: preuveEngagements_('Bénévoles'),

    volunteer_motivation: clean_(data.motivation),
    volunteer_fallback: vol.fallback, volunteer_gender: vol.genre, volunteer_languages: vol.langues, volunteer_english_level: vol.anglais, volunteer_translation: vol.traduction, volunteer_first_aid: vol.premiers_secours,
    volunteer_deja_venu: vol.deja_venu, volunteer_deja_venu_detail: vol.deja_venu_detail, volunteer_other_festivals: vol.autres_festivals,
    volunteer_dates: vol.dates, volunteer_lodging: vol.hebergement, volunteer_license: vol.permis, volunteer_vehicle: vol.vehicule,

    volunteer_portrait: portrait ? portrait.link : '',

    drive_folder: folder.getUrl()

  };



  if (replaceExisting) {

    updateExisting_(sheet, 'Bénévoles', row);

    updateExisting_(sheet, 'Toutes les inscriptions', row);

  } else {

    append_(sheet, 'Bénévoles', row);

    append_(sheet, 'Toutes les inscriptions', row);

  }

  const documentUrl = createVolunteerSummary_(folder, row, portrait ? portrait.id : findVolunteerPortraitId_(folder));

  if (documentUrl) {

    updateExisting_(sheet, 'Bénévoles', { submission_id: row.submission_id, document_url: documentUrl });

    updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: row.submission_id, document_url: documentUrl });

  }

  try { ajouterSuiviBenevole_(row, folder.getUrl()); } catch (errSuiviBenevole) { Logger.log('Suivi bénévole : ' + errSuiviBenevole.message); }

  return { ok: !!documentUrl, name: name, version: VERSION, folder_url: folder.getUrl(), document_url: documentUrl,

    error: documentUrl ? undefined : docErrorMessage_('Fiche bénévole') };

}

// =====================================================================

// 05. ÉCRITURE DANS LES ONGLETS

// Même ordre au début de chaque onglet. Les colonnes inutiles sont omises.

// =====================================================================

// Un téléphone français déjà perdu son 0 dans le Sheet (782474438) : on le remet à l'affichage.
function telFr_(v) { const t = String(v === undefined || v === null ? '' : v).trim(); return /^[1-9]\d{8}$/.test(t) ? '0' + t : t; }
// Présentation : minimum de caractères obligatoire par pôle (les autres pôles gardent un minimum conseillé, sans blocage).
const PRESENTATION_MIN = { 'Atelier': 300 };
function columnsFor_(tab) {

  const byKey = key => COLUMNS.find(column => column.key === key);

  const select = keys => keys.map(byKey);

  // Dossier Drive et fiche participant juste après le nom, dans TOUS les onglets.

  // La référence d'inscription reste en dernière colonne, masquée : c'est la clé

  // technique qui évite les doublons après une coupure réseau.

  const front = ['category', 'name', 'drive_folder', 'document_url'];

  const contact = front.concat(['phone', 'email', 'first_name', 'last_name']);

  const tail = ['submission_id'];

  // m2.5 : le dossier Médias juste après le dossier Drive (Administratif), pour les participants
  const frontP = ['category', 'name', 'drive_folder', 'media_folder', 'document_url'];
  if (tab === 'Toutes les inscriptions')

    return select(frontP.concat(['phone', 'email', 'timestamp'], tail));

  if (tab === 'Bénévoles')

    return select(contact.concat(['volunteer_team_1', 'volunteer_team_2', 'volunteer_final_team', 'volunteer_fallback', 'birth_date', 'volunteer_gender', 'volunteer_languages', 'volunteer_english_level', 'volunteer_translation', 'volunteer_first_aid', 'volunteer_deja_venu', 'volunteer_deja_venu_detail', 'volunteer_other_festivals', 'volunteer_dates', 'volunteer_lodging', 'volunteer_license', 'volunteer_vehicle', 'conditions_acceptees', 'volunteer_motivation', 'timestamp'], tail));



  const presentation = ['post_title', 'subtitle', 'post_content', 'bio'];

  if (tab === 'Artistes') presentation.splice(1, 0, 'artist_type');

  else presentation.splice(1, 0, 'title_pro');

  const members = ['Artistes', 'Ateliers', 'Services'].includes(tab)

    ? [1, 2, 3, 4, 5, 6, 7, 8].flatMap(i => ['member_' + i + '_name', 'member_' + i + '_bio']) : [];

  const profiles = ['instagram', 'facebook', 'website', 'other_link', 'video_url', 'photo_credit'];

  const technical = tab === 'Artistes' ? ['duration', 'people_on_stage', 'sound_connections', 'technical_sheet', 'musiciens_volants', 'hebergement_artiste']   // m2.15 : la fiche technique et les musiciens volants des artistes ont enfin leur colonne

    : tab === 'Ateliers' ? ['atelier_type', 'atelier_type_reponses', 'duration', 'people_on_stage', 'sound_connections', 'technical_sheet', 'workshop_duration', 'workshop_capacity', 'workshop_audio', 'workshop_electricity', 'workshop_kw']

    : ['Bien-être', 'Artisanat', 'Services', 'Restauration', 'Autres'].includes(tab) ? ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'] : [];

  const seo = ['seo_title', 'post_excerpt', 'slug'];

  return select(frontP.concat(['phone', 'email', 'first_name', 'last_name'], presentation, members, profiles, technical,

    ['other_needs'], seo, ['contract_file', 'payment_proof', 'insurance_file', 'insurance_note', 'hygiene_file', 'hygiene_note', 'accueil', 'accueil_data', 'consent', 'timestamp'], tail));

}



function ensureSheet_(book, tab) {

  const sheet = book.getSheetByName(tab) || book.insertSheet(tab);

  const columns = columnsFor_(tab);

  const labels = columns.map(column => column.label);



  if (sheet.getMaxColumns() < labels.length) {

    sheet.insertColumnsAfter(sheet.getMaxColumns(), labels.length - sheet.getMaxColumns());

  }



  if (sheet.getLastRow() <= 1) {

    sheet.getRange(1, 1, 1, sheet.getMaxColumns()).clearContent();

    sheet.getRange(1, 1, 1, labels.length).setValues([labels]);

    styleSheet_(sheet, columns, tab);

  } else {

    const current = sheet.getRange(1, 1, 1, labels.length).getValues()[0];

    if (JSON.stringify(current) === JSON.stringify(labels)) return sheet;

    const previous = sheet.getRange(1, 1, 1, Math.min(sheet.getLastColumn(), labels.length)).getValues()[0];

    if (JSON.stringify(previous) === JSON.stringify(labels.slice(0, previous.length))) {

      sheet.getRange(1, 1, 1, labels.length).setValues([labels]);

      styleSheet_(sheet, columns, tab);

    } else if (JSON.stringify(current) !== JSON.stringify(labels)) {

      return migrateSheet_(book, sheet, columns, tab);

    }

  }

  return sheet;

}



function migrateSheet_(book, previousSheet, columns, tab) {

  const oldRows = previousSheet.getDataRange().getValues();

  const oldLabels = oldRows[0];

  if (!['Catégorie', 'Email', 'Référence d’inscription'].every(label => oldLabels.includes(label))) {

    throw new Error('Onglet « ' + tab + ' » : colonnes inconnues. Vérifie les titres avant de migrer.');

  }

  const labels = columns.map(column => column.label);

  const records = oldRows.slice(1).map(values => labels.map(label => {

    const index = oldLabels.indexOf(label) >= 0
      ? oldLabels.indexOf(label)
      : label === 'Fiche de présentation'
        ? oldLabels.indexOf('Fiche récapitulative')
        : -1;

    return index < 0 ? '' : values[index];

  }));

  const prepared = book.insertSheet();

  try {

    if (prepared.getMaxColumns() < labels.length) {

      prepared.insertColumnsAfter(prepared.getMaxColumns(), labels.length - prepared.getMaxColumns());

    }

    if (records.length >= prepared.getMaxRows()) {

      prepared.insertRowsAfter(prepared.getMaxRows(), records.length - prepared.getMaxRows() + 1);

    }

    prepared.getRange(1, 1, 1, labels.length).setValues([labels]);

    if (records.length) {

      const range = prepared.getRange(2, 1, records.length, labels.length);

      range.setNumberFormat('@');

      range.setValues(records);

    }

    const backupName = tab + ' sauvegarde ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'dd-MM-yyyy HH-mm-ss');

    previousSheet.setName(backupName);

    prepared.setName(tab);

    previousSheet.hideSheet();

    styleSheet_(prepared, columns, tab);

    console.log('Onglet « ' + tab + ' » converti : ' + records.length + ' inscriptions conservées, ancien onglet archivé.');

    return prepared;

  } catch (error) {

    if (prepared.getName() !== tab) book.deleteSheet(prepared);

    throw error;

  }

}



function append_(book, tab, row) {

  if (existingRow_(book, tab, row.submission_id)) return;



  const sheet = ensureSheet_(book, tab);

  const referenceColumn = columnsFor_(tab).findIndex(column => column.key === 'submission_id') + 1;

  if (referenceColumn) sheet.hideColumns(referenceColumn);

  ['first_name_2', 'last_name_2'].forEach(key => {

    const legacyColumn = columnsFor_(tab).findIndex(column => column.key === key) + 1;

    if (legacyColumn) sheet.hideColumns(legacyColumn);

  });

  const columns = columnsFor_(tab);

  const nextRow = sheet.getLastRow() + 1;

  if (nextRow > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);



  // Format texte : conserve notamment le zéro initial des téléphones.

  const target = sheet.getRange(nextRow, 1, 1, columns.length);

  target.setNumberFormat('@');

  target.setValues([columns.map(column => safeCell_(row[column.key]))]);

  target.setBackground(nextRow % 2 === 0 ? '#FFFDF9' : '#F5EFF8');

  target.setFontFamily('Arial').setFontSize(11).setFontColor('#30283C');

  target.setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);

  sheet.setRowHeight(nextRow, 42);

}



function updateExisting_(book, tab, row) {

  const sheet = ensureSheet_(book, tab);

  const columns = columnsFor_(tab);

  const referenceColumn = columns.findIndex(column => column.key === 'submission_id') + 1;

  const ids = sheet.getLastRow() > 1

    ? sheet.getRange(2, referenceColumn, sheet.getLastRow() - 1, 1).getValues()

    : [];

  const found = ids.findIndex(values => values[0] === row.submission_id);

  if (found < 0) return append_(book, tab, row);

  const target = sheet.getRange(found + 2, 1, 1, columns.length);

  const oldValues = target.getValues()[0];

  target.setNumberFormat('@');

  target.setValues([columns.map((column, index) =>

    Object.prototype.hasOwnProperty.call(row, column.key) ? safeCell_(row[column.key]) : oldValues[index]

  )]);

  sheet.hideColumns(referenceColumn);

}



// =====================================================================

// 06. PRÉSENTATION : couleurs du festival et navigation

// =====================================================================

const GROUP_COLORS = {

  contact: '#863368',

  presentation: '#715185',

  members: '#715185',

  photos: '#247A79',

  second: '#863368',

  links: '#247A79',

  lodging: '#5B4BA3',   // m2.18 : hébergement

  artisttech: '#A34D32',

  workshoptech: '#A34D32',

  standtech: '#A34D32',

  technical: '#A34D32',

  volunteer: '#8B671C',

  seo: '#5C667D',

  admin: '#5C667D'

};

const TAB_COLORS = {

  'Toutes les inscriptions': '#863368',

  'Artistes': '#A267AC',

  'Ateliers': '#319B9A',

  'Bien-être': '#709A71',

  'Artisanat': '#C68A47',

  'Services': '#79609C',

  'Restauration': '#CC795B',

  'Autres': '#8A8794',

  'Bénévoles': '#B08A35'

};



function styleSheet_(sheet, columns, tab) {

  sheet.setTabColor(TAB_COLORS[tab]);

  sheet.setHiddenGridlines(true);

  sheet.setFrozenRows(1);

  sheet.setFrozenColumns(2);



  const header = sheet.getRange(1, 1, 1, columns.length);

  header.setBackgrounds([columns.map(column => GROUP_COLORS[column.group])]);

  header.setFontFamily('Arial').setFontSize(11).setFontWeight('bold');

  header.setFontColor('#FFFFFF').setWrap(true).setVerticalAlignment('middle');

  sheet.setRowHeight(1, 58);

  columns.forEach((column, index) => sheet.setColumnWidth(index + 1, column.width));



  // Le filtre couvre aussi les prochaines lignes de réponses.

  const filter = sheet.getFilter();

  if (!filter) sheet.getRange(1, 1, sheet.getMaxRows(), columns.length).createFilter();

}



function safeCell_(value) {

  const s = clean_(value);

  return /^[=+@\t\r]/.test(s) ? "'" + s : s;

}

// =====================================================================

// 07. DOSSIERS ET PIÈCES JOINTES

// =====================================================================

function subfolder_(parent, name) {

  const found = parent.getFoldersByName(name);

  return found.hasNext() ? found.next() : parent.createFolder(name);

}



// m2.5 : MÉDIAS ET ADMINISTRATIF. Deux dossiers du haut dans le dossier de l'édition :
//   « Administratif / pôle / personne » : privé (contrat, coordonnées bancaires, assurance, hygiène, fiche interne, fiche technique)
//   « Médias / pôle / personne » : Photos (recadrées, Galerie, Portraits), Originaux, et la « Fiche média » sans aucune donnée privée.
// Holly partage elle-même le dossier « Médias » du haut, en lecture seule (personne des réseaux sociaux, webmaster) : le script ne change JAMAIS les accès.
// Chaque dossier Administratif contient un raccourci « Médias de … » vers le dossier Médias de la personne (un raccourci ne donne aucun accès en plus).
const DOSSIER_ADMINISTRATIF = 'Administratif', DOSSIER_MEDIAS = 'Médias', MIME_RACCOURCI = 'application/vnd.google-apps.shortcut';
function categoryFolder_(root, category) {
  return subfolder_(subfolder_(root, DOSSIER_ADMINISTRATIF), TABS[category]);
}
function mediasCategoryFolder_(root, category) {
  return subfolder_(subfolder_(root, DOSSIER_MEDIAS), TABS[category]);
}
function raccourciMedias_(dossierAdmin, dossierMedias, nom) {
  try {
    const r = dossierAdmin.createShortcut(dossierMedias.getId());
    try { r.setName('Médias de ' + String(nom || '').slice(0, 80)); } catch (err) { /* le nom par défaut est celui du dossier */ }
    return r;
  } catch (err) { console.log('Raccourci Médias non créé : ' + err.message); return null; }
}
// Le dossier Médias d'une personne, retrouvé depuis son dossier Administratif grâce au raccourci.
// À défaut (ancienne organisation, tout dans un seul dossier), le dossier lui-même : rien ne casse.
function dossierMediasDe_(dossierAdmin) {
  try {
    const it = dossierAdmin.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getMimeType() === MIME_RACCOURCI && f.getTargetId && f.getTargetId()) return DriveApp.getFolderById(f.getTargetId());
    }
  } catch (err) { /* pas de raccourci lisible */ }
  return dossierAdmin;
}



function folderName_(category, name) {

  return category + ' - ' + name.replace(/[\\/:*?"<>|]/g, '-') + ' - ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'dd-MM-yyyy');

}



// Document privé (contrat signé, preuve de paiement) : PDF ou image, jamais partagé publiquement.
// Le fichier est nommé « personne_date_document », par exemple ana-roche_2026-10-12_preuve-de-paiement.pdf
function saveDocument_(folder, input, personne, document, libelle, maxMo) {
  const text = String(input || '');
  const m = text.match(/^data:([a-z\/+.-]+);base64,/i);
  const types = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const mime = m ? m[1].toLowerCase() : '';
  if (!types[mime]) throw new Error(libelle + ' doit être un PDF ou une image (JPG, PNG, WebP).');
  const bytes = Utilities.base64Decode(text.substring(text.indexOf(',') + 1));
  if (bytes.length > maxMo * 1024 * 1024) throw new Error(libelle + ' dépasse ' + maxMo + ' Mo.');
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const nom = (slug_(personne).substring(0, 40) || 'participant') + '_' + jour + '_' + document + '.' + types[mime];
  const file = folder.createFile(Utilities.newBlob(bytes, mime, nom));
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

// m2.22 : le nom de la fiche technique dit toujours à qui elle est
function nomFicheTechnique_(projet) {
  const p = String(projet || '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'projet';
  return 'Fiche technique - ' + p + '.pdf';
}
// m2.22 : « Je n'en ai pas : je la crée ici » : le script fabrique le PDF à partir des réponses (mots simples, pas de jargon).
const FT_COMMENT = { micro: 'Voix au micro', jack: 'Instrument avec câble (jack)', ordi: 'Ordinateur ou console (ligne)', nsp: 'Je ne sais pas' };
function ficheTechniqueHtml_(o) {
  const e = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  const ft = o.ft || {}, lignes = (Array.isArray(ft.lignes) ? ft.lignes : []).filter(function (l) { return l && String(l.quoi || '').trim(); }).slice(0, 30);
  const micros = lignes.filter(function (l) { return l.comment === 'micro'; }).length;
  const ligne = function (k, v) { return v ? '<tr><th>' + e(k) + '</th><td>' + e(v).replace(/\n/g, '<br>') + '</td></tr>' : ''; };
  const membres = (o.membres || []).map(function (m) { return ((m.first_name || '') + ' ' + (m.last_name || '')).trim(); }).filter(Boolean);
  let h = '<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:11pt;color:#222}h1{font-size:18pt;margin:0 0 4px}h2{font-size:12pt;margin:18px 0 6px;border-bottom:1px solid #ccc}table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:4px 6px;border-bottom:1px solid #eee}th{width:38%;color:#555;font-weight:normal}.p{color:#666}</style></head><body>';
  h += '<h1>Fiche technique - ' + e(o.projet) + '</h1><p class="p">' + e(FESTIVAL) + ' · fiche créée dans le formulaire</p>';
  h += '<h2>Contact</h2><table>' + ligne('Nom', (o.prenom + ' ' + o.nom).trim()) + ligne('Email', o.email) + ligne('Téléphone', o.telephone) + ligne('Contact technique', ft.contact) + '</table>';
  h += '<h2>Sur scène</h2><table>' + ligne('Personnes sur scène', membres.length ? membres.length + ' : ' + membres.join(', ') : '1') + ligne('Musiciens volants', o.volants) + ligne('Position', ft.position) + ligne('Retour (enceinte tournée vers l’artiste)', ft.retour) + ligne('Temps d’installation et de balance', ft.installation) + '</table>';
  h += '<h2>Son</h2>';
  if (ft.rien) h += '<p>Rien à brancher.</p>';
  else {
    h += '<table><tr><th>Ce qui est branché</th><td><b>Comment</b></td></tr>' + lignes.map(function (l) { return '<tr><th>' + e(l.quoi) + '</th><td>' + e(FT_COMMENT[l.comment] || l.comment || '') + '</td></tr>'; }).join('') + '</table>';
    h += '<p>Nombre de voies : <b>' + lignes.length + '</b> · dont micros : <b>' + micros + '</b></p>';
  }
  h += '<table>' + ligne('Micro (préférence, la régie confirme)', ft.micro) + '</table>';
  h += '<h2>Matériel et électricité</h2><table>' + ligne('Apporté par l’artiste', ft.apporte) + ligne('Prises électriques (230 V)', ft.prises) + '</table>';
  if (ft.remarques) h += '<h2>Remarques</h2><p>' + e(ft.remarques).replace(/\n/g, '<br>') + '</p>';
  return h + '</body></html>';
}
function creerFicheTechniquePdf_(folder, nomFichier, o, idExistant) {
  const blobHtml = Utilities.newBlob(ficheTechniqueHtml_(o), 'text/html', nomFichier.replace(/\.pdf$/, '.html'));
  const pdf = blobHtml.getAs ? blobHtml.getAs('application/pdf') : blobHtml;
  try { ftReponsesEcrire_(folder, o.ft); } catch (e) { console.log('Réponses de la fiche technique non gardées : ' + e.message); }   // m2.54 : pour la refaire plus tard
  return remplacerOuCreerFichier_(folder, nomFichier, pdf, idExistant || '');
}
// m2.54 : les réponses de la fiche technique « créée ici » sont gardées (fichier privé dans le dossier Administratif) pour refaire le PDF
// après une modification (musiciens volants, personnes du groupe, téléphone…). Une fiche envoyée en PDF par l'artiste n'est jamais remplacée.
const FT_REPONSES_NOM = 'Fiche technique - réponses (ne pas supprimer).json';
function ftReponsesEcrire_(folder, ft) {
  if (!ft || typeof ft !== 'object') return;
  const texte = JSON.stringify(ft).slice(0, 40000), it = folder.getFilesByName(FT_REPONSES_NOM);
  if (it.hasNext()) it.next().setContent(texte); else folder.createFile(FT_REPONSES_NOM, texte, 'application/json');
}
function ftReponsesLire_(folder) {
  const it = folder.getFilesByName(FT_REPONSES_NOM);
  if (!it.hasNext()) return null;
  try { const b = it.next().getBlob(), t = b.getDataAsString ? b.getDataAsString() : String(b.content || ''); const o = JSON.parse(t); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
}
// Refait la fiche technique PDF d'un dossier reçu avec ses réponses à jour. Même lien Drive.
// { fait: true, url } ou { fait: false, raison: 'pdf_artiste' | 'aucune' }
function refaireFicheTechnique_(row) {
  if (!row || !row.drive_folder) return { fait: false, raison: 'aucune' };
  const folder = folderFromUrl_(row.drive_folder), ft = ftReponsesLire_(folder);
  if (!ft) return { fait: false, raison: String(row.technical_sheet || '').trim() ? 'pdf_artiste' : 'aucune' };
  const membres = [1, 2, 3, 4, 5, 6, 7, 8].map(function (i) { return String(row['member_' + i + '_name'] || '').trim(); }).filter(Boolean).map(function (n) { return { first_name: n, last_name: '' }; });
  const nom = nomFicheTechnique_(row.name);
  const url = creerFicheTechniquePdf_(folder, nom, { projet: String(row.name || ''), prenom: String(row.first_name || ''), nom: String(row.last_name || ''), email: String(row.email || ''), telephone: String(row.phone || ''), membres: membres, volants: String(row.musiciens_volants || ''), ft: ft }, idDocDepuisUrl_(row.technical_sheet));
  return { fait: true, url: url };
}
function saveData_(folder, input, filename, mime, publicImage) {

  const text = String(input || '');

  const encoded = text.indexOf(',') < 0 ? text : text.substring(text.indexOf(',') + 1);

  const bytes = Utilities.base64Decode(encoded);

  if (mime === 'application/pdf' && bytes.length > 5 * 1024 * 1024) throw new Error('PDF supérieur à 5 Mo.');

  const file = folder.createFile(Utilities.newBlob(bytes, mime, filename));

  try {

    if (mime === 'image/jpeg' && publicImage !== false) {

      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    }

  } catch (error) {

    console.log('Partage photo restreint par Google Drive : ' + error.message);

  }

  return {

    id: file.getId(),

    link: 'https\://drive.google.com/uc?export=view&id=' + file.getId()

  };

}

// =====================================================================

// 08. FICHES RÉCAPITULATIVES PRIVÉES, AVEC PHOTOS INTÉGRÉES

// =====================================================================

function folderFromUrl_(url) {

  const match = String(url || '').match(/\/folders\/([^/?#]+)/);

  if (!match) throw new Error('Lien du dossier Drive invalide.');

  return DriveApp.getFolderById(match[1]);

}



function filesIn_(folder, subfolder) {

  const found = subfolder ? folder.getFoldersByName(subfolder) : null;

  const source = subfolder ? (found.hasNext() ? found.next() : null) : folder;

  if (!source) return [];

  const iterator = source.getFiles(), files = [];

  while (iterator.hasNext()) files.push(iterator.next());

  return files;

}



function findVolunteerPortraitId_(folder) {

  const portrait = filesIn_(folder).find(file => /-portrait\.jpe?g$/i.test(file.getName()));

  return portrait ? portrait.getId() : '';

}



function findPhotos_(folder) {

  const photos = dossierMediasDe_(folder).getFoldersByName('Photos');   // m2.5 : les photos sont dans le dossier Médias

  if (!photos.hasNext()) return { featured: '', gallery: [], portraits: [] };

  const photoFolder = photos.next();

  const featured = filesIn_(photoFolder).find(file => /-principale\.jpe?g$/i.test(file.getName()));

  const gallery = filesIn_(photoFolder, 'Galerie').filter(file => /\.jpe?g$/i.test(file.getName()))

    .sort((a, b) => a.getName().localeCompare(b.getName(), 'fr', { numeric: true }));

  const portraits = filesIn_(photoFolder, 'Portraits').filter(file => /-portrait-\d+\.jpe?g$/i.test(file.getName()))

    .sort((a, b) => Number(a.getName().match(/-(\d+)\.jpe?g$/i)[1]) - Number(b.getName().match(/-(\d+)\.jpe?g$/i)[1]));

  return { featured: featured ? featured.getId() : '', gallery: gallery.map(file => file.getId()), portraits: portraits.map(file => file.getId()) };

}



// m2.5 : la FICHE MÉDIA, dans le dossier Médias. Seulement ce qui peut être publié : nom, pôle, textes, photos, liens, SEO.
// JAMAIS d'email, de téléphone, de besoins techniques, ni de lien vers le Sheet ou le dossier Administratif.
function createFicheMedia_(mediaFolder, row, assets) {
  try {
    assets = assets || { featured: '', gallery: [], portraits: [] };
    const title = 'Fiche média - ' + row.name;
    const result = existingDoc_(mediaFolder, 'Fiche média - ', title + ' - ' + FESTIVAL);
    const doc = result.doc, body = doc.getBody();
    docSetup_(body);
    const kicker = FESTIVAL.toUpperCase() + '  ·  FICHE MÉDIA' + (row.artist_type ? '  ·  ' + String(row.artist_type).toUpperCase() : '');
    docHero_(body, kicker, row.post_title || row.name, row.subtitle, row.category);
    if (assets.featured) docFeatured_(body, assets.featured);
    docSpacer_(body, 6);
    docInfo_(body, [['Pôle', row.category], ['Type', row.artist_type || row.title_pro || '']].filter(p => p[1]));
    docSection_(body, 'SITE WEB ET RÉFÉRENCEMENT', DOC_COLORS.teal);
    docInfo_(body, [
      ['Titre SEO', row.seo_title], ['Slug', row.slug], ['Méta description', row.post_excerpt],
      ['Mot-clé principal', row.category === 'Artiste' ? row.name : row.title_pro || row.name], ['Mot-clé secondaire', row.artist_type],
      ['Texte alternatif de la photo principale', row.alt_text || row.name + ' au ' + FESTIVAL],
      ['Textes alternatifs de la galerie', row.alt_gallery]
    ].filter(p => p[1]));
    if (row.post_content) { docSection_(body, 'PRÉSENTATION'); docBodyText_(body, row.post_content); }
    if (row.bio) { docSection_(body, 'BIO'); docBodyText_(body, row.bio); }
    for (let i = 1; i <= 8; i++) {
      if (!row['member_' + i + '_name']) continue;
      if (i === 1 || !row['member_' + (i - 1) + '_name']) docSection_(body, 'PERSONNES');
      docPersonCard_(body, i, row['member_' + i + '_name'], row['member_' + i + '_bio'], (assets.portraits || [])[i - 1]);
    }
    if ((assets.gallery || []).length) { docSection_(body, 'GALERIE'); docGallery_(body, assets.gallery.slice(0, 6)); }
    const links = [['Instagram', 'instagram'], ['Facebook', 'facebook'], ['Site web', 'website'], ['Autre lien', 'other_link'], ['Vidéo', 'video_url']].filter(p => row[p[1]]);
    if (links.length) { docSection_(body, 'LIENS'); links.forEach(p => docLinkLine_(body, p[0], row[p[1]])); }
    docSection_(body, 'PHOTOS');
    if (row.photo_credit) docBodyText_(body, 'Crédit photo : ' + row.photo_credit);   // m2.17
    docBodyText_(body, 'Les photos recadrées sont dans le dossier « Photos » (principale, Galerie, Portraits), les originales dans « Originaux ».');
    docFeuilles_(body);
    doc.saveAndClose();
    if (result.isNew) DriveApp.getFileById(doc.getId()).moveTo(mediaFolder);
    return doc.getUrl();
  } catch (error) {
    console.log('Fiche média non créée : ' + error.message);
    return '';
  }
}
function existingDoc_(folder, prefix, title) {

  const docs = filesIn_(folder).filter(file => file.getMimeType() === 'application/vnd.google-apps.document' && file.getName().indexOf(prefix) === 0);

  const doc = docs.length ? DocumentApp.openById(docs[0].getId()) : DocumentApp.create(title);

  if (docs.length) doc.getBody().clear();

  return { doc: doc, isNew: !docs.length };

}



// ---------- Mise en page des fiches (A4, couleurs du festival) ----------

const DOC_COLORS = {

  violet: '#6E5BD0', purple: '#8F7BDB', teal: '#2F7F86', ink: '#30283C',
  grey: '#5C667D', cream: '#FFFDF9', lilac: '#F1ECFA', white: '#FFFFFF', banner: '#E4DAF6'

};

const DOC_WIDTH = 515;



function docSetup_(body) {

  body.setPageWidth(595.28);

  body.setPageHeight(841.89);

  body.setMarginTop(36);

  body.setMarginBottom(36);

  body.setMarginLeft(40);

  body.setMarginRight(40);

}



function docSpacer_(body, size) {

  const p = body.appendParagraph(' ');

  p.editAsText().setFontSize(size || 6);

  p.setSpacingBefore(0);

  p.setSpacingAfter(0);

  return p;

}



function docCellStyle_(cell, background, padding) {

  if (background) cell.setBackgroundColor(background);

  cell.setPaddingTop(padding);

  cell.setPaddingBottom(padding);

  cell.setPaddingLeft(padding);

  cell.setPaddingRight(padding);

}



function docCellText_(cell, value, size, color, bold) {

  const first = cell.getChild(0).asParagraph();

  const reuse = cell.getNumChildren() === 1 && first.getText() === '' &&

    !first.findElement(DocumentApp.ElementType.INLINE_IMAGE);

  const p = reuse ? first : cell.appendParagraph('');

  p.setText(String(value));

  const text = p.editAsText();

  text.setFontFamily('Arial');

  text.setFontSize(size || 10);

  text.setForegroundColor(color || DOC_COLORS.ink);

  text.setBold(!!bold);

  p.setLineSpacing(1.25);

  p.setSpacingBefore(0);

  p.setSpacingAfter(3);

  return p;

}



function docTable_(body, columns, widths, borderWidth, borderColor) {

  const table = body.appendTable([columns.map(() => '')]);

  table.setBorderWidth(borderWidth || 0);

  if (borderColor) table.setBorderColor(borderColor);

  widths.forEach((width, index) => table.setColumnWidth(index, width));

  return table;

}



function docPutImage_(paragraph, id, maxWidth, maxHeight) {

  try {

    const image = paragraph.appendInlineImage(DriveApp.getFileById(id).getBlob());

    const w = image.getWidth(), h = image.getHeight();

    if (w > 0 && h > 0) {

      const scale = Math.min(maxWidth / w, maxHeight / h, 1);

      image.setWidth(Math.max(1, Math.round(w * scale)));

      image.setHeight(Math.max(1, Math.round(h * scale)));

    }

    return true;

  } catch (error) {

    console.log('Photo non insérée : ' + error.message);

    return false;

  }

}



// ---------- Habillage aquarelle des documents ----------
// Les images viennent du dossier ASSETS du Drive (noms exacts des fichiers). Si une image manque, le document reste beau sans elle.
// Facultatif : une image large nommée « DOC BANNER.png » (environ 1030 x 240) s'affiche en bandeau tout en haut.
const DOC_ASSETS_FOLDER_ID = 'ID-DU-DOSSIER-ASSETS-PRIVE';   // m2.15 : 5e ligne du client (facultative) : le dossier Drive des images des fiches. Jamais dans GitHub.
const DOC_ICONES_POLES = {
  'Artiste': 'ICON ARTISTE.png', 'Atelier': 'ICON ATELIER.png', 'Bien-être': 'ICON BIEN-ETRE.png', 'Artisan': 'ICON ARTISAN.png',
  "Services": 'ICON MOON AND START - ENTRE DEUX MONDES.png', 'Restauration': 'ICON FOOD TRUCK.png', 'Autre': 'ICON STAND.png', 'Bénévole': 'BENEVOLES.png'
};
const DOC_POLE_COULEURS = {
  'Artiste': ['#FFE3F2', '#7A0F52'], 'Atelier': ['#D6F4F6', '#06505E'], 'Bien-être': ['#DDF2E4', '#1F5E3A'], 'Artisan': ['#FBEFD2', '#6B4A08'],
  "Services": ['#E9DDF5', '#4B1E6B'], 'Restauration': ['#FFE1D6', '#8A3012'], 'Autre': ['#ECE8F4', '#43296F'], 'Bénévole': ['#D3EEF1', '#07505E']
};
const DOC_ASSET_CACHE_ = {};

// ---------- PDF de la fiche, à côté du Google Doc (s'ouvre bien partout, y compris sur téléphone) ----------
// Ne bloque jamais la création de la fiche : en cas d'erreur, on garde seulement le Doc.
function exporterFichePdf_(docId, folder) {
  try {
    const source = DriveApp.getFileById(docId);
    const nom = source.getName() + '.pdf';
    const anciens = [], it = folder.getFilesByName(nom);
    while (it.hasNext()) anciens.push(it.next());
    const blob = source.getAs('application/pdf').setName(nom);
    // m2.54 : le PDF garde le même lien (on remplace son contenu) ; les doublons éventuels vont à la corbeille
    const url = remplacerOuCreerFichier_(folder, nom, blob, anciens.length ? anciens[0].getId() : '');
    anciens.slice(1).forEach(function (f) { try { f.setTrashed(true); } catch (e) { /* déjà retiré */ } });
    return url;
  } catch (err) {
    console.log('PDF de la fiche non créé : ' + (err && err.message ? err.message : err));
    return '';
  }
}

// m2.54 (MJ, 17 déc) : un fichier refait (PDF de la fiche, fiche technique) GARDE SON LIEN DRIVE.
// Le contenu est remplacé par une nouvelle version du même fichier (service avancé Drive). Si le service n'est pas disponible,
// l'ancien fichier va à la corbeille et un nouveau est créé (comme avant), pour que rien ne bloque.
function remplacerOuCreerFichier_(folder, nom, blob, idExistant) {
  if (blob.setName) blob.setName(nom);
  if (idExistant) {
    try {
      if (typeof Drive !== 'undefined' && Drive.Files && Drive.Files.update) {
        Drive.Files.update({ name: nom }, idExistant, blob);
        return DriveApp.getFileById(idExistant).getUrl();
      }
    } catch (e) { console.log('Remplacement du fichier impossible, nouveau fichier : ' + (e && e.message ? e.message : e)); }
    try { DriveApp.getFileById(idExistant).setTrashed(true); } catch (e) { /* introuvable */ }
  }
  const f = folder.createFile(blob);
  try { f.setName(nom); } catch (e) { /* nom déjà donné */ }
  return f.getUrl ? f.getUrl() : '';
}

// Retrouve le PDF d'une fiche (même nom que le Doc, dans le même dossier). Vide si aucun.
// L'identifiant d'un Doc se lit dans plusieurs formes d'adresse : .../d/ID/edit ou ...open?id=ID.
function idDocDepuisUrl_(url) {
  const t = String(url || '');
  const m = t.match(/\/d\/([a-zA-Z0-9_-]{5,})/) || t.match(/[?&]id=([a-zA-Z0-9_-]{5,})/);
  return m ? m[1] : '';
}
function lienPdfFiche_(urlFiche, urlDossier) {
  try {
    const idDoc = idDocDepuisUrl_(urlFiche);
    if (!idDoc || !urlDossier) return '';
    const nom = DriveApp.getFileById(idDoc).getName() + '.pdf';
    const it = folderFromUrl_(urlDossier).getFilesByName(nom);
    return it.hasNext() ? it.next().getUrl() : '';
  } catch (err) {
    return '';
  }
}


function docAssetId_(nom) {
  if (nom in DOC_ASSET_CACHE_) return DOC_ASSET_CACHE_[nom];
  let id = '';
  try {
    const it = DriveApp.getFolderById(DOC_ASSETS_FOLDER_ID).getFilesByName(nom);
    if (it.hasNext()) id = it.next().getId();
  } catch (err) { id = ''; }
  DOC_ASSET_CACHE_[nom] = id;
  return id;
}

function docHero_(body, kicker, title, subtitle, pole) {
  const banniere = docAssetId_('DOC BANNER.png');
  if (banniere) {
    const b = body.appendParagraph('');
    b.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    b.setSpacingBefore(0);
    b.setSpacingAfter(0);
    docPutImage_(b, banniere, DOC_WIDTH, 150);
  }
  const table = docTable_(body, ['', ''], [92, DOC_WIDTH - 92]);
  const left = table.getRow(0).getCell(0), right = table.getRow(0).getCell(1);
  docCellStyle_(left, DOC_COLORS.banner, 14);
  docCellStyle_(right, DOC_COLORS.banner, 18);
  left.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  right.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  const lotus = docAssetId_('LOTUS PORTAL LOGO.png');
  if (lotus) docPutImage_(left.getChild(0).asParagraph(), lotus, 64, 46);
  docCellText_(right, kicker, 9, DOC_COLORS.violet, true);
  docCellText_(right, title, 24, DOC_COLORS.ink, true);
  if (subtitle) docCellText_(right, subtitle, 13, DOC_COLORS.grey, false);
  docPole_(body, pole);
}

// Étiquette de catégorie : l'icône aquarelle + le nom sur fond pastel.
function docPole_(body, pole) {
  if (!pole) return;
  docSpacer_(body, 6);
  const table = docTable_(body, ['', ''], [42, 190]);
  const icone = table.getRow(0).getCell(0), etiquette = table.getRow(0).getCell(1);
  const couleurs = DOC_POLE_COULEURS[pole] || DOC_POLE_COULEURS['Autre'];
  docCellStyle_(icone, null, 3);
  docCellStyle_(etiquette, couleurs[0], 7);
  etiquette.setPaddingLeft(14);
  icone.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  etiquette.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  const fichier = docAssetId_(DOC_ICONES_POLES[pole] || '');
  if (fichier) docPutImage_(icone.getChild(0).asParagraph(), fichier, 34, 34);
  docCellText_(etiquette, pole, 11, couleurs[1], true);
  docSpacer_(body, 4);
}

function docSection_(body, label, color) {
  docSpacer_(body, 8);
  const table = docTable_(body, [''], [DOC_WIDTH]);
  const cell = table.getRow(0).getCell(0);
  docCellStyle_(cell, DOC_COLORS.lilac, 8);
  cell.setPaddingLeft(14);
  docCellText_(cell, label, 11, color || DOC_COLORS.violet, true);
  docSpacer_(body, 4);
}

// Cases pastel en deux colonnes (besoins techniques).
function docTiles_(body, rows) {
  const filled = rows.filter(pair => String(pair[1] == null ? '' : pair[1]).trim() !== '');
  if (!filled.length) return;
  const grille = [];
  for (let i = 0; i < filled.length; i += 2) grille.push(['', '']);
  const table = body.appendTable(grille);
  table.setBorderWidth(6);
  table.setBorderColor(DOC_COLORS.white);
  const moitie = Math.floor(DOC_WIDTH / 2);
  table.setColumnWidth(0, moitie);
  table.setColumnWidth(1, DOC_WIDTH - moitie);
  const palettes = [['#E6DEF6', '#43296F'], ['#D3EEF1', '#07505E'], ['#FBEFD2', '#6B4A08'], ['#DDF2E4', '#1F5E3A']];
  filled.forEach((pair, k) => {
    const cell = table.getRow(Math.floor(k / 2)).getCell(k % 2);
    const pal = palettes[k % palettes.length];
    docCellStyle_(cell, pal[0], 9);
    docCellText_(cell, String(pair[0]), 8, pal[1], false);
    docCellText_(cell, String(pair[1]), 11, pal[1], true);
  });
}

// Petites feuilles en fin de document.
function docFeuilles_(body) {
  const id = docAssetId_('BACKGROUND OVERLAY 1.png');
  if (!id) return;
  const p = body.appendParagraph('');
  p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  p.setSpacingBefore(6);
  p.setSpacingAfter(0);
  docPutImage_(p, id, 110, 118);
}

function docBodyText_(body, value) {

  const p = body.appendParagraph(String(value || '').trim() || '-');

  const text = p.editAsText();

  text.setFontFamily('Arial');

  text.setFontSize(11);

  text.setForegroundColor(DOC_COLORS.ink);

  text.setBold(false);

  p.setLineSpacing(1.4);

  p.setSpacingBefore(0);

  p.setSpacingAfter(8);

  return p;

}



function docInfo_(body, rows) {

  const filled = rows.filter(pair => String(pair[1] == null ? '' : pair[1]).trim() !== '');

  if (!filled.length) return;

  const table = body.appendTable(filled.map(pair => [String(pair[0]), String(pair[1])]));

  table.setBorderWidth(0);

  table.setColumnWidth(0, 160);

  table.setColumnWidth(1, DOC_WIDTH - 160);

  for (let i = 0; i < filled.length; i++) {

    for (let j = 0; j < 2; j++) {

      const cell = table.getRow(i).getCell(j);

      docCellStyle_(cell, i % 2 === 0 ? DOC_COLORS.cream : DOC_COLORS.lilac, 7);

      const text = cell.editAsText();

      text.setFontFamily('Arial');

      text.setFontSize(10);

      text.setForegroundColor(j === 0 ? DOC_COLORS.grey : DOC_COLORS.ink);

      text.setBold(j === 0);

    }

  }

}



function docLinkLine_(body, label, url) {

  if (!url) return;

  const p = body.appendParagraph(label + ' : ' + url);

  const text = p.editAsText();

  text.setFontFamily('Arial');

  text.setFontSize(10);

  text.setBold(false);

  text.setForegroundColor(DOC_COLORS.teal);

  text.setLinkUrl(String(url));

  p.setSpacingBefore(0);

  p.setSpacingAfter(4);

}



function docFeatured_(body, id) {

  const p = body.appendParagraph('');

  p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  p.setSpacingBefore(0);

  p.setSpacingAfter(0);

  docPutImage_(p, id, DOC_WIDTH, 300);

}



function docPersonCard_(body, index, name, bio, portraitId) {

  docSpacer_(body, 6);

  const table = docTable_(body, ['', ''], [170, DOC_WIDTH - 170]);

  const left = table.getRow(0).getCell(0), right = table.getRow(0).getCell(1);

  docCellStyle_(left, DOC_COLORS.lilac, 12);

  docCellStyle_(right, DOC_COLORS.lilac, 14);

  left.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);

  right.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);

  const p = left.getChild(0).asParagraph();

  p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  if (portraitId) docPutImage_(p, portraitId, 146, 190);

  docCellText_(right, 'PERSONNE ' + index, 8, DOC_COLORS.purple, true);

  docCellText_(right, name, 15, DOC_COLORS.ink, true);

  docCellText_(right, bio || '-', 10, DOC_COLORS.ink, false);

}



function docGallery_(body, ids) {

  if (!ids.length) return;

  const perRow = 2, width = Math.floor(DOC_WIDTH / perRow);

  const rows = [];

  for (let i = 0; i < ids.length; i += perRow) rows.push(['', '']);

  const table = body.appendTable(rows);

  table.setBorderColor(DOC_COLORS.white);

  table.setBorderWidth(4);

  table.setColumnWidth(0, width);

  table.setColumnWidth(1, DOC_WIDTH - width);

  ids.forEach((id, i) => {

    const cell = table.getRow(Math.floor(i / perRow)).getCell(i % perRow);

    docCellStyle_(cell, DOC_COLORS.cream, 4);

    const p = cell.getChild(0).asParagraph();

    p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    docPutImage_(p, id, width - 14, 280);

  });

}



function createVolunteerSummary_(folder, row, portraitId) {

  try {

    const title = 'Bénévole - ' + row.name;

    const result = existingDoc_(folder, title, title + ' - ' + FESTIVAL);

    const doc = result.doc, body = doc.getBody();

    docSetup_(body);

    docHero_(body, FESTIVAL.toUpperCase() + '  ·  CANDIDATURE BÉNÉVOLE', row.name, '', 'Bénévole');

    docSpacer_(body, 8);



    const card = docTable_(body, ['', ''], [200, DOC_WIDTH - 200]);

    const left = card.getRow(0).getCell(0), right = card.getRow(0).getCell(1);

    docCellStyle_(left, DOC_COLORS.lilac, 14);

    docCellStyle_(right, DOC_COLORS.lilac, 18);

    left.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);

    right.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);

    const portraitParagraph = left.getChild(0).asParagraph();

    portraitParagraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    if (!portraitId || !docPutImage_(portraitParagraph, portraitId, 172, 230)) {

      docCellText_(left, 'Portrait non reçu', 10, DOC_COLORS.grey, false);

    }

    docCellText_(right, 'CONTACT', 8, DOC_COLORS.purple, true);

    docCellText_(right, row.name, 16, DOC_COLORS.ink, true);

    if (row.email) docCellText_(right, row.email, 11, DOC_COLORS.ink, false);

    if (row.phone) docCellText_(right, row.phone, 11, DOC_COLORS.ink, false);

    if (row.timestamp) docCellText_(right, 'Reçu le ' + row.timestamp, 9, DOC_COLORS.grey, false);



    docSection_(body, 'PÔLES PRÉFÉRÉS');

    const poles = docTable_(body, ['', ''], [Math.floor(DOC_WIDTH / 2), DOC_WIDTH - Math.floor(DOC_WIDTH / 2)], 4, DOC_COLORS.white);

    [[row.volunteer_team_1, ['#E6DEF6', '#43296F']], [row.volunteer_team_2, ['#D3EEF1', '#07505E']]].forEach((pole, i) => {
      const cell = poles.getRow(0).getCell(i);
      docCellStyle_(cell, pole[1][0], 14);
      cell.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
      docCellText_(cell, pole[0] || '-', 11, pole[1][1], true);

    });



    docSection_(body, 'INFORMATIONS DE LA CANDIDATURE');
    docInfo_(body, [
      ['Si pôles complets', row.volunteer_fallback], ['Disponibilités', row.volunteer_dates], ['Hébergement', row.volunteer_lodging],
      ['Genre', row.volunteer_gender], ['Langues', row.volunteer_languages], ['Anglais à l’oral', row.volunteer_english_level], ['Traduction des ateliers', row.volunteer_translation], ['Premiers secours', row.volunteer_first_aid],
      ['A déjà participé au festival', [row.volunteer_deja_venu, row.volunteer_deja_venu_detail].filter(Boolean).join(' : ')],
      ['Autres festivals', row.volunteer_other_festivals], ['Permis B', row.volunteer_license], ['Véhicule personnel', row.volunteer_vehicle]
    ]);

    docSection_(body, 'MOTIVATION ET COMPÉTENCES');

    docBodyText_(body, row.volunteer_motivation);

    docSpacer_(body, 6);

    docLinkLine_(body, 'Ouvrir le dossier Administratif', folder.getUrl());
    if (row.media_folder) docLinkLine_(body, 'Ouvrir le dossier Médias', row.media_folder);

    docFeuilles_(body);
    doc.saveAndClose();

    if (result.isNew) DriveApp.getFileById(doc.getId()).moveTo(folder);

    exporterFichePdf_(doc.getId(), folder);   // copie PDF à côté du Doc

    return doc.getUrl();

  } catch (error) {

    LAST_DOC_ERROR = error.message;

    console.log('Fiche bénévole non créée : ' + error.message);

    return '';

  }

}



function createSummary_(folder, row, assets, book, tab) {

  try {

    assets = assets || findPhotos_(folder);

    if (!assets.featured) throw new Error('Photo principale introuvable dans le dossier.');

    const title = row.category + ' - ' + row.name;

    const result = existingDoc_(folder, title, title + ' - ' + FESTIVAL);

    const doc = result.doc, body = doc.getBody();

    docSetup_(body);



    const kicker = FESTIVAL.toUpperCase() + '  ·  DOSSIER FINAL' +
      (row.artist_type ? '  ·  ' + String(row.artist_type).toUpperCase() : '');
    docHero_(body, kicker, row.post_title || row.name, row.subtitle, row.category);

    docFeatured_(body, assets.featured);

    docSpacer_(body, 6);

    docInfo_(body, [

      ['Contact', [row.first_name, row.last_name].filter(Boolean).join(' ')],

      ['Email', row.email],

      ['Téléphone', row.phone]

    ]);



    if (row.hebergement_artiste) { docSection_(body, 'HÉBERGEMENT', '#5B4BA3'); docTiles_(body, [['Hébergement', row.hebergement_artiste]]); }   // m2.54 (comme MJ) : en haut, juste après le contact

    docSection_(body, 'INFORMATIONS SEO / RÉFÉRENCEMENT', DOC_COLORS.teal);

    docInfo_(body, [

      ['Mot-clé principal', row.category === 'Artiste' ? row.name : row.title_pro || row.name],

      ['Mot-clé secondaire', row.artist_type],

      ['Titre SEO', row.seo_title],

      ['Slug', row.slug],

      ['Méta description', row.post_excerpt],

      ['Texte alternatif de la photo principale', row.alt_text || row.name + ' au ' + FESTIVAL]

    ]);



    docSection_(body, 'PRÉSENTATION');

    docBodyText_(body, row.post_content);

    if (row.bio) {

      docSection_(body, 'BIO');

      docBodyText_(body, row.bio);

    }



    for (let i = 1; i <= 8; i++) {

      if (!row['member_' + i + '_name']) continue;

      if (i === 1 || !row['member_' + (i - 1) + '_name']) docSection_(body, 'PERSONNES');

      docPersonCard_(body, i, row['member_' + i + '_name'], row['member_' + i + '_bio'], assets.portraits[i - 1]);

    }



    if (assets.gallery.length) {

      docSection_(body, 'GALERIE');

      docGallery_(body, assets.gallery.slice(0, 6));

    }



    const links = [['Instagram', 'instagram'], ['Facebook', 'facebook'], ['Site web', 'website'], ['Autre lien', 'other_link'], ['Vidéo', 'video_url']]

      .filter(pair => row[pair[1]]);

    if (links.length) {

      docSection_(body, 'LIENS');

      links.forEach(pair => docLinkLine_(body, pair[0], row[pair[1]]));

    }



    const techKeys = ['duration', 'people_on_stage', 'sound_connections', 'musiciens_volants', 'workshop_duration', 'workshop_capacity',

      'workshop_audio', 'workshop_electricity', 'workshop_kw', 'stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw', 'other_needs'];

    const techRows = techKeys

      .map(key => [COLUMNS.find(item => item.key === key).label, row[key]])

      .filter(pair => String(pair[1] == null ? '' : pair[1]).trim() !== '');

    const pdf = filesIn_(folder).find(file => file.getName() === 'fiche-technique.pdf' || /^Fiche technique - .*\.pdf$/.test(file.getName()));   // m2.22 : nouveau nom

    if (techRows.length || pdf) {

      docSection_(body, 'BESOINS TECHNIQUES', '#9A6B2F');
      docTiles_(body, techRows);

      if (pdf) {

        docSpacer_(body, 4);

        docLinkLine_(body, 'Fiche technique PDF', pdf.getUrl());

      }

    }



    docSection_(body, 'LIENS DU DOSSIER');

    const categorySheet = book.getSheetByName(tab);

    const reference = columnsFor_(tab).findIndex(column => column.key === 'submission_id') + 1;

    const rows = categorySheet.getLastRow() > 1 ? categorySheet.getRange(2, reference, categorySheet.getLastRow() - 1, 1).getValues() : [];

    const rowNumber = rows.findIndex(values => values[0] === row.submission_id) + 2;

    if (rowNumber > 1) docLinkLine_(body, 'Ouvrir la ligne du Google Sheet', book.getUrl() + '#gid=' + categorySheet.getSheetId() + '&range=A' + rowNumber);

    docLinkLine_(body, 'Ouvrir le dossier Drive', folder.getUrl());

    if (row.timestamp) docBodyText_(body, 'Reçu le ' + row.timestamp);

    docFeuilles_(body);
    doc.saveAndClose();

    if (result.isNew) DriveApp.getFileById(doc.getId()).moveTo(folder);

    exporterFichePdf_(doc.getId(), folder);   // copie PDF à côté du Doc

    return doc.getUrl();

  } catch (error) {

    LAST_DOC_ERROR = error.message;

    console.log('Fiche de présentation non créée : ' + error.message);

    return '';

  }

}



function clean_(value) {

  return (value == null ? '' : String(value)).trim().replace(/[\u2013\u2014]/g, '-');

}



function roleByCategory_(category) {

  const roles = {

    'Atelier': 'atelier', 'Bien-être': 'bien-etre', 'Artisan': 'stand artisan',

    "Services": "les services", 'Restauration': 'stand'

  };

  return roles[category] || 'participant';

}



function slug_(value) {

  return clean_(value)

    .toLowerCase()

    .normalize('NFD')

    .replace(/[\u0300-\u036f]/g, '')

    .replace(/[^a-z0-9]+/g, '-')

    .replace(/^-+|-+$/g, '')

    .substring(0, 70)

    .replace(/-+$/, '');

}



function timestamp_() {

  return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm');

}



function json_(value) {

  return ContentService.createTextOutput(JSON.stringify(value))

    .setMimeType(ContentService.MimeType.JSON);

}



// =====================================================================

// 09. NOUVEL ENVOI OU NOUVELLE TENTATIVE ?

// Réutilise la référence pour éviter les doublons après une coupure réseau.

// =====================================================================

function existingRow_(book, tab, id) {

  if (!tab || !id) return null;

  const sheet = book.getSheetByName(tab);

  if (!sheet || sheet.getLastRow() < 2) return null;



  const rows = sheet.getDataRange().getValues();

  const columns = columnsFor_(tab);

  const reference = rows[0].indexOf('Référence d’inscription');

  if (reference < 0) return null;



  const found = rows.slice(1).find(row => row[reference] === id);

  if (!found) return null;



  const result = {};

  columns.forEach(column => {

    const index = rows[0].indexOf(column.label);

    if (index >= 0) result[column.key] = found[index];

  });

  return result;

}



// =====================================================================

// 10. INITIALISATION : à exécuter une fois depuis l’éditeur Apps Script

// Crée les onglets, conserve les lignes et répare les dossiers bénévoles manquants.

// =====================================================================

function initialiser2027() {

  const book = classeur_();

  racineEdition_().getName();



  ['Toutes les inscriptions'].concat(Object.values(TABS)).forEach(tab => {

    const sheet = ensureSheet_(book, tab);

    styleSheet_(sheet, columnsFor_(tab), tab);

    const referenceColumn = columnsFor_(tab).findIndex(column => column.key === 'submission_id') + 1;

    if (referenceColumn) sheet.hideColumns(referenceColumn);

    ['first_name_2', 'last_name_2'].forEach(key => {

      const legacyColumn = columnsFor_(tab).findIndex(column => column.key === key) + 1;

      if (legacyColumn) sheet.hideColumns(legacyColumn);

    });

  });

  reparerDossiersBenevoles_(book);

  reconstruireFichesExistantes_(book);

  console.log(FESTIVAL + ' prêt : ' + book.getUrl());

}



// Refait le Google Doc d'une seule ligne (participant ou bénévole) et met à jour son lien dans le Sheet. Retourne l'adresse du document, ou '' si le document n'a pas pu être créé.
function reconstruireUneFiche_(book, tab, row) {
  const folder = folderFromUrl_(row.drive_folder);
  const url = tab === 'Bénévoles'
    ? createVolunteerSummary_(folder, row, findVolunteerPortraitId_(folder))
    : createSummary_(folder, row, findPhotos_(folder), book, tab);
  if (tab !== 'Bénévoles') { const medias = dossierMediasDe_(folder); if (medias.getId() !== folder.getId()) createFicheMedia_(medias, row, findPhotos_(folder)); }   // m2.5
  if (tab === 'Artistes' || tab === 'Ateliers') {   // m2.54 : la fiche technique créée dans le formulaire suit aussi (même lien)
    try { const ftr = refaireFicheTechnique_(row); if (ftr.fait && ftr.url && ftr.url !== String(row.technical_sheet || '')) updateExisting_(book, tab, { submission_id: row.submission_id, technical_sheet: ftr.url }); } catch (e) { console.log('Fiche technique non refaite : ' + e.message); }
  }
  if (!url) return '';
  updateExisting_(book, tab, { submission_id: row.submission_id, document_url: url });
  updateExisting_(book, 'Toutes les inscriptions', { submission_id: row.submission_id, document_url: url });
  return url;
}

function reconstruireFichesExistantes_(book) {
  let repaired = 0, missing = 0;
  Object.values(TABS).forEach(tab => {
    const sheet = book.getSheetByName(tab);
    if (!sheet || sheet.getLastRow() < 2) return;
    const columns = columnsFor_(tab);
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, columns.length).getValues();
    values.forEach(cells => {
      const row = {};
      columns.forEach((column, index) => row[column.key] = cells[index]);
      if (!row.submission_id || !row.drive_folder) return;
      try {
        const url = reconstruireUneFiche_(book, tab, row);
        if (!url) { missing++; return; }
        repaired++;
      } catch (error) {
        missing++;
        console.log('Fiche non reconstruite (' + row.name + ') : ' + error.message);
      }
    });
  });
  console.log('Fiches reconstruites : ' + repaired + ' ; à vérifier : ' + missing + '.');
}

function reparerDossiersBenevoles_(book) {

  const sheet = ensureSheet_(book, 'Bénévoles');

  if (sheet.getLastRow() < 2) return;

  const columns = columnsFor_('Bénévoles');

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, columns.length).getValues();

  const root = racineEdition_();

  let repaired = 0;

  data.forEach(values => {

    const row = {};

    columns.forEach((column, index) => row[column.key] = values[index]);

    if (!row.submission_id || !row.name || !row.email || row.drive_folder) return;

    const folder = categoryFolder_(root, 'Bénévole').createFolder(folderName_('Bénévole', row.name));

    row.drive_folder = folder.getUrl();

    row.document_url = createVolunteerSummary_(folder, row, null);

    updateExisting_(book, 'Bénévoles', { submission_id: row.submission_id, drive_folder: row.drive_folder, document_url: row.document_url });

    updateExisting_(book, 'Toutes les inscriptions', { submission_id: row.submission_id, drive_folder: row.drive_folder, document_url: row.document_url });

    repaired++;

  });

  if (repaired) console.log(repaired + ' dossier(s) bénévole(s) ajoutés. Les portraits non reçus doivent être envoyés de nouveau.');

}