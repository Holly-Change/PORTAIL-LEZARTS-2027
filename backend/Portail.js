/**
 * PORTAIL FESTIVAL : réglages, suivi des candidatures et emails
 *
 * Fichier à AJOUTER au projet Apps Script, à côté de Code.gs (Fichier > Nouveau > Script).
 *
 * INSTALLATION
 * 1. Coller ce code dans un nouveau fichier nommé Portail.
 * 2. Exécuter installerPortail() une fois et accepter les autorisations.
 * 3. Ouvrir le Sheet : 5 onglets sont créés (Réglages, Pôles, Suivi, Textes emails, Journal emails).
 * 4. Remplir Réglages et Pôles. Les emails restent en mode TEST tant que mode_envoi n'est pas REEL.
 *
 * FONCTIONNEMENT
 * - Dans l'onglet Suivi, changer un statut avec la liste déroulante PRÉPARE l'email (statut « À envoyer »).
 * - Rien ne part avant que la case « Envoyer l'email » de la ligne soit cochée (ou Portail > Envoyer les emails prêts).
 * - Changé d'avis ? Changer le statut à nouveau remplace l'email prêt, ou Portail > Annuler les emails prêts.
 * - Un email n'est jamais prêt s'il reste une information à compléter : l'erreur est écrite dans le Journal.
 * - Confirmé est refusé si la sélection, le dossier final ou le paiement ne sont pas en règle.
 * - Plus tard, l'interface organisateurs appellera les mêmes fonctions (changerStatut_).
 */

// =====================================================================
// 01. STRUCTURE DES ONGLETS
// =====================================================================
const P_TABS = { REGLAGES: 'Réglages', POLES: 'Pôles', SUIVI: 'Suivi', TEXTES: 'Textes emails', JOURNAL: 'Journal emails', CANDIDATURES: 'Candidatures', CONTRATS: 'Contrats à envoyer', TEXTES_POLE: 'Textes par pôle', LIENS: 'Liens dossier final', IBAN: 'Coordonnées bancaires' };

const COL_ENVOYER = "Envoyer l'email";
const SUIVI_HEADERS = ['id', 'Pôle', 'Projet', 'Formule', 'Prénom', 'Nom', 'Email', 'Sélection', 'Dossier final', 'Paiement', 'Confirmation', 'Dernier email', COL_ENVOYER, 'Alerte', 'Date du dernier email', 'Notes', 'Origine'];
// Pôles qui paient (décision de l'équipe). « Autre » est laissé vide : à confirmer.
const PAYANT_DEFAUT = { 'Artiste': 'NON', 'Atelier': 'NON', 'Bien-être': 'OUI', 'Artisan': 'OUI', "Services": 'OUI', 'Restauration': 'OUI' };
const POLES_HEADERS = ['Pôle', 'Ouvert', 'Payant', 'Montant', 'Montant duo', 'Lien HelloAsso', 'Référent', 'Email référent', 'Conditions (texte complet)', 'Description courte', 'Message si fermé', 'À préparer', 'Montant (option 2)', 'Lien HelloAsso (option 2)', 'Ouverture', 'Fermeture', 'Afficher le contact', 'Lien WhatsApp', 'Affiché', 'Nom affiché', 'Invité', 'Jours pour changer l’invité', 'Mode de paiement', 'Infos virement', 'Téléphone référent', 'Liste dorée', 'Liste noire', 'Conditions (anglais)', 'À préparer (anglais)', 'Email de réponse'];   // m2.54 ; m2.68 : Email de réponse
// Modèle : pôles cachés au départ (on les montre dans Réglages, pôle, « Affiché »).
let POLES_CACHES_AU_DEPART = ['Services'];
// Une ligne par pôle, avec exactement autant de cases que de colonnes (Google Sheets refuse des lignes plus courtes que la plage).
function lignesPolesDefaut_() {
  return CATEGORIES.map(function (c) {
    const ligne = [c, 'OUI', PAYANT_DEFAUT[c] || ''];
    while (ligne.length < POLES_HEADERS.length) ligne.push('');
    if (POLES_CACHES_AU_DEPART.indexOf(c) >= 0) ligne[POLES_HEADERS.indexOf('Affiché')] = 'NON';   // modèle : ces pôles sont cachés au départ
    return ligne;
  });
}
const JOURNAL_HEADERS = ['Date', 'id', 'Projet', 'Email du participant', 'Email', 'Mode', 'Statut', 'Détail', 'Contenu envoyé'];
// Ce qui est vraiment parti (objet + texte), gardé pour que toute l'équipe puisse le relire depuis la fiche.
// q : le compte du Portail qui a appuyé sur Envoyer (vide pour les envois automatiques). g : nombre de personnes d'un email groupé.
let EXPEDITEUR_PORTAIL = '';
function contenuJournal_(objet, texte, groupe) {
  const c = { o: objetJournal_(objet), t: String(texte || '').slice(0, 20000) };   // l'objet sans le préfixe [TEST pour ...]
  if (EXPEDITEUR_PORTAIL) c.q = String(EXPEDITEUR_PORTAIL).slice(0, 80);
  if (groupe > 1) c.g = Math.min(Number(groupe) || 0, 9999);
  return JSON.stringify(c);
}

const SUIVI_LISTES = {
  'Formule': ['Individuel', 'Duo'],
  'Sélection': ['À étudier', 'Accepté', "Liste d'attente", 'Refusé', 'Confirmé', 'Désistement'],   // Confirmé et Désistement : surtout pour les bénévoles (aucun email n'y est rattaché)
  'Dossier final': ['Non reçu', 'Reçu', 'À compléter', 'Validé'],
  'Paiement': ['Non concerné', 'À vérifier', 'Vérifié'],
  'Confirmation': ['En attente', 'Confirmé']
};

// Quel statut déclenche quel email (clés de l'onglet Textes emails)
// Les bénévoles ont une ligne dans Suivi, comme les candidatures, avec ce nom à la place du pôle.
const POLE_BENEVOLE = 'Bénévole';

const EMAIL_PAR_STATUT = {
  'Sélection': { 'Accepté': 'acceptee', "Liste d'attente": 'attente', 'Refusé': 'refusee' },
  'Dossier final': { 'Reçu': 'final_recu' },
  'Confirmation': { 'Confirmé': 'confirmee' }
};

const REGLAGES_DEFAUT = [
  ['premier_jour', '', 'Premier jour du festival (AAAA-MM-JJ) : les jours proposés dans le Planning.'],
  ['dernier_jour', '', 'Dernier jour du festival (AAAA-MM-JJ).'],
  ['formulaires_publics', 'OUI', 'OUI ou NON. NON : pas de formulaire de candidature ni de bénévoles en ligne, l’équipe ajoute les personnes elle-même. Rien n’est supprimé.'],   // m2.33
  ['candidatures_ouvertes', 'OUI', 'OUI ou NON. NON affiche « fermé » à la place du formulaire de candidature.'],
  ['formulaire_final_ouvert', 'OUI', 'OUI ou NON, pour le formulaire final.'],
  ['benevoles_ouverts', 'OUI', 'OUI ou NON, pour le formulaire bénévoles.'],
  ['mode_envoi', 'TEST', 'TEST : tous les emails vont à email_test. REEL : envoi aux participants.'],
  ['email_test', '', 'Adresse qui reçoit les emails en mode TEST. Vide : le compte propriétaire du script.'],
  ['mot_de_passe_equipe', '', "Mot de passe de l'espace équipe. Vide : l'espace est fermé. Le changer déconnecte tout le monde."],
  ['logo_portail', '', "Logo du Portail Festival : nom d'un fichier du dépôt (ex. logo.png) ou adresse https complète."],
  ['image_accueil', '', "Grande image de l'accueil du Portail Festival : nom d'un fichier du dépôt (ex. accueil.jpg) ou adresse https complète."],
  ['lien_portail', '', "Adresse du Portail Festival, mise dans l'email récap de 8h."],
  ['recap_actif', 'OUI', "OUI ou NON. Email récap du matin pour chaque référente : rien n'est envoyé s'il n'y a pas de nouvelle candidature dans son pôle."],
  ['email_benevoles', '', "Facultatif : adresse qui reçoit les réponses des bénévoles (réponse à un email bénévole)."],
  ['code_partage_actif', 'OUI', "OUI : le code partagé du dossier final reste accepté, en plus du lien personnel. NON : seul le lien personnel reçu par email ouvre le dossier final."],
  ['contrat_obligatoire', 'OUI', "OUI : chaque personne doit déposer son contrat signé dans le formulaire final. NON : le dépôt devient facultatif."],
  ['nom_expediteur', '', 'Nom affiché comme expéditeur.'],
  ['edition', '', 'Nom de l\'édition, utilisé dans les emails.'],
  ['lien_formulaire_final', '', 'Adresse de la page du formulaire final.'],
  ['lien_faq', '', 'Page FAQ.'],
  ['entraide_ouverte', 'NON', 'm2.53 : OUI = la page publique Entraide (covoiturage, logement partagé) est ouverte aux festivaliers.'],
  ['entraide_couleurs', 'festival', 'm2.53 / m2.69 : couleurs de la page Entraide : festival (les couleurs de l’Habillage du Portail, par défaut) ou boheme (terracotta, rose, moutarde).'],
  ['entraide_lieu', '', 'm2.69 : le lieu du festival pour l’Entraide (ex. « Fanlac, Dordogne ») : les trajets s’écrivent « Poitiers → Fanlac ». Vide : le nom du festival.'],
  ['entraide_texte', '', 'm2.53 : texte d’accueil de la page Entraide (facultatif).'],
  ['passerelle_sheet', '', 'm2.46 : facultatif. Lien du Sheet d’un autre festival (partagé en lecture seule avec ce compte) pour reprendre ses personnes et leurs dossiers.'],
  ['passerelle_nom', '', 'm2.46 : le nom de cet autre festival, tel qu’il s’affiche aux participants.'],
  ['lien_infos_pratiques', '', 'Page Infos pratiques.'],
  ['emails_de_test', '', 'Adresses que tu peux utiliser autant de fois que tu veux pour tes essais, sans avertissement de doublon ni limite (une par ligne ou séparées par des virgules). Ton adresse de test, celles des référentes et des comptes sont déjà libres.'],
  ['iban_obligatoire', 'OUI', 'OUI : l\'IBAN est obligatoire pour les artistes et les Workshops (le versement se fait par virement). NON : il redevient facultatif.'],
  ['lien_whatsapp_benevoles', '', 'Facultatif : le groupe WhatsApp des bénévoles. La ligne apparaît dans l\'email de bienvenue des bénévoles, et disparaît si elle est vide.'],
  ['lien_whatsapp', '', 'Facultatif : la ligne est retirée de l\'email si vide (chaque pôle peut avoir son propre lien).'],
  ['repas_actif', 'NON', 'Repas (m2.64) : OUI ajoute « Tes repas au festival » dans l’accueil du dossier final (cases par jour) et l’écran « Repas » pour la cuisine.'],
  ['repas_liste', 'Petit-déjeuner\nDéjeuner\nDîner', 'Repas (m2.64) : les repas proposés chaque jour, un par ligne.'],
  ['repas_regimes', 'Classique\nVégétarien\nVegan\nSans gluten', 'Repas (m2.64) : les régimes proposés, un par ligne.'],
  ['repas_jours_avant', '0', 'Repas (m2.64) : nombre de jours de repas AVANT le premier jour du festival (ex. 1 pour l’installation).'],
  ['demo_publique', 'NON', 'Démo en ligne seulement (m2.64) : OUI montre « Entrer dans la démo » sur la page de connexion du Portail (sans mot de passe, réglages verrouillés). Ne marche qu’en mode TEST. Jamais OUI chez un client.'],
  ['contacts_utiles', '', 'Facultatif (m2.54) : qui contacter pour quoi, une ligne par contact (ex. « Technique : Fab, fab@exemple.fr, 06 00 00 00 00 »). Affiché tout en haut des formulaires et du lien personnel.'],
  ['invite_jours_avant', '10', "Nombre de jours avant le premier jour du festival jusqu'auquel les personnes peuvent, avec leur lien, changer leur invité, leur accueil, leurs textes et leurs photos (10 par défaut). Chaque pôle peut avoir le sien (Réglages, pôle)."],
  ['contact_fab', '', 'Contact technique (artistes et ateliers), montré seulement dans le dossier final.'],
  ['contact_eric', '', 'Contact sur place pour les artistes, montré seulement dans le dossier final.'],
  ['date_reponses', '', 'Exemple : 10 janvier.'],
  ['date_limite_dossier', '', 'Date indicative.'],
  ['ligne_festival', '', 'm2.15 : une ligne sous le logo du formulaire public (ex. « 12 au 15 juillet 2027 · Ton village · Ton association »). Vide : rien.'],
  ['relance_dossier_active', 'NON', "m2.15 : OUI = un rappel automatique aux personnes acceptées dont le dossier final n'est pas reçu, X jours avant la date limite. Éteint au départ."],
  ['relance_dossier_jours', '7', 'm2.15 : combien de jours avant la date limite du dossier final part le rappel (7 par défaut).'],
  ['rappel_benevoles_actif', 'NON', 'm2.15 : OUI = la veille de leur créneau, chaque bénévole reçoit un rappel (jour, heure, lieu, contact). Éteint au départ.'],
  ['texte_donnees', '', "Texte affiché en entier avant la case d'acceptation sur l'utilisation des données personnelles."],
  ['message_ferme_candidatures', '', 'Message montré au public quand les candidatures sont fermées. Vide : message habituel.'],
  ['message_ferme_formulaire_final', '', 'Message montré au public quand le dossier final est fermé. Vide : message habituel.'],
  ['message_ferme_benevoles', '', 'Message montré au public quand les bénévoles sont fermés. Vide : message habituel.'],
  ['liste_doree', '', 'Liste dorée (globale) : une personne par ligne (nom, email et/ou téléphone). Une étoile dorée apparaît à côté de leur nom.'],
  ['liste_noire', '', 'Liste noire (globale) : une personne par ligne (nom, email et/ou téléphone). Carré noir à côté de son nom ; tout formulaire qu’elle envoie est mis sur « Refusé », email de refus préparé (pas envoyé tout seul).'],
  ['lien_dossier_images', '', "Adresse (https) du dossier Drive des visuels du festival : un bouton « Dossier images » apparaît dans le menu du Portail."],
  ['postes_benevoles', "Accueil : accueillir les participants et remettre les bracelets.\nInstallation et rangement : monter et démonter les espaces, la signalétique.\nBar et restauration : préparer et servir, ranger et nettoyer.\nPropreté et tri : veiller à la propreté du site et au tri des déchets.\nPoint info : répondre aux questions et orienter les participants.\nRenfort : venir en aide sur n'importe quel poste.", "Postes bénévoles du formulaire : un poste par ligne, « NOM : description ». Les bénévoles en choisissent deux."],
  ['types_artistes', "Concert\nDanse\nSpectacle\nCercle de chants\nDJ", "Types de proposition pour le pôle Artiste : un par ligne."],
  ['musiciens_volants', '', "Facultatif : musiciens qui accompagnent les artistes, un par ligne (« Prénom : instrument »). Vide : la question n'apparaît pas."],
  ['atelier_type2_actif', 'NON', "OUI : les Workshops ont un 2e type d'atelier (ex. immersions), choisi dans « Ajouter une personne », avec ses propres questions au dossier final."],
  ['atelier_type1_nom', 'Découverte', "Nom du type d'atelier habituel (quand un 2e type existe)."],
  ['atelier_type2_nom', 'Immersion', "Nom du 2e type d'atelier."],
  ['atelier_type1_detail', '', "Facultatif (m2.56) : précision du type habituel, montrée dans le formulaire de candidature (ex. « le matin, 2 h »)."],
  ['atelier_type2_detail', '', "Facultatif (m2.56) : précision du 2e type, montrée dans le formulaire de candidature (ex. « 3 après-midi : jeudi, vendredi et samedi, 2 h par jour »)."],
  ['atelier_type2_questions', "Description détaillée de l'immersion\nProgression sur les 3 jours", "Questions du dossier final pour le 2e type d'atelier, une par ligne (obligatoires)."],
  ['hebergement_artistes', '', "Facultatif : les choix d'hébergement proposés aux artistes dans le dossier final, un par ligne. Vide : la question n'apparaît pas."],
  ['demarrage_fait', '', "Mise en route : les étapes déjà faites (rempli par le Portail)."],
  ['jours_chantier', '', "Journées chantier avant ou après le festival (montage, déco, toilettes, rangement) : dates AAAA-MM-JJ séparées par des virgules. Elles sont proposées aux bénévoles dans le formulaire (module « Journées chantier »)."],
  ['presence_debut', '', "Premier jour de présence possible des bénévoles (installation comprise), AAAA-MM-JJ. Vide : premier jour du festival."],
  ['presence_fin', '', "Dernier jour de présence possible des bénévoles (rangement compris), AAAA-MM-JJ. Vide : dernier jour du festival."],
  ['infos_benevoles', '', "Infos montrées en haut du formulaire bénévoles (engagement, ce qui est offert, dates de présence). Une idée par ligne. Vide : rien ne s'affiche."],
  // ---- Habillage (Administration seulement) : 3 couleurs, les nuances sont calculées toutes seules. Vide : couleurs du Portail Festival.
  ['couleur_principale', '', 'Habillage : couleur principale (#RRGGBB). Titres, boutons, liens des emails. Vide : violet du Portail.'],
  ['couleur_secondaire', '', 'Habillage : couleur secondaire (#RRGGBB). Fonds doux, menu. Vide : turquoise du Portail.'],
  ['couleur_accent', '', 'Habillage : couleur d\'accent (#RRGGBB). Petits détails, pastilles. Vide : or du Portail.'],
  ['nom_app', '', "Habillage : nom court de l'application installée et de l'écran de démarrage. Vide : le nom de l'édition."],
  ['icone_fond', '#FFFFFF', "Habillage : fond de l'icône (#FFFFFF, #000000, transparent ou principale). Se règle dans la Mise en route, Habillage."],
  ['icone_app', '', "Habillage : icône de l'application installée (téléphone, ordinateur). Se règle dans la Mise en route, Habillage : ne pas écrire ici."],
  ['logo_dans_emails', 'OUI', "OUI : le logo du festival (réglage logo_portail) apparaît en haut des emails. NON : pas de logo."]
];

// Messages montrés au public quand quelque chose est fermé (clairs, pour éviter les questions).
const MESSAGES_FERME_DEFAUT = {
  candidatures: 'Les candidatures sont fermées pour cette édition. Merci pour ton intérêt !',
  formulaire_final: 'Le dossier final est fermé pour le moment.',
  benevoles: 'Les candidatures de bénévoles sont fermées pour cette édition. Merci pour ton élan !'
};
const MESSAGE_POLE_FERME_DEFAUT = 'Les candidatures pour le pôle {pole} sont fermées pour cette édition. Merci pour ton intérêt !';
// Ligne courte sous chaque pôle sur la première page du formulaire (modifiable dans les Réglages du Portail).
const POLE_DESCRIPTION_DEFAUT = {
  'Artiste': 'Musique, chant, spectacle, DJ',
  'Atelier': 'Un atelier à animer',
  'Bien-être': 'Soins, massages, pratiques de bien-être',
  'Artisan': 'Créations à vendre sur un stand',
  "Services": '',
  'Restauration': 'Nourriture et boissons, food truck ou stand',
  'Autre': 'Ton projet ne rentre dans aucune case'
};
function messageFerme_(cle, reglages) {
  const r = reglages || lireReglages_();
  const perso = String(r['message_ferme_' + cle] || '').trim();
  if (cle !== 'formulaire_final' && sansFormulaires_(r)) return 'Pas d’inscription en ligne pour ce festival : l’équipe contacte directement les personnes.';   // m2.33
  const f = fenetreFermee_(r[cle + '_debut'], r[cle + '_fin']);
  if (String(r[cle + (cle === 'benevoles' ? '_ouverts' : (cle === 'candidatures' ? '_ouvertes' : '_ouvert'))] || 'OUI').trim().toUpperCase() !== 'NON') {
    if (f === 'pas_encore') return (cle === 'benevoles' ? 'Les candidatures bénévoles ouvrent le ' : (cle === 'formulaire_final' ? 'Le dossier final ouvre le ' : 'Les candidatures ouvrent le ')) + dateFr_(dateIso_(r[cle + '_debut'])) + '.';
    if (f === 'termine') return cle === 'formulaire_final' ? 'Le dossier final est terminé.' : 'Les candidatures sont terminées.';
  }
  return perso || MESSAGES_FERME_DEFAUT[cle];
}
function messagePoleFerme_(nom, p) {
  const raison = raisonFermeturePole_(p || {});
  if (raison === 'pas_encore') return 'Les candidatures du pôle ' + nomAffiche_(nom) + ' ouvrent le ' + dateFr_(dateIso_(p.ouverture)) + '.';
  if (raison === 'termine') return 'Les candidatures du pôle ' + nomAffiche_(nom) + ' sont terminées.';
  const perso = String((p && p.message_ferme) || '').trim();
  return (perso || MESSAGE_POLE_FERME_DEFAUT).replace(/\{pole\}/g, nomAffiche_(nom));
}
function descriptionPole_(nom, p) {
  const perso = String((p && p.description) || '').trim();
  return perso || POLE_DESCRIPTION_DEFAUT[nom] || '';
}

const TEXTES_DEFAUT = [
  ['recue', '{edition} • Nous avons bien reçu ta candidature 💌',
    "Bonjour {prenom},\n\n**Nous avons bien reçu ta candidature !** 💌\nMerci pour ta proposition « {projet} » dans le pôle {pole}.\n\nL'équipe va l'étudier. Les réponses sont prévues à partir du **{date_reponses}**.\nCet accusé de réception ne confirme pas encore ta participation.\n\nConditions et réponses aux questions fréquentes : [Ouvrir la FAQ]({lien_faq})\n\nÀ bientôt, 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['acceptee', '{edition} • Ta candidature est retenue ! 🎉',
    "Bonjour {prenom},\n\n§candidate **Ta candidature est retenue !** 🎉\n§candidate Ta proposition « {projet} » est acceptée dans le pôle {pole}.\n§invitee **Ta place est confirmée !** 🎉\n§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n§facultatif **Intervention(s) retenue(s) :** {interventions_retenues}\n\n**En {nb_etapes} étapes :**\n§payant 1. Prépare tes documents (la liste est juste en dessous).\n§payant 2. Règle ta participation.\n§payant 3. Ouvre ton dossier et remplis-le avant le {date_limite}.\n§gratuit 1. Prépare tes documents (la liste est juste en dessous).\n§gratuit 2. Ouvre ton dossier et remplis-le avant le {date_limite}.\n\n**📋 À PRÉPARER AVANT D'OUVRIR TON DOSSIER**\n{a_preparer}\n§contrat Ton contrat personnel est joint à cet email : lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n§contrat §autres Dépose-le ensuite signé dans ton dossier.\n§contrat §artiste Tu peux aussi le renvoyer signé par email à {contact_referent}.\n\n§payant **💳 RÈGLE TA PARTICIPATION : {montant}**\n§payant §lienpaiement [Payer mon forfait]({lien_hello_asso})\n§payant §virement Par virement bancaire : {infos_virement}\n§payant Garde ta confirmation de paiement (capture d'écran ou PDF) : elle te sera demandée dans ton dossier.\n\n**📝 OUVRE TON DOSSIER**\n[Ouvrir mon dossier]({lien_final})\n⏰ Date limite de réception de ton dossier complet : **{date_limite}**. Besoin de plus de temps ? Contacte {contact_referent}.\n\nLes conditions : [Relire les conditions]({lien_faq})\n§payant Ta participation sera confirmée après vérification de ton dossier, de ton contrat signé et de ton paiement.\n§gratuit Ta participation sera confirmée après vérification de ton dossier et de ton contrat signé.\n\nÀ bientôt, 💛\n\nL'équipe {edition}"],
  ['attente', '{edition} • Ta candidature est en liste d\'attente ⏳',
    "Bonjour {prenom},\n\n**Ta candidature est en liste d'attente.** ⏳\nMerci pour ta proposition « {projet} ». Nous la plaçons pour le moment en liste d'attente pour le pôle {pole}.\n\nTa participation n'est pas encore confirmée.\nTu n'as rien à payer ni à compléter à ce stade.\nNous te contacterons si une place se libère.\n\nMerci pour ta patience 🌿\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['refusee', '{edition} • Réponse à ta candidature',
    "Bonjour {prenom},\n\nMerci d'avoir proposé « {projet} » pour le pôle {pole} et d'avoir pris le temps de préparer ta candidature.\n\n**Nous ne retenons pas ta proposition pour cette édition.**\n\nMerci pour ton intérêt pour le festival 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['final_recu', '{edition} • Ton dossier final est bien reçu ✅',
    "Bonjour {prenom},\n\n**Nous avons bien reçu ton dossier final !** ✅\nMerci, c'est reçu pour « {projet} ».\n\n§payant L'équipe va vérifier ton dossier, ton contrat signé et ton paiement.\n§gratuit L'équipe va vérifier ton dossier et ton contrat signé.\nTu recevras ensuite un email de confirmation.\n\nCet email confirme la réception du formulaire, pas encore la validation définitive de ta participation.\n\n§facultatif ✏️ Ton invité : tu peux l'ajouter ou le changer avec ce même lien personnel : [Modifier mon arrivée ou mon invité]({lien_modif_invite})\n§facultatif Dernier jour pour le faire : {limite_invite}.\n\nÀ bientôt, 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['confirmee', '{edition} • Ta participation est confirmée ! 🌈',
    "Bonjour {prenom},\n\n**Ta participation est confirmée !** 🌈\nTout est validé pour « {projet} » dans le pôle {pole}.\n\n**📍 TOUTES LES INFOS PRATIQUES**\nAdresse et accès, arrivée et installation, véhicules et stationnement, matériel, électricité, camping, démontage et contacts :\n[Voir les infos pratiques]({lien_infos_pratiques})\n\n§facultatif Groupe WhatsApp (facultatif) : [Rejoindre le groupe]({lien_whatsapp})\n\nAu plaisir de te retrouver au festival, 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['benevole_planning', '{edition} • Ton planning de bénévole 📅',
    "Bonjour {prenom},\n\n**Voici ton planning de bénévole** 📅\n\n{planning}\n\nRendez-vous 15 minutes avant chaque créneau.\n\n📎 Le fichier joint ajoute tous tes créneaux à ton agenda (téléphone ou ordinateur), avec un rappel une heure avant.\n§facultatif 👤 Ton planning, toujours à jour : [Voir mon planning]({lien_planning})\n§facultatif Groupe WhatsApp des bénévoles : [Rejoindre le groupe]({lien_whatsapp})\n§facultatif Un empêchement ? Écris-nous : {contact_benevoles}\n\nMerci pour ton énergie 💛\n\nL'équipe du {edition} 🌈"],
  ['benevole_recue', '{edition} • Merci pour ta candidature de bénévole 💛',
    "Bonjour {prenom},\n\n**Merci pour ta candidature de bénévole !** 💛\nNous l'avons bien reçue.\n\nL'équipe va la lire avec attention et te répondra bientôt.\nCet accusé de réception ne confirme pas encore ta place dans l'équipe.\n\nÀ très vite !\nL'équipe du {edition} 🌈"],
  ['benevole_acceptee', '{edition} • Bienvenue dans l\'équipe des bénévoles ! 🎉',
    "Bonjour {prenom},\n\n**Bienvenue dans l'équipe des bénévoles !** 🎉\nNous sommes ravis de t'accueillir parmi nous.\n\nTu recevras bientôt les informations pratiques pour ton arrivée et ton pôle.\n§facultatif Groupe WhatsApp des bénévoles : [Rejoindre le groupe]({lien_whatsapp})\n§facultatif ✍️ Quand tu as signé ton contrat de bénévolat, envoie-le ici : [Envoyer mon contrat signé]({lien_contrat_benevole})\nMerci pour ton énergie 💛\n\nL'équipe du {edition} 🌈"],
  ['benevole_attente', '{edition} • Ta candidature de bénévole est en liste d\'attente ⏳',
    "Bonjour {prenom},\n\n**Ta candidature de bénévole est en liste d'attente.** ⏳\nMerci pour ton envie de donner un coup de main. Pour le moment, nous n'avons pas de place à te proposer, mais nous gardons ta candidature précieusement.\n\nSi une place se libère, nous te contactons.\n\nL'équipe du {edition} 🌈"],
  ['benevole_refusee', '{edition} • Réponse à ta candidature de bénévole',
    "Bonjour {prenom},\n\nMerci d'avoir proposé ton aide pour le festival.\n\n**Nous ne pouvons pas te proposer de place dans l'équipe pour cette édition.**\n\nMerci pour ton élan et ta générosité 💛\n\nL'équipe du {edition} 🌈"],
  ['invitation_nouvelle_edition', '{edition} • Tu es invité·e à candidater à nouveau 💛',
    "Bonjour {prenom},\n\n**Tu es invité·e à candidater à nouveau !** 💛\nMerci d'avoir fait partie d'une édition précédente. Nous préparons {edition} et nous serions heureux de te retrouver.\n\n**Comment faire ?**\n1. Ouvre ta candidature : [Ouvrir ma candidature]({lien_invitation})\n2. Tes informations sont déjà remplies : vérifie-les.\n3. Complète le reste, puis envoie.\n\nTu reçois ce message parce que tu as accepté d'être recontacté·e pour les prochaines éditions. Pour ne plus en recevoir, réponds simplement à cet email avec le mot STOP.\n\nL'équipe du {edition} 🌈"],
  // m2.15 : les relances automatiques (éteintes au départ, réglées dans la Mise en route, tâche « Les emails »)
  ['relance_dossier', '{edition} • Ton dossier final nous manque encore 📎',
    "Bonjour {prenom},\n\nPetit rappel : **ton dossier final pour « {projet} » n'est pas encore arrivé.** 📎\nLa date limite est le **{date_limite}**.\n\nTu peux le remplir avec ton lien personnel :\n[Remplir mon dossier final]({lien_final})\n\nTu l'as envoyé il y a peu ? Alors c'est tout bon, ce message s'est croisé avec le tien.\n\nÀ très vite,\nL'équipe de {edition}"],
  // m2.73 : changement de pôle d'un participant : les réponses du nouveau pôle à compléter (email préparé, jamais envoyé seul)
  ['complement_pole', '{edition} • Ton dossier passe dans le pôle {pole} 📎',
    "Bonjour {prenom},\n\nTon dossier « {projet} » est maintenant dans le pôle **{pole}**.\n\nPour que tout soit prêt, il nous manque quelques réponses propres à ce pôle :\n{manquants}\n\n**Tu peux les ajouter avec ton lien personnel :**\n{lien_final}\n\nMerci et à bientôt,\nL'équipe du festival"],
  ['benevole_rappel', '{edition} • Rappel : ton créneau de demain 📅',
    "Bonjour {prenom},\n\n**Petit rappel pour demain** 📅\n\n{planning}\n\nRendez-vous 15 minutes avant le début.\nUn empêchement ? Écris vite à {contact_benevoles}.\n\nMerci, à demain !\nL'équipe de {edition}"],
  // m2.25 (comme MJ v3.102) : l'email du contrat bénévole est un texte modifiable ; le PDF du contrat est joint
  ['benevole_contrat', '{edition} • Ton contrat de bénévolat ✍️',
    "Bonjour {prenom},\n\nVoici ton contrat de bénévolat, en pièce jointe. Lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n\nQuand c'est signé, envoie-le ici (une photo ou un PDF suffit) :\n[Envoyer mon contrat signé]({lien_contrat_benevole})\n\nMerci pour ton énergie 💛\n\nL'équipe des bénévoles"],
  ['benevole_contrat_relance', '{edition} • Il manque ton contrat signé ✍️',
    "Bonjour {prenom},\n\nMerci encore de rejoindre l'équipe des bénévoles 💛\nIl nous manque ton contrat de bénévolat signé.\n\n[Envoyer mon contrat signé]({lien_contrat_benevole})\n\nC'est simple : une photo ou un PDF suffit.\n\nL'équipe du {edition} 🌈"],
];

// =====================================================================
// 02. INSTALLATION (à exécuter une fois)
// =====================================================================
function installerPortail() {
  try { ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL); } catch (e) { /* m2.20 : demande toutes les autorisations d'un coup (rien de décoché) */ }
  reinitialiserMemosExecution_();
  const classeur = classeur_();
  creerOnglet_(classeur, P_TABS.REGLAGES, ['Clé', 'Valeur', 'Explication'], REGLAGES_DEFAUT);
  creerOnglet_(classeur, P_TABS.POLES, POLES_HEADERS, lignesPolesDefaut_());
  preparerOuvertPoles_(classeur.getSheetByName(P_TABS.POLES));
  const suivi = creerOnglet_(classeur, P_TABS.SUIVI, SUIVI_HEADERS, []);
  creerOnglet_(classeur, P_TABS.TEXTES, ['Clé', 'Objet', 'Corps'], TEXTES_DEFAUT);
  completerTextes_(classeur.getSheetByName(P_TABS.TEXTES));
  cacheInvalider_();   // m2.32 : on écrit ici, le cache est vidé
  nettoyerTextesContrainte_(classeur.getSheetByName(P_TABS.TEXTES));
  ajouterContratAuxTextes_(classeur.getSheetByName(P_TABS.TEXTES));
  migrerAccepteeCourte_(classeur.getSheetByName(P_TABS.TEXTES));
  creerOnglet_(classeur, P_TABS.JOURNAL, JOURNAL_HEADERS, []);
  creerOnglet_(classeur, P_TABS.CANDIDATURES, CANDIDATURES_HEADERS, []);
  completerReglages_(classeur.getSheetByName(P_TABS.REGLAGES));
  try {
    installerDeclencheurRecap_();
  } catch (errDeclencheur) {
    // Le reste de l'installation continue : on le dit clairement plutôt que de s'arrêter.
    Logger.log("Récap de 8h : déclencheur non créé. " + errDeclencheur.message);
    try { SpreadsheetApp.getActive().toast("Le récap de 8h n'a pas pu être programmé : " + errDeclencheur.message, 'Portail', 30); } catch (errToast) { /* facultatif */ }
  }
  suivi.getRange(2, 1, 998, SUIVI_HEADERS.length).clearDataValidations();
  Object.keys(SUIVI_LISTES).forEach(function (nom) {
    const colonne = SUIVI_HEADERS.indexOf(nom) + 1;
    const regle = SpreadsheetApp.newDataValidation().requireValueInList(SUIVI_LISTES[nom], true).setAllowInvalid(false).build();
    suivi.getRange(2, colonne, 998, 1).setDataValidation(regle);
  });
  const colonneEnvoyer = SUIVI_HEADERS.indexOf(COL_ENVOYER) + 1;
  suivi.getRange(2, colonneEnvoyer, 998, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  try { installerRelances_(); } catch (errRel) { Logger.log('Déclencheur des relances non créé : ' + errRel); }   // m2.15
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'surSuiviModifie'; })) {
    ScriptApp.newTrigger('surSuiviModifie').forSpreadsheet(classeur).onEdit().create();
  }
  // m2.32 : garder le script « chaud » (toutes les 5 min), pour que la première ouverture du matin soit rapide
  try { if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'garderAuChaud'; })) ScriptApp.newTrigger('garderAuChaud').timeBased().everyMinutes(5).create(); } catch (errChaud) { Logger.log('Garder au chaud : ' + errChaud.message); }
  // Sauvegarde automatique chaque nuit (une seule fois : si le déclencheur existe, on n'y touche pas).
  try { if (!eqSauvegardeAutoActive_()) eqSauvegardeAutoRegler_(true); } catch (errSauv) { Logger.log('Sauvegarde automatique : ' + errSauv.message); }
  // Textes, tarifs, liens et référentes validés : appliqués une seule fois par version, sans clic (le bouton de Réglages reste pour plus tard).
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(cleProp_('valeurs_validees')) !== ENGAGEMENTS_VERSION) {
      memoVider_();
      const r = eqValeursValideesAppliquer_();
      if (r.ok) props.setProperty(cleProp_('valeurs_validees'), ENGAGEMENTS_VERSION);
    }
  } catch (errVal) { Logger.log('Valeurs validées : ' + errVal.message); }
  try {
    archiverConditions_();
    const r = lireReglages_();
    const lien = String(r.lien_formulaire_final || '').trim();
    if (!lien || /script\.google\.com/.test(lien)) eqEcrireReglage_('lien_formulaire_final', String(lireReglages_().lien_portail || '').replace(/equipe\.html.*$/, ''));   // l'adresse du script n'ouvre aucune page
    const limite = String(r.date_limite_dossier || '').trim();
    if (!limite || /décembre/i.test(limite)) eqEcrireReglage_('date_limite_dossier', '31 janvier 2027');   // les contrats disent 31 janvier 2027
  } catch (errLiens) { Logger.log('Liens et dates : ' + errLiens.message); }
  try {
    const props2 = PropertiesService.getScriptProperties();
    corrigerConditionsPoles_();
    semerTextesAtelier_();
    corrigerTextesEmails_();
    if (props2.getProperty(cleProp_('code_partage_coupe')) !== '1') {
      if (String(lireReglages_().code_partage_actif || 'OUI').trim().toUpperCase() !== 'NON') eqEcrireReglage_('code_partage_actif', 'NON');
      props2.setProperty(cleProp_('code_partage_coupe'), '1');
    }
  } catch (errCode) { Logger.log('Code partagé : ' + errCode.message); }
  SpreadsheetApp.flush();
}

const TEXTES_ATELIER_DEFAUT = [];   // Modèle : pas de textes propres à un pôle au départ.
// Les emails propres au pôle Atelier (vide dans le modèle) : un texte propre au pôle, écrit UNE fois, seulement quand le pôle n'en a pas encore. Ensuite c'est le texte du Sheet (onglet « Textes par pôle ») qui compte : il se modifie dans les Réglages.
function semerTextesAtelier_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('textes_atelier_v354')) === '1') return;
  const feuille = creerOnglet_(classeur_(), P_TABS.TEXTES_POLE, ['Pôle', 'Clé', 'Objet', 'Texte'], []);
  const existant = {};
  if (feuille.getLastRow() >= 2) feuille.getRange(2, 1, feuille.getLastRow() - 1, 2).getValues().forEach(function (l) { existant[String(l[0]).trim() + '|' + String(l[1]).trim()] = true; });
  TEXTES_ATELIER_DEFAUT.forEach(function (t) {
    if (existant['Atelier|' + t[0]]) return;
    feuille.getRange(feuille.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([['Atelier', t[0], t[1], t[2]]]);
  });
  props.setProperty(cleProp_('textes_atelier_v354'), '1'); memoVider_();
}
// « En 3 étapes » devient « En {nb_etapes} étapes » dans les textes d'acceptation déjà enregistrés (commun et par pôle), une seule fois.
function corrigerTextesEmails_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('textes_v354')) === '1') return;
  [[P_TABS.TEXTES, 0, 2], [P_TABS.TEXTES_POLE, 1, 3]].forEach(function (cfg) {
    const f = classeur_().getSheetByName(cfg[0]);
    if (!f || f.getLastRow() < 2) return;
    const lignes = f.getRange(2, 1, f.getLastRow() - 1, 4).getValues();
    lignes.forEach(function (l, i) {
      if (String(l[cfg[1]]).trim() !== 'acceptee' || String(l[cfg[2]]).indexOf('**En 3 étapes :**') < 0) return;
      f.getRange(i + 2, cfg[2] + 1).setNumberFormat('@').setValue(String(l[cfg[2]]).replace('**En 3 étapes :**', '**En {nb_etapes} étapes :**'));
    });
  });
  props.setProperty(cleProp_('textes_v354'), '1'); memoVider_();
}
// Les textes de conditions DÉJÀ dans le Sheet (appliqués avant) reçoivent les mêmes corrections que les textes validés, une seule fois.
// Chaque correction est une phrase précise : un texte écrit à la main ailleurs n'est pas touché. L'ancien texte est gardé dans l'onglet « Anciens textes de conditions ».
const ONGLET_ANCIENS_CONDITIONS = 'Anciens textes de conditions';
// Modèle : seule la correction générale est gardée (des « \n » visibles deviennent de vrais sauts de ligne).
function corrigerTexteConditions_(nom, texte) {
  return String(texte || '').replace(/\\n/g, '\n');
}
function corrigerConditionsPoles_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('conditions_v355')) === '1') return;
  const tous = lirePolesTous_(), classeur = classeur_();
  CATEGORIES.forEach(function (nom) {
    const p = tous[normaliserNom_(nom)];
    if (!p) return;
    const avant = String(p.conditions || '');
    if (!avant.trim()) return;
    const apres = corrigerTexteConditions_(nom, avant);
    if (apres === avant) return;
    let sauve = classeur.getSheetByName(ONGLET_ANCIENS_CONDITIONS);
    if (!sauve) { sauve = classeur.insertSheet(ONGLET_ANCIENS_CONDITIONS); sauve.appendRow(['Date', 'Pôle', 'Ancien texte']); }
    sauve.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), nom, avant.slice(0, 45000)]);
    try { eqEcrirePole_(nom, { conditions: apres }); } catch (err) { Logger.log('Conditions ' + nom + ' : ' + err.message); }
  });
  props.setProperty(cleProp_('conditions_v355'), '1');
}

// Remet les colonnes d'un onglet existant dans l'ordre attendu, sans perdre les valeurs.
// Si un titre de colonne est inconnu, l'onglet n'est pas touché.
function aligner_(feuille, entetes) {
  if (feuille.getLastRow() < 1) return;
  const largeur = Math.max(feuille.getLastColumn(), entetes.length);
  const donnees = feuille.getRange(1, 1, feuille.getLastRow(), largeur).getValues();
  const anciens = donnees[0].map(function (v) { return String(v).trim(); });
  const connus = anciens.filter(function (v) { return v !== ''; });
  if (!connus.length || !connus.every(function (v) { return entetes.indexOf(v) >= 0; })) return;
  if (entetes.every(function (v, i) { return anciens[i] === v; })) return;
  const neuf = donnees.map(function (ligne, r) {
    return entetes.map(function (titre) {
      if (r === 0) return titre;
      const k = anciens.indexOf(titre);
      return k >= 0 ? ligne[k] : '';
    });
  });
  feuille.getRange(1, 1, neuf.length, entetes.length).setValues(neuf);
}

function creerOnglet_(classeur, nom, entetes, lignes) {
  let feuille = classeur.getSheetByName(nom);
  if (!feuille) feuille = classeur.insertSheet(nom);
  if (feuille.getLastRow() < 1) {
    feuille.getRange(1, 1, 1, entetes.length).setValues([entetes]);
    if (lignes.length) feuille.getRange(2, 1, lignes.length, entetes.length).setValues(lignes);
  }
  aligner_(feuille, entetes);
  feuille.getRange(1, 1, 1, entetes.length).setFontWeight('bold').setBackground('#5044d0').setFontColor('#ffffff');
  feuille.setFrozenRows(1);
  if (nom === P_TABS.TEXTES) feuille.getRange(2, 3, 20, 1).setWrap(true);
  return feuille;
}

// Ajoute à l'onglet Réglages les lignes qui manquent (sans toucher aux valeurs existantes).
function completerReglages_(feuille) {
  if (!feuille) return;
  const existantes = feuille.getLastRow() >= 2 ? feuille.getRange(2, 1, feuille.getLastRow() - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  REGLAGES_DEFAUT.forEach(function (ligne) {
    if (existantes.indexOf(ligne[0]) < 0) feuille.appendRow(ligne);
  });
}

// =====================================================================
// 03. LECTURE DES RÉGLAGES
// =====================================================================
// Lit TOUS les pôles en une seule lecture du Sheet (rapide). lirePole_ reste pour un pôle isolé.
function lirePolesTous_() { return memoLire_('poles', lirePolesTousBrut_); }
function lirePolesTousBrut_() {
  const sortie = {};
  try {
    const feuille = classeur_().getSheetByName(P_TABS.POLES);
    if (!feuille || feuille.getLastRow() < 2) return sortie;
    const donnees = feuille.getRange(1, 1, feuille.getLastRow(), Math.max(feuille.getLastColumn(), POLES_HEADERS.length)).getValues();
    const rang = {};
    donnees[0].forEach(function (titre, i) { rang[String(titre).trim()] = i; });
    const lire = function (ligne, titre) { return rang[titre] === undefined ? '' : ligne[rang[titre]]; };
    for (let i = 1; i < donnees.length; i++) {
      const l = donnees[i];
      sortie[normaliserNom_(l[0])] = { trouve: true, ouvert: lire(l, 'Ouvert'), payant: lire(l, 'Payant'), montant: lire(l, 'Montant'), montant_duo: lire(l, 'Montant duo'),
        lien: lire(l, 'Lien HelloAsso'), referent: lire(l, 'Référent'), email_referent: lire(l, 'Email référent'), conditions: lire(l, 'Conditions (texte complet)'), paiement_mode: lire(l, 'Mode de paiement'), virement: lire(l, 'Infos virement'),
        description: lire(l, 'Description courte'), message_ferme: lire(l, 'Message si fermé'), a_preparer: lire(l, 'À préparer'), tel_referent: lire(l, 'Téléphone référent'), email_reponse: lire(l, 'Email de réponse'), liste_doree: lire(l, 'Liste dorée'), liste_noire: lire(l, 'Liste noire'), conditions_en: lire(l, 'Conditions (anglais)'), a_preparer_en: lire(l, 'À préparer (anglais)'), montant2: lire(l, 'Montant (option 2)'), lien2: lire(l, 'Lien HelloAsso (option 2)'), ouverture: lire(l, 'Ouverture'), fermeture: lire(l, 'Fermeture'), afficher_contact: lire(l, 'Afficher le contact'), whatsapp: lire(l, 'Lien WhatsApp'), affiche: lire(l, 'Affiché'), nom_affiche: lire(l, 'Nom affiché'), invite: lire(l, 'Invité'), invite_jours: lire(l, 'Jours pour changer l’invité') };
    }
  } catch (err) { /* onglet absent */ }
  return sortie;
}
// Les adresses qu'on peut réutiliser sans fin pour tester : l'adresse de test, celles des référentes, des comptes, des bénévoles, et la liste « emails_de_test ».
function emailsLibres_() {
  const r = lireReglages_(), poles = lirePolesTous_(), libres = {};
  const ajouter = function (v) { String(v || '').split(/[,;\s]+/).forEach(function (x) { x = x.trim().toLowerCase(); if (/^\S+@\S+\.\S+$/.test(x)) libres[x] = true; }); };
  ajouter(r.email_test); ajouter(r.emails_de_test); ajouter(r.email_benevoles);
  Object.keys(poles).forEach(function (k) { ajouter(poles[k].email_referent); });
  try { eqComptesLire_().forEach(function (cp) { ajouter(cp.email); }); } catch (err) { /* pas de comptes */ }
  return libres;
}
function lireReglages_() { return memoLire_('reg', function () { return cacheLire_('reg', 300, lireReglagesBrut_); }); }   // m2.32 : cache 5 min
function lireReglagesBrut_() {
  const reglages = {};
  try {
    const feuille = classeur_().getSheetByName(P_TABS.REGLAGES);
    if (!feuille || feuille.getLastRow() < 2) return reglages;
    feuille.getRange(2, 1, feuille.getLastRow() - 1, 2).getValues().forEach(function (l) { if (l[0]) reglages[String(l[0]).trim()] = l[1]; });
  } catch (err) { /* réglages absents : valeurs par défaut */ }
  return reglages;
}

function normaliserNom_(s) {
  return String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function formaterMontant_(m) {
  const s = String(m == null ? '' : m).trim();
  return /^[0-9][0-9\s.,]*$/.test(s) ? s + ' €' : s;
}

function lirePole_(nom) {
  const vide = { trouve: false, ouvert: 'OUI', payant: '', montant: '', lien: '', paiement_mode: '', virement: '', referent: '', email_referent: '', conditions: '', montant_duo: '', description: '', message_ferme: '', a_preparer: '', montant2: '', lien2: '', ouverture: '', fermeture: '', afficher_contact: '', whatsapp: '', affiche: '', nom_affiche: '' };
  try {
    const feuille = classeur_().getSheetByName(P_TABS.POLES);
    if (!feuille || feuille.getLastRow() < 2) return vide;
    const donnees = feuille.getRange(1, 1, feuille.getLastRow(), Math.max(feuille.getLastColumn(), POLES_HEADERS.length)).getValues();
    const rang = {};
    donnees[0].forEach(function (titre, i) { rang[String(titre).trim()] = i; });
    const lire = function (ligne, titre) { return rang[titre] === undefined ? '' : ligne[rang[titre]]; };
    for (let i = 1; i < donnees.length; i++) {
      if (normaliserNom_(donnees[i][0]) === normaliserNom_(nom)) {
        const l = donnees[i];
        return { trouve: true, ouvert: lire(l, 'Ouvert'), payant: lire(l, 'Payant'), montant: lire(l, 'Montant'), montant_duo: lire(l, 'Montant duo'),
          lien: lire(l, 'Lien HelloAsso'), referent: lire(l, 'Référent'),
          email_referent: lire(l, 'Email référent'), conditions: lire(l, 'Conditions (texte complet)'), paiement_mode: lire(l, 'Mode de paiement'), virement: lire(l, 'Infos virement'),
          description: lire(l, 'Description courte'), message_ferme: lire(l, 'Message si fermé'), a_preparer: lire(l, 'À préparer'), tel_referent: lire(l, 'Téléphone référent'), email_reponse: lire(l, 'Email de réponse'), liste_doree: lire(l, 'Liste dorée'), liste_noire: lire(l, 'Liste noire'), conditions_en: lire(l, 'Conditions (anglais)'), a_preparer_en: lire(l, 'À préparer (anglais)'), montant2: lire(l, 'Montant (option 2)'), lien2: lire(l, 'Lien HelloAsso (option 2)'), ouverture: lire(l, 'Ouverture'), fermeture: lire(l, 'Fermeture'), afficher_contact: lire(l, 'Afficher le contact'), whatsapp: lire(l, 'Lien WhatsApp'), affiche: lire(l, 'Affiché'), nom_affiche: lire(l, 'Nom affiché'), invite: lire(l, 'Invité'), invite_jours: lire(l, 'Jours pour changer l’invité') };
      }
    }
  } catch (err) { /* pôle absent */ }
  return vide;
}

// Un pôle est ouvert sauf si la colonne Ouvert contient NON (vide = ouvert).
// Ouverture d'un pôle : l'interrupteur à la main ET, si elles sont renseignées, les dates (jour d'ouverture et jour de fermeture inclus, heure de Paris).
function jourParis_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
function dateIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd');
  const s = String(v == null ? '' : v).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function dateFr_(iso) {
  const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const j = Number(iso.slice(8, 10));
  return j + (j === 1 ? 'er' : '') + ' ' + mois[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
}
function fenetreFermee_(debutBrut, finBrut) {
  const auj = jourParis_(), debut = dateIso_(debutBrut), fin = dateIso_(finBrut);
  if (debut && auj < debut) return 'pas_encore';
  if (fin && auj > fin) return 'termine';
  return '';
}
function raisonFermeturePole_(p) {
  if (String(p.ouvert == null ? '' : p.ouvert).trim().toUpperCase() === 'NON') return 'manuel';
  return fenetreFermee_(p.ouverture, p.fermeture);
}
function poleOuvert_(p) { return raisonFermeturePole_(p) === ''; }
const CLES_FENETRE = { candidatures_ouvertes: 'candidatures', formulaire_final_ouvert: 'formulaire_final', benevoles_ouverts: 'benevoles' };
function sansFormulaires_(r) { return String((r || lireReglages_()).formulaires_publics || 'OUI').trim().toUpperCase() === 'NON'; }   // m2.33
function ouvertGlobal_(cle, r) {
  if ((cle === 'candidatures_ouvertes' || cle === 'benevoles_ouverts') && sansFormulaires_(r)) return false;
  if (String(r[cle] || 'OUI').trim().toUpperCase() === 'NON') return false;
  const pre = CLES_FENETRE[cle];
  return !pre || fenetreFermee_(r[pre + '_debut'], r[pre + '_fin']) === '';
}

// Remplit les cases vides de la colonne Ouvert avec OUI et ajoute la liste déroulante OUI/NON.
function preparerOuvertPoles_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return;
  const col = feuille.getRange(1, 1, 1, feuille.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); }).indexOf('Ouvert') + 1;
  if (col < 1) return;
  const zone = feuille.getRange(2, col, feuille.getLastRow() - 1, 1);
  zone.setValues(zone.getValues().map(function (l) { return [String(l[0]).trim() === '' ? 'OUI' : l[0]]; }));
  try { zone.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['OUI', 'NON'], true).setAllowInvalid(false).build()); } catch (err) { /* liste non posée */ }
}

// Ajoute les modèles manquants sans toucher à ceux que l'équipe a déjà modifiés.
function completerTextes_(feuille) {
  if (!feuille) return;
  const existantes = feuille.getLastRow() >= 2 ? feuille.getRange(2, 1, feuille.getLastRow() - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  TEXTES_DEFAUT.forEach(function (ligne) {
    if (existantes.indexOf(ligne[0]) < 0) feuille.appendRow(ligne);
  });
}
// Textes propres à un pôle (onglet « Textes par pôle »). Un texte absent d'ici utilise le texte commun de l'onglet « Textes emails ».
function lireTextesPole_() { return memoLire_('txp', lireTextesPoleBrut_); }
function lireTextesPoleBrut_() {
  const sortie = {};
  try {
    const f = classeur_().getSheetByName(P_TABS.TEXTES_POLE);
    if (!f || f.getLastRow() < 2) return sortie;
    f.getRange(2, 1, f.getLastRow() - 1, 4).getValues().forEach(function (l) {
      const pole = String(l[0]).trim(), cle = String(l[1]).trim();
      if (pole && cle && String(l[2]).trim() && String(l[3]).trim()) sortie[pole + '|' + cle] = { objet: String(l[2]), corps: String(l[3]) };
    });
  } catch (err) { /* onglet absent */ }
  return sortie;
}

function lireTextes_() { return memoLire_('txt', function () { return cacheLire_('txt', 300, lireTextesBrut_); }); }   // m2.32 : cache 5 min
function lireTextesBrut_() {
  const textes = {};
  const feuille = classeur_().getSheetByName(P_TABS.TEXTES);
  if (!feuille || feuille.getLastRow() < 2) return textes;
  feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues().forEach(function (l) { if (l[0]) textes[String(l[0]).trim()] = { objet: l[1], corps: l[2] }; });
  return textes;
}

// =====================================================================
// 04. OUVERTURE ET FERMETURE DES FORMULAIRES
// =====================================================================
function estOuvert_(cle) {
  return ouvertGlobal_(cle, lireReglages_());
}

function etatOuverture_() {
  return {
    candidatures: estOuvert_('candidatures_ouvertes'),
    formulaire_final: estOuvert_('formulaire_final_ouvert'),
    benevoles: estOuvert_('benevoles_ouverts')
  };
}

// kind : 'volunteer', 'application' (candidature) ou autre (formulaire final)
function verifierOuverture_(kind) {
  const cle = kind === 'volunteer' ? 'benevoles_ouverts' : (kind === 'application' ? 'candidatures_ouvertes' : 'formulaire_final_ouvert');
  if (!estOuvert_(cle)) throw new Error(messageFerme_(kind === 'volunteer' ? 'benevoles' : (kind === 'application' ? 'candidatures' : 'formulaire_final')));
}

// =====================================================================
// 05. TEXTES : remplissage des {champs}
// Lignes commençant par §payant : gardées seulement pour un pôle payant. §gratuit : seulement pour un pôle non payant.
// Lignes commençant par §facultatif : retirées si un champ est vide.
// =====================================================================
function remplirTexte_(texte, vars, payant, artiste) {
  const manquants = [], optionnels = [];
  const sortie = [];
  String(texte || '').split('\n').forEach(function (ligne) {
    let garder = true, encore = true;
    while (encore) {
      encore = false;
      if (ligne.indexOf('§payant ') === 0) { if (!payant) garder = false; ligne = ligne.substring(8); encore = true; }
      else if (ligne.indexOf('§gratuit ') === 0) { if (payant) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§artiste ') === 0) { if (!artiste) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§autres ') === 0) { if (artiste) garder = false; ligne = ligne.substring(8); encore = true; }
      else if (ligne.indexOf('§contrat ') === 0) { if (!vars.__contrat) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§invitee ') === 0) { if (!vars.__invitee) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§candidate ') === 0) { if (vars.__invitee) garder = false; ligne = ligne.substring(11); encore = true; }
      else if (ligne.indexOf('§lienpaiement ') === 0) { if (vars.__virement) garder = false; ligne = ligne.substring(14); encore = true; }   // m2.10 : paiement par lien (HelloAsso ou autre)
      else if (ligne.indexOf('§virement ') === 0) { if (!vars.__virement) garder = false; ligne = ligne.substring(10); encore = true; }   // m2.10 : paiement par virement, sans lien
    }
    if (!garder) return;
    const facultatif = ligne.indexOf('§facultatif ') === 0;
    if (facultatif) ligne = ligne.substring(12);
    let vide = false, videOptionnel = false;
    const rempli = ligne.replace(/\{([a-z_]+)\}/g, function (m, cle) {
      const v = vars[cle];
      if (v === undefined || v === null || String(v).trim() === '') {
        vide = true;
        if (LIENS_FACULTATIFS[cle]) { videOptionnel = true; if (optionnels.indexOf(cle) < 0) optionnels.push(cle); }
        else if (!facultatif && manquants.indexOf(cle) < 0) manquants.push(cle);
        return m;
      }
      return String(v);
    });
    if ((facultatif && vide) || videOptionnel) return;
    sortie.push(rempli);
  });
  return { texte: sortie.join('\n').replace(/\n{3,}/g, '\n\n').trim(), manquants: manquants, optionnels: optionnels };
}

// =====================================================================
// 06. SUIVI : lecture, ajout, changement de statut
// =====================================================================
function entetesSuiviOk_(feuille) {
  const actuels = feuille.getRange(1, 1, 1, SUIVI_HEADERS.length).getValues()[0];
  return SUIVI_HEADERS.every(function (h, i) { return actuels[i] === h; });
}

// Chaque ligne doit avoir un id unique : sinon l'email part pour la mauvaise personne.
function reparerIds_(feuille) {
  const n = feuille.getLastRow() - 1;
  if (n < 1) return;
  const lignes = feuille.getRange(2, 1, n, SUIVI_HEADERS.length).getValues();
  const iPole = SUIVI_HEADERS.indexOf('Pôle'), iProjet = SUIVI_HEADERS.indexOf('Projet'), iEmail = SUIVI_HEADERS.indexOf('Email');
  const vus = {};
  lignes.forEach(function (l, i) {
    if (!String(l[iPole]).trim() && !String(l[iProjet]).trim() && !String(l[iEmail]).trim()) return;
    let id = String(l[0]).trim();
    if (!id || vus[id]) {
      const doublon = !!id;
      id = 'p' + Utilities.getUuid().replace(/-/g, '').substring(0, 8);
      feuille.getRange(i + 2, 1).setValue(id);
      if (doublon) majAlerte_(feuille, i + 2, "Cet identifiant était déjà utilisé par une autre ligne : un nouvel identifiant a été créé.");
    }
    vus[id] = true;
  });
}

// Message qui reste affiché dans la colonne Alerte jusqu'à la prochaine action réussie.
function majAlerte_(feuille, numeroLigne, message) {
  const cellule = feuille.getRange(numeroLigne, SUIVI_HEADERS.indexOf('Alerte') + 1);
  cellule.setValue(message || '');
  cellule.setFontColor(message ? '#C43D2B' : '#000000');
}

function feuilleSuivi_() {
  const feuille = classeur_().getSheetByName(P_TABS.SUIVI);
  if (!feuille) throw new Error('Onglet Suivi absent : exécuter installerPortail().');
  // Un onglet d'une version précédente (il lui manque seulement des colonnes récentes, comme « Origine ») est complété tout seul, sans rien perdre.
  if (MEMO_EXEC.suiviVerifie) return feuille;   // déjà vérifié dans cette exécution
  if (!entetesSuiviOk_(feuille)) {
    try { aligner_(feuille, SUIVI_HEADERS); } catch (errAligner) { Logger.log('Suivi : ' + errAligner.message); }
    if (!entetesSuiviOk_(feuille)) throw new Error("Les colonnes de l'onglet Suivi ne sont pas les bonnes : supprimer l'onglet Suivi puis relancer installerPortail.");
  }
  MEMO_EXEC.suiviVerifie = true;
  return feuille;
}

function lireLigneSuivi_(feuille, numero) {
  const valeurs = feuille.getRange(numero, 1, 1, SUIVI_HEADERS.length).getValues()[0];
  const ligne = { _row: numero };
  SUIVI_HEADERS.forEach(function (h, i) { ligne[h] = valeurs[i]; });
  return ligne;
}

// Première ligne dont la colonne id est vide (sous les titres).
function premiereLigneLibreSuivi_(feuille) {
  const total = feuille.getMaxRows();
  const ids = feuille.getRange(1, 1, total, 1).getValues();
  for (let i = 1; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === '') return i + 1;
  }
  feuille.insertRowsAfter(total, 50);
  return total + 1;
}

// Appelée par la réception des candidatures
function ajouterSuivi_(p, envoyerAccuse) {
  const feuille = feuilleSuivi_();
  const pole = lirePole_(p.pole);
  const benevole = p.pole === POLE_BENEVOLE;
  const payant = !benevole && String(pole.payant || '').toUpperCase() === 'OUI';
  const valeurs = { 'id': p.id, 'Pôle': p.pole, 'Projet': p.projet, 'Formule': p.formule || 'Individuel', 'Prénom': p.prenom, 'Nom': p.nom, 'Email': p.email,
    'Notes': p.notes || '', 'Origine': p.origine || '', 'Sélection': 'À étudier', 'Dossier final': benevole ? '' : 'Non reçu', 'Paiement': benevole ? '' : (payant ? 'À vérifier' : 'Non concerné'), 'Confirmation': benevole ? '' : 'En attente' };
  const ligne = SUIVI_HEADERS.map(function (nom) { return nom === COL_ENVOYER ? false : (valeurs[nom] === undefined ? '' : valeurs[nom]); });
  // Pas d'appendRow : les 998 lignes prévues (listes, cases) feraient atterrir la ligne tout en bas.
  const numero = premiereLigneLibreSuivi_(feuille);
  feuille.getRange(numero, 1, 1, ligne.length).setValues([ligne]);
  if (envoyerAccuse) {
    // L'accusé de réception est automatique : il part sans validation humaine.
    const prepare = preparerEmail_(benevole ? 'benevole_recue' : 'recue', lireLigneSuivi_(feuille, numero), false);
    if (prepare.ligneJournal && prepare.statut === 'À envoyer') envoyerLigneJournal_(prepare.ligneJournal);
    refuserSiListeNoire_(feuille, numero, p);
  }
}
// m2.27 (décision Holly, 9 déc) : la liste noire est globale. Une personne sur la liste noire qui envoie un formulaire (tout pôle, bénévoles)
// est mise tout de suite sur « Refusé » (carré noir dans le Portail). L'email de refus est PRÉPARÉ, jamais envoyé tout seul : l'équipe l'envoie.
function refuserSiListeNoire_(feuille, numero, p) {
  try {
    const noire = eqListesBenevoles_().noire;
    if (!noire.length || !eqDansListe_(noire, p.email, (p.prenom || '') + ' ' + (p.nom || ''), p.telephone)) return false;
    changerStatut_(feuille, numero, 'Sélection', 'Refusé');
    const col = SUIVI_HEADERS.indexOf('Notes') + 1;
    if (col) { const c = feuille.getRange(numero, col); c.setValue(('Liste noire : refusé automatiquement. ' + String(c.getValue() || '')).trim()); }
    return true;
  } catch (err) { Logger.log('Liste noire : ' + err.message); return false; }
}

function controleConfirmation_(ligne) {
  const payant = String(lirePole_(ligne['Pôle']).payant || '').toUpperCase() === 'OUI';
  // m2.8 : chaque refus dit OÙ agir et quoi choisir ; le Portail ajoute « Aller au champ ».
  if (ligne['Sélection'] !== 'Accepté') return 'Dans Suivi du dossier, mets « Sélection » sur « Accepté ».';
  if (ligne['Dossier final'] !== 'Validé') return 'Dans Suivi du dossier, mets « Dossier final » sur « Validé » (après avoir lu le dossier).';
  if (payant && ligne['Paiement'] !== 'Vérifié') return 'Dans Suivi du dossier, mets « Paiement » sur « Vérifié » (après avoir vu la preuve de paiement).';
  return '';
}

// Point d'entrée commun : la liste déroulante du Sheet et la future interface passent par ici.
// Retourne { ok, message }.
function changerStatut_(feuille, numero, piste, valeur) {
  const colonne = SUIVI_HEADERS.indexOf(piste) + 1;
  if (!colonne) return { ok: false, message: 'Statut inconnu : ' + piste };
  const ancienne = feuille.getRange(numero, colonne).getValue();
  if (piste === 'Confirmation' && valeur === 'Confirmé') {
    const ligne = lireLigneSuivi_(feuille, numero);
    const refus = controleConfirmation_(ligne);
    if (refus) {
      feuille.getRange(numero, colonne).setValue(ancienne || 'En attente');
      majAlerte_(feuille, numero, 'Confirmation refusée. ' + refus);
      return { ok: false, message: 'Confirmation refusée. ' + refus };
    }
  }
  feuille.getRange(numero, colonne).setValue(valeur);
  const cle = cleEmailPour_(lireLigneSuivi_(feuille, numero), piste, valeur);
  let resultat = { ok: true, message: 'Statut enregistré.' };
  if (cle) {
    const prepare = preparerEmail_(cle, lireLigneSuivi_(feuille, numero), false);
    resultat = { ok: prepare.statut !== 'Erreur', message: messagePrepare_(cle, prepare) };
  }
  if (piste === 'Sélection') etiquetterAvecAlerte_(feuille, numero, lireLigneSuivi_(feuille, numero), valeur);
  return resultat;
}

function messagePrepare_(cle, prepare) {
  if (prepare.statut === 'Erreur') return 'Email ' + cle + ' impossible : ' + prepare.detail;
  return 'Email ' + cle + ' prêt. Coche la case « Envoyer l\'email » sur la ligne pour l\'envoyer.';
}

// Déclencheur installable : changement d'une cellule dans l'onglet Suivi
// m2.32 : appelé toutes les 5 min : relit les réglages (garde le script et le cache prêts). Ne change rien.
function garderAuChaud() { try { EDITION_COURANTE = null; memoVider_(); lireReglages_(); lireTextes_(); } catch (err) { /* rien */ } }   // m2.52 (Holly) : plus de relecture de l'autre festival toutes les 5 minutes ; elle se fait quand quelqu'un ouvre « Reprendre des personnes »
function surSuiviModifie(e) {
  // Le Sheet modifié dit de quelle édition il s'agit (sans cela, une modification dans l'édition 2 serait lue dans l'édition 1).
  EDITION_COURANTE = null; memoVider_();
  try { const ed = editionsLire_().filter(function (x) { return x.sheetId === e.source.getId(); })[0]; if (ed) choisirEdition_(ed.id); } catch (errEd) { Logger.log('Édition du Sheet : ' + errEd.message); }
  cacheInvalider_();   // m2.32 : une modification à la main dans le Sheet vide le cache
  const plage = e.range;
  const feuille = plage.getSheet();
  if (feuille.getName() !== P_TABS.SUIVI || plage.getRow() < 2) return;
  if (!entetesSuiviOk_(feuille)) { e.source.toast("Les colonnes de Suivi ne sont pas les bonnes : supprimer l'onglet Suivi puis relancer installerPortail.", 'Portail', 15); return; }
  reparerIds_(feuille);
  if (plage.getNumRows() > 1 || plage.getNumColumns() > 1) return;
  const numero = plage.getRow();
  const piste = feuille.getRange(1, plage.getColumn()).getValue();
  if (piste === COL_ENVOYER) {
    if (String(e.value).toUpperCase() !== 'TRUE') return;
    const resultat = envoyerPourLigne_(lireLigneSuivi_(feuille, numero));
    plage.setValue(false);
    if (!resultat) majAlerte_(feuille, numero, "Aucun email prêt pour cette ligne. Change d'abord un statut.");
    e.source.toast(resultat ? 'Email : ' + resultat.statut + (resultat.detail ? ' (' + resultat.detail + ')' : '') : "Aucun email prêt pour cette ligne.", 'Portail', 10);
    return;
  }
  if (!SUIVI_LISTES[piste] || !e.value) return;
  const ligne = lireLigneSuivi_(feuille, numero);
  if (piste === 'Confirmation' && e.value === 'Confirmé') {
    const refus = controleConfirmation_(ligne);
    if (refus) {
      plage.setValue(e.oldValue || 'En attente');
      majAlerte_(feuille, numero, 'Confirmation refusée. ' + refus);
      e.source.toast('Confirmation refusée. ' + refus, 'Portail', 10);
      return;
    }
  }
  const cle = cleEmailPour_(ligne, piste, e.value);
  if (cle) {
    const prepare = preparerEmail_(cle, ligne, false);
    e.source.toast(messagePrepare_(cle, prepare), 'Portail', 10);
  }
  if (piste === 'Sélection') etiquetterAvecAlerte_(feuille, numero, ligne, e.value);
}

// Où se trouve chaque champ manquant (pour des messages d'erreur lisibles)
const EMPLACEMENT_CHAMP = {   // m2.14 : le nom de la tâche de la Mise en route, plus « Réglages, … »
  prenom: 'la fiche (Prénom)', email: 'la fiche (Email)', projet: 'la fiche (Projet)', pole: 'la fiche (Pôle)',
  montant: 'Mise en route, « Tarif et conditions de chaque pôle » : Montant', lien_hello_asso: 'Mise en route, « Tarif et conditions de chaque pôle » : Lien de paiement', infos_virement: 'Mise en route, « Tarif et conditions de chaque pôle » : Infos pour le virement',
  conditions_pole: 'Mise en route, « Tarif et conditions de chaque pôle » : Conditions de participation', contact_referent: 'Mise en route, « Tes pôles et qui les suit » : Qui s’occupe de quoi',
  edition: 'Mise en route, « Ton festival » : Nom de l’édition', lien_final: 'Mise en route, « Les emails » : Lien du formulaire du dossier final',
  date_limite: 'Mise en route, « Les emails » : Date limite du dossier final', date_reponses: 'Mise en route, « Les emails » : Date des réponses',
  lien_faq: 'Mise en route, « Ton festival » : Lien de la FAQ', lien_infos_pratiques: 'Mise en route, « Ton festival » : Lien des infos pratiques',
  lien_whatsapp: 'Mise en route, « Ton festival » : Lien du groupe WhatsApp', a_preparer: 'Mise en route, « Les formulaires », 2. Dossier final'
};
// Liens facultatifs : s'ils manquent, la ligne disparaît de l'email et le Portail le signale par une simple note (jamais un blocage).
const LIENS_FACULTATIFS = { lien_faq: 'Lien de la FAQ', lien_infos_pratiques: 'Lien des infos pratiques', lien_whatsapp: 'Lien du groupe WhatsApp' };

// =====================================================================
// 07. EMAILS : préparer, confirmer, envoyer
// Statuts du Journal : À envoyer, Envoyé, Erreur, En attente (limite Google), Ignoré, Annulé
// =====================================================================
// Liste « à préparer » de l'email d'acceptation : celle de la référente (Réglages > Pôles) ou, à défaut, une liste de départ adaptée au pôle.
// m2.8 : la liste suit exactement ce que le dossier final demande à ce pôle (index.html : afficherDocuments, IBAN, hygiène, accueil, invité).
function listeAPreparerDefaut_(pole, payant) {
  // m2.22 : le contrat est joint à l'email d'acceptation : on le dit
  const l = [contratObligatoire_() || pole === 'Atelier' ? '• Ton contrat signé (celui joint à cet email), en PDF ou photo' : '• Ton contrat signé, si tu en as un (PDF ou photo)'];
  if (payant) l.push("• Ta preuve de paiement (PDF ou capture d'écran)");
  if (pole !== 'Artiste') l.push("• Ton attestation d'assurance responsabilité civile (PDF ou photo), ou une phrase qui explique pourquoi tu n'en as pas");
  if (pole === 'Restauration') l.push("• Ton justificatif d'hygiène alimentaire (PDF ou photo), ou une phrase qui explique pourquoi tu en es exempté·e");
  if (IBAN_POLES.indexOf(pole) >= 0) l.push('• Ton IBAN, si tu es payé·e par le festival (virement bancaire)');
  l.push("• Ta photo principale, et jusqu'à 6 photos en plus");
  l.push('• Ton titre, ta phrase courte, ton texte de présentation et ta bio');
  l.push('• Tes liens : site, réseaux, vidéo');
  let accueil = false, invite = false;
  try { accueil = poleAccueil_(pole); invite = inviteRegles_(pole).possible; } catch (err) { accueil = INVITE_POLES_DEFAUT.indexOf(pole) >= 0; }
  if (accueil) l.push('• Ton accueil (obligatoire, modifiable ensuite) : date et heure d’arrivée, transport, date et heure de départ, repas');
  if (invite) l.push('• Ton invité, si tu viens avec quelqu’un (obligatoire, modifiable ensuite) : nom, prénom, téléphone, dates d’arrivée et de départ');
  if (accueil) l.push(FT_POLES.indexOf(pole) >= 0 ? '• Ta fiche technique : ton PDF, ou crée-la dans le formulaire' : '• Tes besoins techniques');   // m2.22
  else l.push('• Ton espace : largeur et profondeur souhaitées, électricité dont tu as besoin');
  return l.join('\n');
}
function texteAPreparer_(pole, info, payant) {
  const perso = String((info && info.a_preparer) || '').trim();
  return perso || listeAPreparerDefaut_(pole, payant);
}

// Contrat personnel de chaque personne : un fichier privé par candidature, rangé dans le Drive, listé dans l'onglet « Contrats à envoyer ».
function contratObligatoire_() {
  return String(lireReglages_().contrat_obligatoire || 'OUI').trim().toUpperCase() !== 'NON';
}
function lireContratPersonne_(id) {
  const f = classeur_().getSheetByName(P_TABS.CONTRATS);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 5).getValues();
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id)) return { id: String(id), nom: String(l[i][2]), fichierId: String(l[i][3]), date: String(l[i][4]), ligne: i + 2 };
  return null;
}
// Pour l'email d'acceptation : joint le contrat de la personne, ou retourne la phrase qui explique ce qui manque (l'envoi est alors bloqué).
function preparerContratJoint_(cle, ligne, email) {
  if (cle !== 'acceptee' && cle !== 'benevole_acceptee') return '';   // l'email d'acceptation des bénévoles a sa propre clé
  if (/@example\.org$/i.test(String(ligne['Email'] || ''))) return '';
  const c = lireContratPersonne_(ligne['id']);
  if (!c) return (cle === 'acceptee' && contratObligatoire_()) ? "Le contrat de cette personne n'est pas encore ajouté. Ajoute-le sur sa fiche (carte « Contrat à envoyer »), puis envoie l'email." : '';
  try { email.options.attachments = [DriveApp.getFileById(c.fichierId).getBlob()]; }
  catch (err) { return 'Le contrat de cette personne est introuvable dans le Drive. Ajoute-le à nouveau sur sa fiche.'; }
  return '';
}

// =====================================================================
// LIEN PERSONNEL DU DOSSIER FINAL
// Chaque candidature acceptée reçoit un lien personnel (jeton aléatoire de 40 caractères). Le dossier final s'ouvre déjà rempli et
// se rattache tout seul à la bonne candidature. Les jetons sont dans l'onglet « Liens dossier final ».
// =====================================================================
// =====================================================================
// IBAN (artistes et Workshops) : demandé dans le dossier final, rangé à part (onglet « Coordonnées bancaires »),
// jamais dans les fiches, les emails, les documents ni les onglets de participants. Consultable seulement avec le mot de passe administrateur.
// =====================================================================
const IBAN_POLES = ['Artiste', 'Atelier'];
const IBAN_OBLIGATOIRE = ['Artiste', 'Atelier'];
function ibanObligatoire_(pole) { return IBAN_OBLIGATOIRE.indexOf(pole) >= 0 && String(lireReglages_().iban_obligatoire || 'OUI').trim().toUpperCase() !== 'NON'; }   // le versement se fait par virement : l'IBAN est demandé et obligatoire pour ces deux pôles
function ibanNormaliser_(s) { return String(s || '').replace(/[\s.-]+/g, '').toUpperCase(); }
// Contrôle de forme : pays + clé (modulo 97), comme le font les banques. Ne prouve pas que le compte existe.
function ibanValide_(iban) {
  const s = ibanNormaliser_(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const reordonne = s.slice(4) + s.slice(0, 4);
  let reste = 0;
  for (let i = 0; i < reordonne.length; i++) {
    const c = reordonne.charAt(i);
    const valeur = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
    for (let j = 0; j < valeur.length; j++) reste = (reste * 10 + Number(valeur.charAt(j))) % 97;
  }
  return reste === 1;
}
function ibanFormater_(iban) { return ibanNormaliser_(iban).replace(/(.{4})/g, '$1 ').trim(); }
// Accueil et invité (artistes et ateliers), demandés dans le dossier final. Même règles que le formulaire ; le résultat est un texte lisible, rangé dans une seule colonne.
function verifierAccueil_(category, a) {
  a = (a && typeof a === 'object' && !Array.isArray(a)) ? a : {};
  const s = function (k) { return clean_(a[k]).slice(0, 600); };
  const dateOk = function (v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
  const heureOk = function (v) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(v); };
  const err = function (msg) { return { erreur: msg }; };
  const artiste = category === 'Artiste';
  const lignes = [];
  const regles = inviteRegles_(category);
  if (INVITE_POLES_DEFAUT.indexOf(category) < 0) {
    // m2.5 : un autre pôle qui accepte un invité n'a que la partie invité (pas d'arrivée ni de départ à donner)
  } else if (artiste) {
    if (!dateOk(s('arrival_date'))) return err('Indique le jour de ton arrivée.');
    if (['Voiture', 'Train', 'Avion', 'Autre'].indexOf(s('transport')) < 0) return err('Indique comment tu viens.');
    const voyage = ['Train', 'Avion'].indexOf(s('transport')) >= 0;
    if (voyage && !s('transport_details')) return err('Indique le numéro de ton vol ou de ton train.');
    if (['Oui', 'Non'].indexOf(s('transfer')) < 0) return err('Indique si tu arrives directement au festival ou s’il faut venir te chercher.');
    const aRecuperer = s('transfer') === 'Oui';
    if (aRecuperer && !s('transfer_details')) return err('Indique la gare ou l’aéroport où venir te chercher.');
    if (!heureOk(s('arrival_time'))) return err(aRecuperer ? 'Indique l’heure à laquelle tu arrives à la gare ou à l’aéroport.' : 'Indique l’heure à laquelle tu arrives au festival.');
    if (!dateOk(s('departure_date'))) return err('Indique le jour de ton départ.');
    if (s('departure_date') < s('arrival_date')) return err('Le jour de départ doit être après le jour d’arrivée.');
    if (!heureOk(s('departure_time'))) return err('Indique l’heure à laquelle tu quittes le festival.');
    if (s('departure_station') && !heureOk(s('departure_station_time'))) return err('Indique l’heure à laquelle tu dois être à la gare ou à l’aéroport de départ.');
    if (s('departure_station_time') && !heureOk(s('departure_station_time'))) return err('L’heure à la gare ou à l’aéroport ne semble pas valide.');
    if (!s('food_needs')) return err('Indique ton régime alimentaire et tes besoins en repas (écris « aucun » s’il n’y en a pas).');
    lignes.push('Arrivée : ' + dateFr_(s('arrival_date')) + ' à ' + s('arrival_time') + (aRecuperer ? ', à récupérer : ' + s('transfer_details') : ', directement au festival'));
    lignes.push('Transport : ' + s('transport') + (voyage ? ' (' + s('transport_details') + ')' : ''));
    lignes.push('Départ : ' + dateFr_(s('departure_date')) + ' à ' + s('departure_time') + (s('departure_station') ? ', à la gare ou à l’aéroport : ' + s('departure_station') + ' pour ' + s('departure_station_time') : ''));
    lignes.push('Repas : ' + s('food_needs'));
    if (s('allergies')) lignes.push('Allergies : ' + s('allergies'));
  } else {
    if (!dateOk(s('arrival_date'))) return err('Indique ta date d’arrivée.');
    if (!dateOk(s('departure_date'))) return err('Indique ta date de départ.');
    if (s('departure_date') < s('arrival_date')) return err('La date de départ doit être après la date d’arrivée.');
    lignes.push('Arrivée : ' + dateFr_(s('arrival_date')));
    lignes.push('Départ : ' + dateFr_(s('departure_date')));
    if (s('allergies')) lignes.push('Allergies : ' + s('allergies'));
  }
  { const rp = repasVerifier_(a); if (rp.erreur) return err(rp.erreur); if (rp.texte) lignes.push(rp.texte); if (rp.regime) lignes.push('Régime : ' + rp.regime); }   // m2.64 : repas par jour
  if (!regles.possible) return { texte: lignes.join('\n') };   // m2.5 : pas d'invité pour ce pôle (ce qui est envoyé est ignoré)
  if (['Oui', 'Plus tard', 'Non'].indexOf(s('invite')) < 0) return err('Indique si tu viens avec un invité (tu peux répondre « plus tard »).');
  if (s('invite') === 'Plus tard') {
    lignes.push('Invité : à donner plus tard' + (regles.texte ? ' (avant le ' + regles.texte + ')' : ''));
  } else if (s('invite') === 'Oui') {
    if (!s('guest_last') || !s('guest_first')) return err('Indique le nom et le prénom de ton invité.');
    // m2.8 : au moins une lettre (un tiret ou un point seul est refusé ; un nom d'une seule lettre, comme 王, passe) et au moins 6 chiffres au téléphone.
    if (!/\p{L}/u.test(s('guest_last')) || !/\p{L}/u.test(s('guest_first'))) return err('Indique le vrai nom et le vrai prénom de ton invité (pas un tiret ou un point).');
    if (s('guest_email') && !/^\S+@\S+\.\S+$/.test(s('guest_email'))) return err('L’adresse email de ton invité ne semble pas valide.');
    if (!s('guest_phone')) return err('Indique le téléphone de ton invité.');
    if (s('guest_phone').replace(/\D/g, '').length < 6) return err('Le téléphone de ton invité ne semble pas valide (au moins 6 chiffres).');
    lignes.push('Invité : ' + s('guest_first') + ' ' + s('guest_last') + (s('guest_email') ? ', ' + s('guest_email') : '') + ', ' + s('guest_phone'));
    // Les dates précises de l'invité sont toujours demandées. Une page restée ouverte avec l'ancien « en même temps que moi » reste comprise.
    const sameA = !dateOk(s('guest_arrival_date')) && s('guest_same_arrival') === 'Oui', sameD = !dateOk(s('guest_departure_date')) && s('guest_same_departure') === 'Oui';
    if (!sameA) {
      if (!dateOk(s('guest_arrival_date'))) return err('Indique le jour d’arrivée de ton invité.');
      if (artiste && !heureOk(s('guest_arrival_time'))) return err('Indique l’heure d’arrivée de ton invité.');
    }
    if (!sameD) {
      if (!dateOk(s('guest_departure_date'))) return err('Indique le jour de départ de ton invité.');
      if (artiste && !heureOk(s('guest_departure_time'))) return err('Indique l’heure de départ de ton invité.');
    }
    const gArr = sameA ? s('arrival_date') : s('guest_arrival_date'), gDep = sameD ? s('departure_date') : s('guest_departure_date');
    if (gDep < gArr) return err('Le départ de ton invité doit être après son arrivée.');
    lignes.push('Invité, arrivée : ' + dateFr_(gArr) + (artiste ? ' à ' + (sameA ? s('arrival_time') : s('guest_arrival_time')) : ''));
    lignes.push('Invité, départ : ' + dateFr_(gDep) + (artiste ? ' à ' + (sameD ? s('departure_time') : s('guest_departure_time')) : ''));
  } else lignes.push('Invité : aucun');
  return { texte: lignes.join('\n') };
}
function ongletIban_() {
  return creerOnglet_(classeur_(), P_TABS.IBAN, ['id', 'Pôle', 'Projet', 'IBAN', 'Mis à jour le'], []);
}
function enregistrerIban_(id, pole, projet, iban) {
  const f = ongletIban_();
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const ligne = [String(id), String(pole), String(projet || ''), ibanNormaliser_(iban), maintenant];
  let rang = 0;
  if (f.getLastRow() >= 2) {
    const l = f.getRange(2, 1, f.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id)) { rang = i + 2; break; }
  }
  if (!rang) rang = f.getLastRow() + 1;
  f.getRange(rang, 1, 1, 5).setNumberFormat('@').setValues([ligne]);
}
function lireIban_(id) {
  const f = classeur_().getSheetByName(P_TABS.IBAN);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 5).getValues();
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id) && String(l[i][3])) return { iban: String(l[i][3]), maj: String(l[i][4]) };
  return null;
}

function ongletLiens_() {
  return creerOnglet_(classeur_(), P_TABS.LIENS, ['jeton', 'id', 'Créé le', 'Premier usage'], []);
}
function jetonDossier_(id) {
  const f = ongletLiens_();
  if (f.getLastRow() >= 2) {
    const l = f.getRange(2, 1, f.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < l.length; i++) if (String(l[i][1]) === String(id)) return String(l[i][0]);
  }
  const jeton = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
  f.getRange(f.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([[jeton, String(id), Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), '']]);
  return jeton;
}
function lienFinalPour_(id, base) {
  const b = String(base || '').trim();
  if (!b) return '';
  return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'd=' + jetonDossier_(id) + (paramEdition_() ? '&' + paramEdition_() : '');   // le lien dit de quelle édition il vient (l'édition 1 garde ses liens d'avant)
}
// m2.7 : « Remplir le dossier à sa place ». La référente (son pôle) ou l'administrateur reçoit le lien personnel de la personne
// avec un ticket « par » valable 6 heures. Le ticket dit au formulaire et au serveur que c'est l'équipe qui remplit :
// bandeau dans le formulaire, formulaire ouvert même s'il est fermé au public, trace dans Notes et dans « Modifications dossier ».
const REMPLIR_DUREE_S = 6 * 3600;
function remplirTicketCreer_(id, auteur) {
  const t = Utilities.getUuid().replace(/-/g, '').toLowerCase();
  CacheService.getScriptCache().put('remplir_' + t, JSON.stringify({ id: String(id), par: String(auteur || 'Équipe') }), REMPLIR_DUREE_S);
  return t;
}
function remplirTicketLire_(ticket, id) {
  const t = String(ticket || '').trim();
  if (!/^[a-f0-9]{32}$/.test(t)) return null;
  let v = null;
  try { v = JSON.parse(CacheService.getScriptCache().get('remplir_' + t) || 'null'); } catch (err) { v = null; }
  return v && String(v.id) === String(id) ? v : null;
}
// Après l'envoi du dossier final par l'équipe : une ligne dans Notes et dans « Modifications dossier ».
function remplirTracer_(id, par) {
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  try {
    const ligne = trouverSuivi_(id);
    if (ligne) {
      const col = SUIVI_HEADERS.indexOf('Notes') + 1, notes = String(ligne['Notes'] || '');
      feuilleSuivi_().getRange(ligne._row, col).setValue((notes ? notes + '\n' : '') + 'Dossier final rempli par ' + par + ', le ' + quand + ' (à la place de la personne).');
    }
    const f = creerOnglet_(classeur_(), ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([quand, String(id), ligne ? String(ligne['Pôle'] || '') : '', ligne ? String(ligne['Projet'] || '') : '', 'Dossier final', '', 'Rempli par l\'équipe', String(par)]);
  } catch (err) { Logger.log('Trace « rempli par » : ' + err.message); }
}
// ---- m2.14 : LIEN D'INVITATION ----
// Un seul lien pour tous les pôles : …/index.html?invite=CODE. Le code est dans Réglages (invitation_code) ; vide = pas de lien.
// « Nouveau lien » change le code : l'ancien lien n'ouvre plus le formulaire. Date de fin facultative (invitation_fin, AAAA-MM-JJ, incluse).
function invitationLienValide_(code) {
  const r = lireReglages_();
  const bon = String(r.invitation_code || '').trim();
  if (!bon || !code || String(code).trim() !== bon) return false;
  const fin = String(r.invitation_fin || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(fin) && Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd') > fin) return false;
  return true;
}
// La ligne de Suivi d'une personne de ce pôle qui a cet email (candidature ou dossier déjà là), ou null.
function suiviParEmailPole_(email, pole) {
  const mail = String(email || '').trim().toLowerCase();
  if (!mail || !pole) return null;
  const feuille = feuilleSuivi_();
  if (feuille.getLastRow() < 2) return null;
  const n = feuille.getLastRow() - 1, cE = SUIVI_HEADERS.indexOf('Email'), cP = SUIVI_HEADERS.indexOf('Pôle');
  const v = feuille.getRange(2, 1, n, SUIVI_HEADERS.length).getValues();
  for (let i = 0; i < v.length; i++) if (String(v[i][cE]).trim().toLowerCase() === mail && String(v[i][cP]) === pole) return lireLigneSuivi_(feuille, i + 2);
  return null;
}
// Prévient la ou les personnes qui suivent le pôle : « Nouveau dossier : Artiste invité ». En mode TEST, à l'adresse de test.
function prevenirDossierInvite_(pole, projet, email, lien) {
  const r = lireReglages_(), p = lirePole_(pole);
  const a = String(p.email_referent || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
  if (!a.length) return;
  const reel = String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const nom = String(p.nom_affiche || pole);
  const objet = 'Nouveau dossier : ' + nom + ' invité';
  const corps = 'Bonjour,\n\nUn dossier final vient d’arriver par le lien d’invitation.\n\nPôle : ' + nom + '\nProjet : ' + projet + '\nEmail : ' + email + (lien ? '\nFiche : ' + lien : '') +
    '\n\nLa personne est déjà « Acceptée », avec le dossier final reçu. L’email « Dossier reçu » est prêt dans le Portail : relis le dossier, puis envoie-le.\n\nLe Portail';
  envoyerMail_({ to: reel ? a.join(',') : String(r.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + a.join(', ') + '] ') + objet, body: corps, name: String(r.edition || edition_().nom) });
}

function codePartageActif_() {
  return String(lireReglages_().code_partage_actif || 'OUI').trim().toUpperCase() !== 'NON';
}
// Retrouve la candidature d'un jeton. Retourne null si le jeton n'est pas valide ou si la candidature n'est plus « Accepté ».
// m2.22 : 2e type d'atelier (ex. « Immersion ») : gardé dans la colonne Formule de la personne (comme « Duo » pour les stands).
function typesAtelier_() {
  const r = lireReglages_();
  const actif = String(r.atelier_type2_actif || 'NON').trim().toUpperCase() === 'OUI';
  const questions = String(r.atelier_type2_questions || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 5);
  return { actif: actif, nom1: String(r.atelier_type1_nom || 'Découverte').trim() || 'Découverte', nom2: String(r.atelier_type2_nom || 'Immersion').trim() || 'Immersion', questions: questions,
    detail1: String(r.atelier_type1_detail || '').trim(), detail2: String(r.atelier_type2_detail || '').trim() };   // m2.56 : précisions montrées à la candidature
}
function typeAtelierDe_(d) {
  if (!d || d.pole !== 'Atelier') return null;
  const t = typesAtelier_();
  if (!t.actif || String(d.formule || '').trim() !== t.nom2) return null;
  return { nom: t.nom2, questions: t.questions };
}
function dossierPourJeton_(jeton) {
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 4).getValues();
  let id = '', rang = 0;
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === j) { id = String(l[i][1]); rang = i + 2; break; }
  if (!id) return null;
  const ligne = trouverSuivi_(id);
  if (!ligne || ligne['Pôle'] === POLE_BENEVOLE || ligne['Sélection'] !== 'Accepté' || CATEGORIES.indexOf(ligne['Pôle']) < 0) return null;
  return { id: id, pole: ligne['Pôle'], projet: ligne['Projet'], prenom: ligne['Prénom'], nom: ligne['Nom'], email: ligne['Email'], formule: ligne['Formule'], rang: rang };
}
function telephoneCandidature_(id) {
  try {
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (!f || f.getLastRow() < 2) return '';
    const l = f.getRange(2, 1, f.getLastRow() - 1, CANDIDATURES_HEADERS.length).getValues();
    const iId = CANDIDATURES_HEADERS.indexOf('id'), iTel = CANDIDATURES_HEADERS.indexOf('Téléphone');
    for (let i = 0; i < l.length; i++) if (String(l[i][iId]) === String(id)) return telFr_(l[i][iTel]);
  } catch (err) { /* pas de téléphone : le champ restera à remplir */ }
  return '';
}
// Appelée par le formulaire : renvoie de quoi pré-remplir le dossier. Message identique pour tout lien refusé.
// ---- Workshops : une ou deux interventions (forfait de 135 € ou de 185 €), avec une décision pour chacune.
// Les réponses viennent du formulaire de candidature ; les décisions sont gardées dans l'onglet « Interventions » (id, numéro, décision).
// La candidature est acceptée dès qu'une intervention l'est, et refusée seulement quand les deux le sont.
const ONGLET_INTERVENTIONS = 'Interventions';
const LIB_INTERVENTIONS = 'Combien d’interventions proposes-tu ?';
const LIB_MEME_ATELIER = 'La deuxième intervention est-elle la même que la première ?';
const LIB_DEUXIEME = 'Deuxième intervention : ';
const LIB_TITRE_ATELIER = 'Intitulé de l’atelier';
const DECISIONS_INTERVENTION = ['À étudier', 'Accepté', 'Refusé'];
function interventionsDecisions_(id) {
  const f = classeur_().getSheetByName(ONGLET_INTERVENTIONS), d = { 1: 'À étudier', 2: 'À étudier' };
  if (!f || f.getLastRow() < 2) return d;
  f.getRange(2, 1, f.getLastRow() - 1, 3).getValues().forEach(function (l) { if (String(l[0]) === String(id) && DECISIONS_INTERVENTION.indexOf(String(l[2])) >= 0 && (+l[1] === 1 || +l[1] === 2)) d[+l[1]] = String(l[2]); });
  return d;
}
function interventionsDe_(id, cand) {
  const c = cand || eqCandidature_(id);
  if (!c || c.pole !== 'Atelier') return null;
  const val = function (lib) { const x = (c.champs || []).filter(function (h) { return h.label === lib; })[0]; return x ? String(x.value) : ''; };
  const nombre = /^2/.test(val(LIB_INTERVENTIONS)) ? 2 : 1;   // une candidature plus ancienne, sans la question, compte pour une intervention
  const meme = nombre === 2 && val(LIB_MEME_ATELIER) === 'Oui';
  const dec = interventionsDecisions_(id), t1 = val(LIB_TITRE_ATELIER), t2 = meme ? t1 : val(LIB_DEUXIEME + LIB_TITRE_ATELIER);
  const items = [{ num: 1, titre: t1, meme: false, decision: dec[1] }];
  if (nombre === 2) items.push({ num: 2, titre: t2, meme: meme, decision: dec[2] });
  return { nombre: nombre, meme: meme, forfait: nombre === 2 ? '185 €' : '135 €', items: items };
}
function interventionsRetenues_(ligne) {
  if (!ligne || ligne['Pôle'] !== 'Atelier') return '';
  const i = interventionsDe_(String(ligne['id'] || ''));
  if (!i || i.nombre < 2) return '';
  const nom = function (x) { return '« ' + (x.titre || 'intervention ' + x.num) + ' »'; };
  const oui = i.items.filter(function (x) { return x.decision === 'Accepté'; }), non = i.items.filter(function (x) { return x.decision === 'Refusé'; });
  if (!oui.length) return '';
  if (oui.length === 2) return i.meme ? nom(oui[0]) + ' (deux interventions)' : nom(oui[0]) + ' et ' + nom(oui[1]);
  return nom(oui[0]) + (non.length ? ' (l’autre intervention n’est pas retenue)' : '');
}
// Enregistre la décision d'une intervention puis, si besoin, met la candidature à jour : Accepté dès qu'une est acceptée, Refusé quand les deux le sont.
function eqInterventionDecider_(id, num, valeur) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const n = +num;
  if (n !== 1 && n !== 2) return { ok: false, error: 'Intervention inconnue.' };
  if (DECISIONS_INTERVENTION.indexOf(valeur) < 0) return { ok: false, error: 'Décision inconnue.' };
  const info = interventionsDe_(id);
  if (!info) return { ok: false, error: 'Cette candidature n’est pas une candidature Workshops.' };
  if (n > info.nombre) return { ok: false, error: 'Cette candidature ne propose qu’une intervention.' };
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_INTERVENTIONS);
  if (!f) { f = classeur.insertSheet(ONGLET_INTERVENTIONS); f.appendRow(['Id', 'Intervention', 'Décision', 'Mis à jour']); }
  const quand = Utilisateur_formatDate_();
  let rang = 0;
  if (f.getLastRow() >= 2) f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(function (l, k) { if (String(l[0]) === String(id) && +l[1] === n) rang = k + 2; });
  if (rang) { f.getRange(rang, 3).setValue(valeur); f.getRange(rang, 4).setValue(quand); } else f.appendRow([String(id), n, valeur, quand]);
  const apres = interventionsDe_(id), decisions = apres.items.map(function (x) { return x.decision; });
  let cible = '';
  if (decisions.indexOf('Accepté') >= 0) cible = 'Accepté';
  else if (decisions.every(function (x) { return x === 'Refusé'; })) cible = 'Refusé';
  const ligne = trouverSuivi_(id);
  let statut = null;
  if (cible && ligne && ligne['Sélection'] !== cible) statut = eqStatut_(id, 'Sélection', cible);
  return { ok: !statut || statut.ok !== false, interventions: apres, statut_change: cible && statut ? cible : '', message: statut && statut.message, statuts: statut ? statut.statuts : eqStatuts_(trouverSuivi_(id)), email_pret: statut ? statut.email_pret : eqEmailPret_(id), emails: statut ? statut.emails : eqHistorique_(id) };
}
function Utilisateur_formatDate_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'); }
// ---- Inviter à nouveau (option premium) : des personnes ACCEPTÉES d'une autre édition, qui ont dit « oui » à être recontactées, reçoivent un lien personnel
// vers la candidature de l'édition en cours, déjà remplie. Les invitations sont gardées dans l'onglet « Invitations » de l'édition qui invite.
const ONGLET_INVITATIONS = 'Invitations';
const LIB_RECONTACT = 'Souhaites-tu être recontacté·e pour les prochaines éditions ?';
const INVITATIONS_ENTETES = ['Jeton', 'Édition d’origine', 'Id d’origine', 'Prénom', 'Nom', 'Email', 'Téléphone', 'Pôle', 'Projet', 'Envoyée le', 'Candidature reçue le', 'Statut'];
function feuilleInvitations_() {
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_INVITATIONS);
  if (!f) { f = classeur.insertSheet(ONGLET_INVITATIONS); f.appendRow(INVITATIONS_ENTETES); }
  return f;
}
function invitationsLire_() {
  const f = classeur_().getSheetByName(ONGLET_INVITATIONS);
  if (!f || f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, INVITATIONS_ENTETES.length).getValues().map(function (l, i) {
    return { ligne: i + 2, jeton: String(l[0]), source: String(l[1]), idSource: String(l[2]), prenom: String(l[3]), nom: String(l[4]), email: String(l[5]), telephone: String(l[6]), pole: String(l[7]), projet: String(l[8]), statut: String(l[11]) };
  });
}
function invitationPourJeton_(jeton) {
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  return invitationsLire_().filter(function (x) { return x.jeton === j; })[0] || null;
}
function invitationLookup_(data) {
  const inv = invitationPourJeton_(clean_(data.token));
  if (!inv) throw new Error("Cette invitation n'est plus valide. Demande un nouveau lien à l'organisation.");
  return { ok: true, prenom: inv.prenom, nom: inv.nom, email: inv.email, telephone: inv.telephone, pole: inv.pole, projet: inv.projet, edition: String(lireReglages_().edition || edition_().nom), statut: inv.statut };
}
function invitationMarquerRecue_(inv) {
  const f = feuilleInvitations_();
  f.getRange(inv.ligne, 11).setValue(Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'));
  f.getRange(inv.ligne, 12).setValue('Candidature reçue');
}
// Qui peut être invité depuis l'édition « sourceId » vers l'édition en cours : acceptés, avec un email, qui ont dit oui, hors liste noire, pas déjà invités ni déjà candidats.
function personnesInvitables_(sourceId) {
  const cible = edition_();
  if (!sourceId || sourceId === cible.id) throw new Error('Choisis une autre édition comme point de départ.');
  if (!editionsLire_().some(function (x) { return x.id === sourceId; })) throw new Error('Édition inconnue.');
  const exclus = { sans_accord: 0, liste_noire: 0, deja_invites: 0, deja_candidats: 0, sans_email: 0 };
  const dejaInvites = {}; invitationsLire_().forEach(function (x) { dejaInvites[x.email.toLowerCase()] = true; });
  const dejaCandidats = {}; (eqListe_().items || []).forEach(function (i) { if (i.email) dejaCandidats[String(i.email).toLowerCase()] = true; });
  let acceptes = [], accord = {}, listes = { doree: [], noire: [] };
  choisirEdition_(sourceId);
  try {
    acceptes = (eqListe_().items || []).filter(function (i) { return i.selection === 'Accepté'; });
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (f && f.getLastRow() >= 2) {
      const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0], col = entetes.indexOf(LIB_RECONTACT);
      if (col >= 0) f.getRange(2, 1, f.getLastRow() - 1, f.getLastColumn()).getValues().forEach(function (l) { accord[String(l[1])] = String(l[col]).trim() === 'Oui'; });
    }
    listes = eqListesBenevoles_();
  } finally { choisirEdition_(cible.id); }
  const items = [];
  acceptes.forEach(function (i) {
    const mail = String(i.email || '').trim().toLowerCase();
    if (!mail) { exclus.sans_email++; return; }
    if (!accord[String(i.id)]) { exclus.sans_accord++; return; }
    if (eqDansListe_(listes.noire, mail, (i.prenom || '') + ' ' + (i.nom || ''), i.telephone)) { exclus.liste_noire++; return; }   // m2.14 : par l'email, ou par le nom ; m2.23 : ou par le téléphone
    if (dejaInvites[mail]) { exclus.deja_invites++; return; }
    if (dejaCandidats[mail]) { exclus.deja_candidats++; return; }
    items.push({ id: String(i.id), prenom: i.prenom, nom: i.nom, email: i.email, telephone: i.telephone || '', pole: i.pole, projet: i.projet, doree: eqDansListe_(listes.doree, mail, (i.prenom || '') + ' ' + (i.nom || ''), i.telephone) });
  });
  return { items: items, exclus: exclus };
}
function invitationRendre_(modele, vars) {
  const remplir = function (t) { return String(t || '').replace(/\{prenom\}/g, vars.prenom).replace(/\{edition\}/g, vars.edition).replace(/\{lien_invitation\}/g, vars.lien); };
  const corps = remplir(modele.corps), objet = remplir(modele.objet);
  return { objet: enleverGras_(objet), texte: enleverGras_(corps), html: versHtml_(corps) };
}
function quotaEmails_() { try { return MailApp.getRemainingDailyQuota(); } catch (err) { return -1; } }
function invitationsLister_(sourceId) {
  if (!optionActive_('inviter')) return { ok: false, error: 'Cette fonction n’est pas activée pour ce Portail (option premium).' };
  const r = personnesInvitables_(sourceId);
  // Aperçu : l'email tel qu'il partira (même mise en page que les autres), avec la première personne de la liste.
  let apercu = null;
  try {
    const modele = lireTextes_()['invitation_nouvelle_edition'], reglages = lireReglages_(), base = String(reglages.lien_formulaire_final || '').trim() || 'https://exemple.fr/';
    if (modele) {
      const vu = invitationRendre_(modele, { prenom: r.items.length ? r.items[0].prenom : 'Prénom', edition: String(reglages.edition || edition_().nom), lien: base + (base.indexOf('?') >= 0 ? '&' : '?') + 'i=' + 'x'.repeat(8) });
      apercu = { objet: vu.objet, corps_html: vu.html };
    }
  } catch (errApercu) { apercu = null; }
  return { ok: true, items: r.items, exclus: r.exclus, quota: quotaEmails_(), cible: edition_().nom, apercu: apercu };
}
function invitationsEnvoyer_(sourceId, ids) {
  if (!optionActive_('inviter')) return { ok: false, error: 'Cette fonction n’est pas activée pour ce Portail (option premium).' };
  const demandes = (Array.isArray(ids) ? ids : []).map(String).slice(0, 300);
  if (!demandes.length) return { ok: false, error: 'Coche au moins une personne.' };
  const dispo = {}; personnesInvitables_(sourceId).items.forEach(function (i) { dispo[i.id] = i; });
  const choisies = demandes.filter(function (id) { return dispo[id]; }).map(function (id) { return dispo[id]; });
  if (!choisies.length) return { ok: false, error: 'Ces personnes ne peuvent pas (ou plus) être invitées.' };
  const restant = quotaEmails_();
  if (restant >= 0 && choisies.length > restant) return { ok: false, quota: restant, demande: choisies.length, error: 'Tu veux envoyer ' + choisies.length + ' emails, il en reste ' + restant + ' aujourd’hui (limite Google). Choisis moins de personnes, ou réessaie demain.' };
  const reglages = lireReglages_(), reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const modele = lireTextes_()['invitation_nouvelle_edition'];
  if (!modele) return { ok: false, error: 'Modèle introuvable : invitation_nouvelle_edition.' };
  const base = String(reglages.lien_formulaire_final || '').trim();
  if (!base) return { ok: false, error: 'Le lien du formulaire est vide : Mise en route, « Tester et ouvrir ».' };
  const f = feuilleInvitations_(), edNom = String(reglages.edition || edition_().nom), envoyes = [], erreurs = [];
  choisies.forEach(function (i) {
    const jeton = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
    const lien = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'i=' + jeton + (paramEdition_() ? '&' + paramEdition_() : '');
    const vu = invitationRendre_(modele, { prenom: i.prenom, edition: edNom, lien: lien });
    f.getRange(f.getLastRow() + 1, 1, 1, INVITATIONS_ENTETES.length).setNumberFormat('@').setValues([[jeton, edition_().id === sourceId ? '' : sourceId, i.id, i.prenom, i.nom, i.email, i.telephone, i.pole, i.projet, '', '', 'Préparée']]);
    const ligne = f.getLastRow();
    let statut = 'Envoyée', detail = '';
    try {
      if (/@example\.org$/i.test(i.email)) detail = 'Démonstration : email simulé.';
      else {
        const options = { to: reel ? i.email : String(reglages.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + i.email + '] ') + vu.objet, body: vu.texte, htmlBody: vu.html, name: String(reglages.nom_expediteur || FESTIVAL) };
        const polePersonne = lirePole_(i.pole);
        if (polePersonne && (polePersonne.email_reponse || polePersonne.email_referent)) options.replyTo = adresseReponse_(polePersonne);   // une réponse (STOP, une question) arrive chez la référente du pôle
        envoyerMail_(options);
        detail = reel ? '' : 'Mode TEST';
      }
    } catch (err) { statut = 'Erreur'; detail = String(err && err.message ? err.message : err); }
    f.getRange(ligne, 10).setValue(statut === 'Envoyée' ? Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') : '');
    f.getRange(ligne, 12).setValue(statut);
    try { journal_({ id: i.id, 'Projet': i.projet, 'Email': i.email }, 'invitation_nouvelle_edition', statut === 'Envoyée' ? 'Envoyé' : 'Erreur', detail); } catch (errJ) { Logger.log('Journal invitation : ' + errJ.message); }
    (statut === 'Envoyée' ? envoyes : erreurs).push(i.email);
  });
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Invitations', edition_().nom, envoyes.length + ' envoyée(s), ' + erreurs.length + ' en erreur, depuis ' + sourceId);
  return { ok: erreurs.length === 0, envoyees: envoyes.length, erreurs: erreurs.length, mode: reel ? 'REEL' : 'TEST', quota: quotaEmails_(), error: erreurs.length ? erreurs.length + ' email(s) en erreur : regarde le Journal des emails.' : '' };
}
// ---- Contrat signé des bénévoles : un lien personnel (?c=…) dans l'email de bienvenue ouvre une page où l'on dépose une photo ou un PDF.
// Le fichier est rangé dans le dossier Drive du bénévole ; l'onglet « Contrats signés bénévoles » garde la date et le lien.
const ONGLET_CONTRATS_BENEVOLES = 'Contrats signés bénévoles';
function benevolePourJeton_(jeton) {
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 2).getValues();
  let id = '';
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === j) { id = String(l[i][1]); break; }
  if (!id) return null;
  const ligne = trouverSuivi_(id);
  if (!ligne || ligne['Pôle'] !== POLE_BENEVOLE || ligne['Sélection'] !== 'Accepté') return null;
  return { id: id, prenom: String(ligne['Prénom'] || ''), nom: String(ligne['Nom'] || ''), email: String(ligne['Email'] || '') };
}
function lienContratBenevole_(id, base) {
  const b = String(base || '').trim();
  if (!b) return '';
  return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'c=' + jetonDossier_(id) + (paramEdition_() ? '&' + paramEdition_() : '');
}
function contratsBenevolesIndex_() {
  const f = classeur_().getSheetByName(ONGLET_CONTRATS_BENEVOLES), index = {};
  if (!f || f.getLastRow() < 2) return index;
  f.getRange(2, 1, f.getLastRow() - 1, 5).getValues().forEach(function (l, i) { index[String(l[0])] = { nom: String(l[1]), fichierId: String(l[2]), date: String(l[3]), url: String(l[4]), ligne: i + 2 }; });
  return index;
}
function contratBenevoleRecu_(id) { return contratsBenevolesIndex_()[String(id)] || null; }
function contratBenevoleDeposer_(data) {
  const b = benevolePourJeton_(clean_(data.token));
  if (!b) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const contenu = String(data.contenu || '');
  const mime = /^data:(application\/pdf|image\/jpeg|image\/png);base64,/.exec(contenu);
  if (!mime) throw new Error('Envoie un PDF ou une photo (JPG ou PNG).');
  if (contenu.length > 14000000) throw new Error('Le fichier est trop lourd : 10 Mo au maximum.');
  const classeur = classeur_(), racine = racineEdition_();
  const existant = existingRow_(classeur, 'Bénévoles', b.id);
  const nomComplet = (b.prenom + ' ' + b.nom).trim() || 'benevole';
  const dossier = (existant && existant.drive_folder && folderFromUrl_(existant.drive_folder)) || subfolder_(categoryFolder_(racine, 'Bénévole'), folderName_('Bénévole', nomComplet));
  const ext = mime[1] === 'application/pdf' ? '.pdf' : (mime[1] === 'image/png' ? '.png' : '.jpg');
  const fichier = saveData_(dossier, contenu, 'contrat-signe-' + slug_(nomComplet) + ext, mime[1], false);
  const url = 'https://drive.google.com/file/d/' + fichier.id + '/view';
  let f = classeur.getSheetByName(ONGLET_CONTRATS_BENEVOLES);
  if (!f) { f = classeur.insertSheet(ONGLET_CONTRATS_BENEVOLES); f.appendRow(['Id', 'Fichier', 'Fichier Drive', 'Reçu le', 'Lien']); }
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const avant = contratBenevoleRecu_(b.id);
  if (avant) { try { DriveApp.getFileById(avant.fichierId).setTrashed(true); } catch (err) { /* déjà supprimé */ } f.deleteRow(avant.ligne); }   // un seul contrat par bénévole : le dernier envoi remplace l'autre
  f.appendRow([String(b.id), 'contrat-signe-' + slug_(nomComplet) + ext, fichier.id, quand, url]);
  return { ok: true, recu_le: quand };
}
// Relance : un email prêt à partir qui redonne le lien d'envoi. Rien n'est envoyé si le contrat est déjà reçu.
function benevoleContratRelancer_(id) {
  const ligne = trouverSuivi_(id);
  if (!ligne || ligne['Pôle'] !== POLE_BENEVOLE) return { ok: false, error: 'Bénévole introuvable.' };
  if (ligne['Sélection'] !== 'Accepté') return { ok: false, error: "Ce bénévole n'est pas accepté : il n'y a rien à relancer." };
  if (contratBenevoleRecu_(id)) return { ok: false, error: 'Le contrat signé de ce bénévole est déjà reçu.' };
  const prepare = preparerEmail_('benevole_contrat_relance', ligne, false);
  if (!prepare.ligneJournal || prepare.statut !== 'À envoyer') return { ok: false, error: prepare.erreur || prepare.alerte || 'Email impossible à préparer pour le moment.' };
  envoyerLigneJournal_(prepare.ligneJournal);
  return { ok: true };
}
// ---- Brouillon du dossier final : les réponses écrites sont enregistrées sous le lien personnel, pour reprendre plus tard (les fichiers ne sont pas gardés).
const ONGLET_BROUILLONS = 'Brouillons dossier';
const BROUILLON_MAX = 45000;   // une cellule de Sheet garde 50 000 caractères
function brouillonFeuille_(creer) {
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_BROUILLONS);
  if (!f && creer) { f = classeur.insertSheet(ONGLET_BROUILLONS); f.appendRow(['Id', 'Mis à jour', 'Brouillon']); }
  return f;
}
function brouillonRang_(f, id) {
  if (!f || f.getLastRow() < 2) return 0;
  const ids = f.getRange(2, 1, f.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}
function brouillonLire_(id) {
  const f = brouillonFeuille_(false), rang = brouillonRang_(f, id);
  if (!rang) return null;
  const l = f.getRange(rang, 1, 1, 3).getValues()[0];
  try { return { date: String(l[1] || ''), donnees: JSON.parse(String(l[2] || '{}')) }; } catch (err) { return null; }
}
function brouillonEcrire_(id, donnees) {
  const texte = JSON.stringify(donnees || {});
  if (texte.length > BROUILLON_MAX) throw new Error('Le brouillon est trop long pour être enregistré. Raccourcis un texte ou envoie ton dossier.');
  const f = brouillonFeuille_(true), rang = brouillonRang_(f, id);
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  if (rang) { f.getRange(rang, 2).setValue(quand); f.getRange(rang, 3).setValue(texte); } else f.appendRow([String(id), quand, texte]);
  return quand;
}
function brouillonSupprimer_(id) {
  const f = brouillonFeuille_(false), rang = brouillonRang_(f, id);
  if (rang) f.deleteRow(rang);
}
function brouillonDossier_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (typeof data.brouillon !== 'object' || !data.brouillon || Array.isArray(data.brouillon)) throw new Error('Rien à enregistrer.');
  return { ok: true, enregistre_le: brouillonEcrire_(d.id, data.brouillon) };
}
function rechercherDossier_(data) {
  const r = rechercherDossierBase_(data);
  if (r && r.ok) { try { const d = dossierPourJeton_(data.token), b = d ? brouillonLire_(d.id) : null; if (b) { r.brouillon = b.donnees; r.brouillon_le = b.date; } if (d) { const ta = typeAtelierDe_(d); if (ta) r.type_atelier = ta;   /* m2.22 */ r.envois = envoisListe_(d.id); r.recu = dossierRecuResume_(d); if (!r.recu) { try { const pa = passerelleDispo_(d); if (pa) r.passerelle = pa; } catch (ep) { Logger.log('Passerelle : ' + ep.message); } }   /* m2.46 */ const iv = inviteRegles_(d.pole); r.invite = { possible: iv.possible, limite: iv.texte, passee: iv.passee }; } } catch (err) { Logger.log('Brouillon : ' + err.message); } }
  return r;
}
function rechercherDossierBase_(data) {
  const d = dossierPourJeton_(data.token);
  if (!d) return { ok: false, error: "Ce lien n'est pas valide. Demande un nouveau lien à ta référente." };
  const parEquipe = data.par ? remplirTicketLire_(data.par, d.id) : null;   // m2.7 : l'équipe remplit à sa place
  return { ok: true, version: VERSION, par_equipe: parEquipe ? parEquipe.par : '', ouvert: parEquipe ? true : estOuvert_('formulaire_final_ouvert'), message_ferme: messageFerme_('formulaire_final'), pole: d.pole, projet: String(d.projet || ''), prenom: String(d.prenom || ''), nom: String(d.nom || ''), email: String(d.email || ''), telephone: telephoneCandidature_(d.id), contacts: { fab: String(lireReglages_().contact_fab || '') } };
}
// Note la date du premier dépôt dans l'onglet des liens (utile pour savoir qui a déjà rempli son dossier).
function marquerJetonUtilise_(rang) {
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  if (!f || !rang) return;
  const cellule = f.getRange(rang, 4);
  if (!String(cellule.getValue() || '').trim()) cellule.setNumberFormat('@').setValue(Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'));
}
// Dossier final reçu pour une candidature déjà suivie : on met à jour SA ligne (pas de doublon) et l'accusé part comme d'habitude.
function marquerDossierFinalRecu_(ligne, dossierUrl, preparerEmailRecu) {
  const feuille = feuilleSuivi_();
  const colonne = function (nom) { return SUIVI_HEADERS.indexOf(nom) + 1; };
  const pole = lirePole_(ligne['Pôle']);
  const payant = String(pole.payant || '').toUpperCase() === 'OUI';
  if (['', 'Non reçu', 'À compléter'].indexOf(String(ligne['Dossier final'])) >= 0) feuille.getRange(ligne._row, colonne('Dossier final')).setValue('Reçu');
  if (payant && ['', 'Non concerné'].indexOf(String(ligne['Paiement'])) >= 0) feuille.getRange(ligne._row, colonne('Paiement')).setValue('À vérifier');
  const notes = String(ligne['Notes'] || '');
  if (dossierUrl && notes.indexOf(dossierUrl) < 0) feuille.getRange(ligne._row, colonne('Notes')).setValue((notes ? notes + '\n' : '') + 'Dossier final : ' + dossierUrl);
  if (preparerEmailRecu) preparerEmail_('final_recu', lireLigneSuivi_(feuille, ligne._row), false);   // m2.7 : prêt, envoyé par la référente
}

// Réponse d'une candidature à une question (par le texte de la question). Vide si introuvable.
function reponseCandidature_(id, label) {
  try {
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (!f || f.getLastRow() < 2) return '';
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
    const iId = entetes.indexOf('id');
    // Plusieurs libellés possibles (ancien et nouveau) : on prend la première réponse non vide parmi leurs colonnes.
    const colonnes = (Array.isArray(label) ? label : [label]).map(function (lb) { return entetes.indexOf(lb); }).filter(function (k) { return k >= 0; });
    if (iId < 0 || !colonnes.length) return '';
    const l = f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues();
    for (let i = 0; i < l.length; i++) {
      if (String(l[i][iId]) !== String(id)) continue;
      for (let k = 0; k < colonnes.length; k++) { const v = String(l[i][colonnes[k]] || '').trim(); if (v) return v; }
      return '';
    }
  } catch (err) { /* introuvable : l'offre 1 sert par défaut */ }
  return '';
}
function offrePole_(ligne, pole) {
  if (ligne['Pôle'] !== 'Restauration') return null;
  if (/dessert|glace/i.test(ligne.__food_type !== undefined ? String(ligne.__food_type) : reponseCandidature_(ligne['id'], ['Catégorie de ton food truck', 'Catégorie de ton activité']))) return { montant: pole.montant2, lien: pole.lien2, nom: 'Food truck desserts et glaces' };
  return { montant: pole.montant, lien: pole.lien, nom: 'Food truck repas' };
}

function construireEmail_(cle, ligne) {
  const reglages = lireReglages_();
  const estBenevole = ligne['Pôle'] === POLE_BENEVOLE;
  // m2.59 : une personne qui a rempli en anglais reçoit la version anglaise (du pôle, sinon commune) ; sans version anglaise, le français.
  const enAnglais = !estBenevole && ligne['id'] && langueDe_(ligne['id']) === 'en';
  const modeleEn = enAnglais ? ((lireTextesPole_()[ligne['Pôle'] + '|' + cle + '_en']) || lireTextes_()[cle + '_en'] || null) : null;
  const modele = modeleEn || (!estBenevole && lireTextesPole_()[ligne['Pôle'] + '|' + cle]) || lireTextes_()[cle];
  if (!modele) return { erreur: 'Modèle introuvable : ' + cle };
  const pole = estBenevole
    ? { trouve: true, payant: '', montant: '', montant_duo: '', lien: '', referent: '', email_referent: String(reglages.email_benevoles || '').trim(), conditions: '' }
    : lirePole_(ligne['Pôle']);
  if (!pole.trouve) return { erreur: 'Pôle « ' + ligne['Pôle'] + ' » introuvable dans l\'onglet Pôles. Écrire le nom comme dans la colonne Pôle.' };
  // Food trucks : repas ou desserts et glaces, selon la réponse de la candidature (deux montants, deux liens).
  const offre = estBenevole ? null : offrePole_(ligne, pole);
  if (offre) { pole.montant = offre.montant; pole.lien = offre.lien; }
  const payant = String(pole.payant || '').toUpperCase() === 'OUI';
  const duo = String(ligne['Formule'] || '').trim() === 'Duo';
  // Email d'acceptation : lien personnel du dossier final (le code partagé n'est ajouté que s'il est encore accepté).
  // m2.21 : aperçu avant que la personne existe (« Ajouter une personne ») : le lien personnel est remplacé par {lien_personnel}, rempli à l'envoi.
  const lienPerso = ligne.__lien_apercu ? String(ligne.__lien_apercu) : (((cle === 'acceptee' || cle === 'relance_dossier' || cle === 'complement_pole') && !estBenevole && ligne['id']) ? lienFinalPour_(ligne['id'], reglages.lien_formulaire_final) : '');
  const codeAcces = (lienPerso && String(reglages.code_partage_actif || 'OUI').trim().toUpperCase() === 'NON') ? '' : ACCESS_CODE;
  const vars = {
    prenom: ligne['Prénom'], projet: ligne['Projet'], pole: nomAffiche_(ligne['Pôle']), email: ligne['Email'],
    montant: formaterMontant_(duo && String(pole.montant_duo || '').trim() ? pole.montant_duo : pole.montant),
    lien_hello_asso: pole.lien, infos_virement: pole.virement, conditions_pole: pole.conditions,
    __virement: String(pole.paiement_mode || '').toLowerCase() === 'virement',   // m2.10
    contact_referent: pole.referent ? pole.referent + (pole.email_referent ? ' (' + pole.email_referent + ')' : '') : '',
    edition: reglages.edition || FESTIVAL, lien_final: lienPerso || reglages.lien_formulaire_final, code_acces: codeAcces,
    date_limite: reglages.date_limite_dossier, date_reponses: reglages.date_reponses,
    interventions_retenues: interventionsRetenues_(ligne),
    manquants: cle === 'complement_pole' && ligne['id'] ? (function () { try { return (PropertiesService.getScriptProperties().getProperty(cleProp_('manq_' + ligne['id'])) || '').split('\n').filter(Boolean).map(function (x) { return '• ' + x; }).join('\n'); } catch (e) { return ''; } })() : '',   // m2.73
    limite_invite: (cle === 'final_recu' && !estBenevole) ? (function () { const x = inviteRegles_(String(ligne['Pôle'])); return x.possible && x.texte ? x.texte : ''; })() : '',
    lien_modif_invite: (cle === 'final_recu' && !estBenevole && ligne['id'] && inviteRegles_(String(ligne['Pôle'])).possible && !inviteRegles_(String(ligne['Pôle'])).passee) ? lienFinalPour_(ligne['id'], reglages.lien_formulaire_final) : '',
    lien_contrat_benevole: estBenevole ? lienContratBenevole_(ligne['id'], reglages.lien_formulaire_final) : '',
    lien_faq: reglages.lien_faq, lien_infos_pratiques: reglages.lien_infos_pratiques, lien_whatsapp: estBenevole ? reglages.lien_whatsapp_benevoles : (pole.whatsapp || reglages.lien_whatsapp),
    a_preparer: estBenevole ? '' : ((modeleEn && String(pole.a_preparer_en || '').trim()) || texteAPreparer_(ligne['Pôle'], pole, payant)),   // m2.59 : « À préparer » en anglais pour la version anglaise
    nb_etapes: payant ? '3' : '2',
    __contrat: (cle === 'acceptee' && !estBenevole && (!!ligne.__contrat_apercu || !!lireContratPersonne_(ligne['id']))),
    __invitee: String(ligne['Origine'] || '') === 'Invitée'
  };
  const artiste = ligne['Pôle'] === 'Artiste';
  const objet = remplirTexte_(modele.objet, vars, payant, artiste);
  const corps = remplirTexte_(modele.corps, vars, payant, artiste);
  const manquants = objet.manquants.concat(corps.manquants.filter(function (m) { return objet.manquants.indexOf(m) < 0; }));
  const optionnels = objet.optionnels.concat(corps.optionnels.filter(function (m) { return objet.optionnels.indexOf(m) < 0; }));
  if (manquants.length) {
    return { manquants: manquants.slice(), erreur: 'À compléter : ' + manquants.map(function (m) { return EMPLACEMENT_CHAMP[m] || m; }).join(' ; ') + ' (pôle : ' + ligne['Pôle'] + '). Remplis-le dans la Mise en route du Portail.' + (offre && offre.nom === 'Food truck desserts et glaces' ? ' Pour les desserts et glaces, ce sont le deuxième montant et le deuxième lien du pôle.' : '') };
  }
  if (!ligne['Email']) return { erreur: 'Adresse email du participant absente.' };
  corps.texte = ajoutsEmail_(cle, corps.texte, ligne, estBenevole, lienPerso, reglages, !!modeleEn);   // m2.54 ; m2.59 : en anglais
  const reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const destinataire = reel ? ligne['Email'] : (reglages.email_test || Session.getEffectiveUser().getEmail());
  const options = { to: destinataire, subject: (reel ? '' : '[TEST pour ' + ligne['Email'] + '] ') + enleverGras_(vars.__invitee ? objet.texte.replace('Ta candidature est retenue', 'Ta place est confirmée') : objet.texte), body: enleverGras_(corps.texte), htmlBody: versHtml_(corps.texte), name: reglages.nom_expediteur || FESTIVAL };
  if (pole.email_reponse || pole.email_referent) options.replyTo = adresseReponse_(pole);   // m2.10 : plusieurs personnes : la première reçoit les réponses
  return { options: options, reel: reel, optionnels: optionnels };
}

// ---------- Mise en forme : **gras** devient du gras dans l'email, les liens deviennent cliquables ----------
// Version texte : « : [bouton](adresse) » devient « : adresse », un bouton seul devient « bouton : adresse ».
function enleverGras_(t) { return String(t).replace(/!\[[^\]\n]*\]\(https:\/\/[^)\s]+\)\n*/g, '').replace(/\*\*/g, '').replace(/: \[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, ': $2').replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 : $2'); }

// ---- Couleurs et logo des emails, lus une fois par exécution (Habillage). Un logo « nom de fichier » est complété avec l'adresse du Portail (lien_portail).
function themeEmail_() {
  if (typeof MEMO !== 'undefined' && MEMO.themeEmail) return MEMO.themeEmail;
  let r = {}, h = { couleurs: HABILLAGE_DEFAUT, logo: '' };
  try { r = lireReglages_(); h = habillage_(r); } catch (err) { /* réglages illisibles : couleurs du Portail */ }
  let logo = '';
  if (h.logo && String(r.logo_dans_emails || 'OUI').trim().toUpperCase() !== 'NON') {
    if (/^https:\/\//i.test(h.logo)) logo = h.logo;
    else {
      const base = String(r.lien_portail || '').trim().replace(/[^\/]*$/, '');
      if (/^https:\/\//i.test(base)) logo = base + h.logo.replace(/^\.?\//, '');
    }
  }
  const c = h.couleurs;
  const defaut = c.principale === HABILLAGE_DEFAUT.principale && c.secondaire === HABILLAGE_DEFAUT.secondaire && c.accent === HABILLAGE_DEFAUT.accent;
  // Couleurs du Portail : les emails gardent exactement leur look d'avant. Couleurs du client : boutons et titres dans sa couleur principale, barre dans ses 3 couleurs.
  const t = defaut
    ? { p: '#8E3DA6', titre: '#6B2C91', a: '#D6248C', barre: 'background:#8E3DA6;background-image:linear-gradient(90deg,#D6248C,#8E3DA6,#2BB8C4,#E0A93B,#F0663C)', logo: logo, alt: String(h.nom_edition || FESTIVAL) }
    : { p: c.principale, titre: c.principale, a: c.accent, barre: 'background:' + c.principale + ';background-image:linear-gradient(90deg,' + c.principale + ',' + c.secondaire + ',' + c.accent + ')', logo: logo, alt: String(h.nom_edition || FESTIVAL) };
  if (typeof MEMO !== 'undefined') MEMO.themeEmail = t;
  return t;
}

function versHtml_(texte, sansBandeau) {
  const th = themeEmail_();
  let html = String(texte).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  // ![texte](https://adresse) : une image (le logo), protégée des règles de liens qui suivent
  const images = [];
  html = html.replace(/!\[([^\]\n]*)\]\((https:\/\/[^)\s]+)\)\n*/g, function (m, alt, adresse) {
    images.push('<img src="' + adresse + '" alt="' + alt + '" width="110" style="display:block;border:0;margin:0 0 16px">');
    return '\u0003' + (images.length - 1) + '\u0004';
  });
  // [Texte](adresse) : un bouton lisible à la place d'un long lien
  const boutons = [];
  html = html.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, function (m, libelle, adresse) {
    boutons.push('<a href="' + adresse + '" style="display:inline-block;background:' + th.p + ';color:#ffffff;padding:9px 16px;border-radius:999px;text-decoration:none;font-weight:bold">' + libelle + '</a>');
    return '\u0001' + (boutons.length - 1) + '\u0002';
  });
  html = html.replace(/(https?:\/\/[^\s<]+)/g, function (m) {
    const fin = (m.match(/[.,;:!?)]+$/) || [''])[0];
    const url = m.substring(0, m.length - fin.length);
    return '<a href="' + url + '" style="color:' + th.p + '">' + url + '</a>' + fin;
  });
  html = html.replace(/\u0001(\d+)\u0002/g, function (m, k) { return boutons[Number(k)]; });
  html = html.replace(/\u0003(\d+)\u0004/g, function (m, k) { return images[Number(k)]; });
  // Mise en page : un titre en gras seul sur sa ligne devient un titre, « 1. » une étape numérotée, une ligne vide un espace (au lieu d'un mur de texte).
  const morceaux = [];
  html.split('\n').forEach(function (l) {
    const t = l.trim();
    if (!t) morceaux.push({ k: 'vide' });
    else if (/^<b>[^<]+<\/b>$/.test(t)) morceaux.push({ k: 'titre', h: t.replace(/^<b>|<\/b>$/g, '') });
    else if (/^\d\. /.test(t)) morceaux.push({ k: 'etape', n: t.charAt(0), h: t.slice(3) });
    else morceaux.push({ k: 'texte', h: l });
  });
  let rendu = '', avant = '';
  morceaux.forEach(function (m) {
    if (m.k === 'vide') { if (avant !== 'vide' && avant !== '') rendu += '<div style="height:10px"></div>'; avant = 'vide'; return; }
    if (m.k === 'titre') rendu += '<div style="font-size:16px;font-weight:bold;color:' + th.titre + ';margin:18px 0 8px;padding-left:10px;border-left:4px solid ' + th.a + '">' + m.h + '</div>';
    else if (m.k === 'etape') rendu += '<div style="margin:6px 0"><span style="display:inline-block;width:24px;height:24px;line-height:24px;border-radius:12px;background:' + th.p + ';color:#ffffff;text-align:center;font-weight:bold;margin-right:10px">' + m.n + '</span>' + m.h + '</div>';
    else rendu += (avant === 'texte' ? '<br>' : '') + m.h;
    avant = m.k;
  });
  html = rendu;
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1C1B3A;max-width:560px">' +
    (sansBandeau ? '' : (th.logo && !images.length ? '<img src="' + th.logo + '" alt="' + th.alt.replace(/"/g, '&quot;') + '" width="120" style="display:block;border:0;max-width:120px;height:auto;margin:0 0 14px">' : '') +
      '<div style="height:6px;border-radius:3px;' + th.barre + ';margin-bottom:18px"></div>') +
    html + '</div>';
}

function majDernierEmail_(suivi, numeroLigne, texte, date) {
  suivi.getRange(numeroLigne, SUIVI_HEADERS.indexOf('Dernier email') + 1).setValue(texte);
  suivi.getRange(numeroLigne, SUIVI_HEADERS.indexOf('Date du dernier email') + 1).setValue(date);
}

// Envoie l'email prêt de cette ligne (case « Envoyer l'email »). Retourne null s'il n'y en a pas.
// Un envoi « En cours » depuis plus de ce délai est signalé comme interrompu : on ne le renvoie JAMAIS tout seul.
const DELAI_ENVOI_INTERROMPU_MIN = 10;
function heureCourte_(d) { return Utilities.formatDate(d instanceof Date ? d : new Date(d), 'Europe/Paris', 'HH:mm:ss'); }
function etatEnvoiEnCours_(l) {
  const debut = l[0] instanceof Date ? l[0] : new Date(l[0]);
  const heure = isNaN(debut.getTime()) ? '' : heureCourte_(debut);
  const age = isNaN(debut.getTime()) ? 0 : (Date.now() - debut.getTime()) / 60000;
  if (age > DELAI_ENVOI_INTERROMPU_MIN) return { statut: 'Interrompu', interrompu: true, depuis: heure, detail: 'Envoi commencé à ' + heure + ' et jamais terminé. Vérifie la boîte d’envoi du compte du festival : si l’email n’est pas parti, prépare un renvoi. Rien n’est renvoyé automatiquement.' };
  return { statut: 'En cours', interrompu: false, depuis: heure, detail: 'Un envoi est déjà en cours pour cet email (commencé à ' + heure + '). Patiente un instant et ne le relance pas.' };
}
function envoiEnCoursPour_(id) {
  let trouve = null;
  journalValeurs_().forEach(function (l) { if (l[1] === id && l[6] === 'En cours') trouve = l; });
  return trouve ? etatEnvoiEnCours_(trouve) : null;
}
function envoyerPourLigne_(ligne, surcharge, verrou) {
  const prets = emailsEnAttente_().filter(function (e) { return e.id === ligne.id; });
  if (!prets.length) return envoiEnCoursPour_(ligne.id);
  return envoyerLigneJournal_(prets[prets.length - 1].numero, surcharge, verrou, ligne);
}

// Prépare l'email : rien ne part. Un email déjà prêt pour la même personne est remplacé.
function preparerEmail_(cle, ligne, renvoi) {
  const email = construireEmail_(cle, ligne);
  if (email.erreur) {
    if (ligne._row) majAlerte_(feuilleSuivi_(), ligne._row, "Email « " + cle + " » impossible : " + email.erreur);
    return journal_(ligne, cle, 'Erreur', email.erreur);
  }
  annulerPourId_(ligne.id, 'Remplacé par un autre email');
  if (ligne._row) majAlerte_(feuilleSuivi_(), ligne._row, '');
  return journal_(ligne, cle, 'À envoyer', renvoi ? 'Renvoi demandé' : '');
}

function annulerPourId_(id, raison) {
  const journal = classeur_().getSheetByName(P_TABS.JOURNAL);
  if (!journal || journal.getLastRow() < 2) return;
  journalValeurs_().forEach(function (l, i) {
    if (l[1] === id && estEnAttente_(l[6])) { journal.getRange(i + 2, 7, 1, 2).setValues([['Annulé', raison]]); l[6] = 'Annulé'; l[7] = raison; }
  });
}

// Quel email déclenche ce statut ? Les bénévoles ont leurs propres textes (benevole_...), et seulement pour la Sélection.
function cleEmailPour_(ligne, piste, valeur) {
  const cle = (EMAIL_PAR_STATUT[piste] || {})[valeur];
  if (!cle) return '';
  if (ligne['Pôle'] === POLE_BENEVOLE) return piste === 'Sélection' ? 'benevole_' + cle : '';
  return cle;
}

function estEnAttente_(statut) { return statut === 'À envoyer' || statut === 'En attente'; }

// Mémos valables pour UNE exécution (chaque appel du Portail en est une) : on ne relit pas dix fois les mêmes onglets.
let MEMO_EXEC = { suiviVerifie: false, journal: null };
function reinitialiserMemosExecution_() { MEMO_EXEC = { suiviVerifie: false, journal: null }; }
// Un Journal plus ancien n'a que 8 colonnes : on ajoute « Contenu envoyé » (une seule fois par exécution).
function journalAssurerColonnes_(j) {
  if (!j || MEMO_EXEC.journalColonnes) return;
  MEMO_EXEC.journalColonnes = true;
  const n = JOURNAL_HEADERS.length;
  if (j.getMaxColumns() < n) j.insertColumnsAfter(j.getMaxColumns(), n - j.getMaxColumns());
  if (j.getLastColumn() < n) j.getRange(1, 1, 1, n).setValues([JOURNAL_HEADERS]);   // en-têtes seulement si les colonnes manquaient
}
function journalValeurs_() {
  if (MEMO_EXEC.journal) return MEMO_EXEC.journal;
  const j = classeur_().getSheetByName(P_TABS.JOURNAL);
  journalAssurerColonnes_(j);
  MEMO_EXEC.journal = (!j || j.getLastRow() < 2) ? [] : j.getRange(2, 1, j.getLastRow() - 1, JOURNAL_HEADERS.length).getValues();
  return MEMO_EXEC.journal;
}
function journalInvalider_() { MEMO_EXEC.journal = null; }
// Après nos propres écritures on met le mémo à jour sur place (pas besoin de relire tout le Journal).
function journalMajMemo_(numero, col, valeurs) {
  const m = MEMO_EXEC.journal;
  if (!m || !m[numero - 2]) return;
  valeurs.forEach(function (v, i) { m[numero - 2][col - 1 + i] = v; });
}

function trouverSuivi_(id) {
  const feuille = feuilleSuivi_();
  if (feuille.getLastRow() < 2) return null;
  const ids = feuille.getRange(2, 1, feuille.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) return lireLigneSuivi_(feuille, i + 2);
  return null;
}

// Envoie réellement l'email d'une ligne du Journal et met la ligne à jour.
// surcharge (facultatif) : { objet, corps, base } = texte modifié à la main pour CET envoi seulement.
function envoyerLigneJournal_(numero, surcharge, verrou, ligneConnue) {
  const journal = classeur_().getSheetByName(P_TABS.JOURNAL);
  journalAssurerColonnes_(journal);
  const l = journal.getRange(numero, 1, 1, JOURNAL_HEADERS.length).getValues()[0];
  if (l[6] === 'En cours') return etatEnvoiEnCours_(l);   // jamais deux envois du même email
  const id = l[1], cle = l[4], renvoi = String(l[7]).indexOf('Renvoi') === 0;
  const ligne = (ligneConnue && ligneConnue.id === id) ? ligneConnue : trouverSuivi_(id);
  const reprendre = function () { if (verrou) verrou.reprendre(); };
  let statut = 'Envoyé', detail = '', mode = 'TEST', contenuEnvoye = '';   // contenuEnvoye : objet + texte vraiment partis, gardés dans le Journal
  const t0 = Date.now();
  let tContrat = 0, tEnvoi = 0;
  if (!ligne) { statut = 'Erreur'; detail = 'Ligne introuvable dans Suivi.'; }
  else {
    // 1) On réserve : la ligne passe « En cours » (avec l'heure) AVANT la partie lente. Une 2e exécution (case cochée, menu, 2e clic) la voit et n'envoie rien.
    journal.getRange(numero, 1, 1, 1).setValue(new Date());
    const texteEnCours = 'Envoi commencé à ' + heureCourte_(new Date());
    journal.getRange(numero, 7, 1, 2).setValues([['En cours', texteEnCours]]);
    journalMajMemo_(numero, 1, [new Date()]); journalMajMemo_(numero, 7, ['En cours', texteEnCours]);
    if (verrou) verrou.liberer();   // 2) la partie lente (contrat sur Drive, envoi) ne bloque ni le Portail ni le formulaire public
    try {
      const email = construireEmail_(cle, ligne);
      if (email.erreur) { statut = 'Erreur'; detail = email.erreur; }
      else {
        mode = email.reel ? 'REEL' : 'TEST';
        const tC = Date.now();
        const manqueContrat = preparerContratJoint_(cle, ligne, email);
        tContrat = Date.now() - tC;
        if (manqueContrat) {
          // Rien ne part : la ligne retrouve exactement son état d'avant et pourra être envoyée dès que le contrat sera ajouté.
          journal.getRange(numero, 1, 1, 1).setValue(l[0]);
          journal.getRange(numero, 7, 1, 2).setValues([[l[6], l[7]]]);
          journalMajMemo_(numero, 1, [l[0]]); journalMajMemo_(numero, 7, [l[6], l[7]]);
          reprendre();
          if (ligne._row) majAlerte_(feuilleSuivi_(), ligne._row, 'Contrat à ajouter avant d\'envoyer l\'acceptation');
          return { statut: 'Bloqué', detail: manqueContrat };
        }
        else if (email.reel && !renvoi && dejaEnvoye_(id, cle)) { statut = 'Ignoré'; detail = 'Déjà envoyé. Utiliser Renvoyer pour forcer.'; }
        else if (/@example\.org$/i.test(String(ligne['Email'] || ''))) { statut = 'Envoyé'; detail = 'Démonstration : email simulé, rien n\'est parti.'; contenuEnvoye = contenuJournal_(email.options.subject, email.options.body); }
        else if (MailApp.getRemainingDailyQuota() < 1) { statut = 'En attente'; detail = 'Limite quotidienne Google atteinte. Renvoyer demain.'; }
        else {
          let modifie = false;
          if (surcharge) {
            if (surcharge.base !== email.options.body) { statut = 'Erreur'; detail = "L'email a changé depuis son affichage : rouvre la fiche et recommence."; }
            else {
              email.options.subject = (email.reel ? '' : '[TEST pour ' + ligne['Email'] + '] ') + surcharge.objet;
              email.options.body = surcharge.corps;
              email.options.htmlBody = versHtml_(surcharge.corps);
              modifie = true;
            }
          }
          if (statut !== 'Erreur') {
            const tE = Date.now();
            try { envoyerMail_(email.options); contenuEnvoye = contenuJournal_(email.options.subject, email.options.body); detail = (email.reel ? '' : 'Mode TEST') + (modifie ? (email.reel ? '' : ' - ') + 'Texte modifié avant envoi' : ''); }
            catch (err) { statut = 'Erreur'; detail = String(err && err.message ? err.message : err); }
            tEnvoi = Date.now() - tE;
          }
        }
      }
    } catch (errLent) { statut = 'Erreur'; detail = String(errLent && errLent.message ? errLent.message : errLent); }
  }
  reprendre();
  const total = Date.now() - t0;
  const sec = function (ms) { return (ms / 1000).toFixed(1).replace('.', ','); };
  if (total > 5000) detail += (detail ? ' · ' : '') + sec(total) + ' s au total (contrat ' + sec(tContrat) + ' s, envoi ' + sec(tEnvoi) + ' s)';   // la durée n'est écrite que quand c'était lent
  const maintenant = new Date();
  journal.getRange(numero, 1, 1, 1).setValue(maintenant);
  journal.getRange(numero, 6, 1, 3).setValues([[mode, statut, detail]]);
  journalMajMemo_(numero, 1, [maintenant]); journalMajMemo_(numero, 6, [mode, statut, detail]);
  if (contenuEnvoye) { journalAssurerColonnes_(journal); journal.getRange(numero, 9).setValue(contenuEnvoye); journalMajMemo_(numero, 9, [contenuEnvoye]); }
  if (ligne) {
    majDernierEmail_(feuilleSuivi_(), ligne._row, cle + ' : ' + statut, maintenant);
    majAlerte_(feuilleSuivi_(), ligne._row, statut === 'Envoyé' ? '' : "Email « " + cle + " » : " + statut + (detail ? ' (' + detail + ')' : ''));
  }
  return { statut: statut, detail: detail };
}

// Email libre, écrit à la main depuis le Portail : part tout de suite, sans modèle.
// En mode TEST il va à l'adresse de test, jamais à la personne. Les adresses @example.org (profils de démonstration) sont simulées.
// ---- Adresse d'envoi. Sans réglage, les emails partent comme avant (de l'adresse du compte Google du Portail, MailApp).
// Avec une adresse réglée (par exemple contact@ton-festival.fr) ET branchée dans ce Gmail (« Envoyer en tant que »), ils partent de cette adresse.
// Si l'adresse n'est pas reconnue ou si Gmail refuse, l'email part quand même comme avant : on ne perd jamais un email pour ça.
// La réponse (Reply-To) reste celle du pôle.
function adresseExpediteur_() { return String(PropertiesService.getScriptProperties().getProperty('adresse_expediteur') || '').trim().toLowerCase(); }
function aliasesGmail_() {
  try { return { liste: GmailApp.getAliases().map(function (a) { return String(a).toLowerCase(); }), erreur: '' }; }
  catch (err) { return { liste: [], erreur: String(err && err.message ? err.message : err) }; }
}
function envoyerMail_(o) {
  const exp = adresseExpediteur_();
  if (exp && aliasesGmail_().liste.indexOf(exp) >= 0) {
    try {
      const opt = { from: exp };
      ['htmlBody', 'name', 'replyTo', 'attachments', 'cc', 'bcc'].forEach(function (k) { if (o[k]) opt[k] = o[k]; });
      GmailApp.sendEmail(o.to, o.subject, o.body || '', opt);
      return 'adresse du festival';
    } catch (err) { Logger.log('Envoi depuis ' + exp + ' impossible, envoi normal : ' + err.message); }
  }
  MailApp.sendEmail(o);
  return 'compte du Portail';
}
// À lancer UNE fois dans l'éditeur Apps Script (menu Exécuter) pour donner à Google l'autorisation d'envoyer depuis une autre adresse.
function autoriserEnvoiGmail() { return aliasesGmail_(); }
// m2.20 : « Vous n'êtes pas autorisé à appeler DriveApp… ». Google laisse décocher des autorisations : si Drive (ou Gmail)
// n'a pas été coché, le Portail ne peut pas créer les dossiers. À exécuter UNE fois dans Apps Script : Google redemande
// toutes les autorisations ; tout cocher. Ne change aucun accès ni partage, ne lit rien.
function autoriserTout() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);   // une autorisation décochée : Google la redemande ici
  DriveApp.getRootFolder(); GmailApp.getAliases(); SpreadsheetApp.getActiveSpreadsheet(); ScriptApp.getProjectTriggers();
  return 'Toutes les autorisations sont accordées.';
}
function envoyerLibre_(ligne, objet, corps, pieceJointe, groupe) {
  const reglages = lireReglages_();
  const reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const adresse = String(ligne['Email'] || '').trim();
  let statut = 'Envoyé', detail = '';
  if (!adresse) { statut = 'Erreur'; detail = 'Adresse email absente.'; }
  else if (/@example\.org$/i.test(adresse)) { detail = "Démonstration : email simulé, rien n'est parti."; }
  else if (MailApp.getRemainingDailyQuota() < 1) { statut = 'Erreur'; detail = 'Limite quotidienne Google atteinte. Réessaie demain.'; }
  else {
    const pole = ligne['Pôle'] === POLE_BENEVOLE ? { trouve: true, email_referent: String(reglages.email_benevoles || '').trim() } : lirePole_(ligne['Pôle']);
    const options = {
      to: reel ? adresse : (reglages.email_test || Session.getEffectiveUser().getEmail()),
      subject: (reel ? '' : '[TEST pour ' + adresse + '] ') + enleverGras_(objet), body: enleverGras_(corps), htmlBody: versHtml_(corps),
      name: reglages.nom_expediteur || FESTIVAL
    };
    if (pole && (pole.email_reponse || pole.email_referent)) options.replyTo = adresseReponse_(pole);
    if (pieceJointe) options.attachments = [pieceJointe];
    try { envoyerMail_(options); detail = reel ? 'Email libre' : 'Mode TEST - Email libre'; }
    catch (err) { statut = 'Erreur'; detail = String(err && err.message ? err.message : err); }
  }
  journal_(ligne, 'libre', statut, detail, statut === 'Envoyé' ? contenuJournal_(objet, corps, groupe) : '');
  if (ligne._row && statut !== 'Envoyé') majAlerte_(feuilleSuivi_(), ligne._row, 'Email libre : ' + statut + (detail ? ' (' + detail + ')' : ''));
  return { statut: statut, detail: detail };
}

function dejaEnvoye_(id, cle) {
  return journalValeurs_().some(function (l) {
    return l[1] === id && l[4] === cle && l[5] === 'REEL' && l[6] === 'Envoyé';
  });
}

function journal_(ligne, cle, statut, detail, contenu) {
  const reglages = lireReglages_();
  const mode = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST';
  const classeur = classeur_();
  const journal = classeur.getSheetByName(P_TABS.JOURNAL);
  const maintenant = new Date();
  let numero = 0;
  if (journal) { journalAssurerColonnes_(journal); journal.appendRow([maintenant, ligne.id, ligne['Projet'], ligne['Email'], cle, mode, statut, detail || '', contenu || '']); numero = journal.getLastRow(); if (MEMO_EXEC.journal) MEMO_EXEC.journal.push([maintenant, ligne.id, ligne['Projet'], ligne['Email'], cle, mode, statut, detail || '', contenu || '']); }
  const suivi = classeur.getSheetByName(P_TABS.SUIVI);
  if (suivi && ligne._row) {
    majDernierEmail_(suivi, ligne._row, cle + ' : ' + statut, maintenant);
  }
  return { statut: statut, detail: detail || '', ligneJournal: numero };
}

// L'objet tel qu'il est parti, sans le préfixe [TEST pour ...] des envois d'essai.
function objetJournal_(objet) { return String(objet || '').replace(/^\[TEST pour [^\]]*\]\s*/, '').slice(0, 300); }

function emailsEnAttente_() {
  const liste = [];
  journalValeurs_().forEach(function (l, i) {
    if (estEnAttente_(l[6])) liste.push({ numero: i + 2, id: l[1], projet: l[2], email: l[3], cle: l[4] });
  });
  return liste;
}

// =====================================================================
// 08. MENU « PORTAIL » DANS LE SHEET
// =====================================================================
function messageEditionCopie() {
  SpreadsheetApp.getUi().alert("Ce Sheet est une édition créée par le Portail : il garde ses données. Tout se gère dans le Portail (page équipe) et dans le menu Portail du Sheet de la première édition.");
}
function onOpen() {
  // Une édition créée par le Portail est une COPIE du Sheet, et une copie emporte une copie du script : son menu ne doit pas agir sur la première édition.
  try { if (SpreadsheetApp.getActive().getId() !== SHEET_ID) { SpreadsheetApp.getUi().createMenu('Portail').addItem('À propos de cette édition', 'messageEditionCopie').addToUi(); return; } } catch (errCopie) { /* contexte sans classeur actif */ }
  SpreadsheetApp.getUi().createMenu('Portail')
    .addItem('Envoyer les emails prêts', 'envoyerEmailsPrets')
    .addItem('Annuler les emails prêts', 'annulerEmailsPrets')
    .addSeparator()
    .addItem('Préparer un renvoi pour la ligne sélectionnée', 'renvoyerEmailLigne')
    .addItem('Créer les lignes Suivi manquantes', 'reparerSuiviManquants')
    .addItem('Étiqueter les dossiers Drive selon la Sélection', 'etiquetterTousLesDossiers')
    .addItem('Régénérer les documents (nouvelle mise en page)', 'regenererDocuments')
    .addItem('Définir le mot de passe administrateur', 'definirMotDePasseAdmin')
    .addItem('Où en est la régénération des documents ?', 'afficherAvancementRegeneration')
    .addItem('Envoyer le récap des dernières 24 h', 'envoyerRecapDernieres24h')
    .addItem('Faire une sauvegarde maintenant', 'sauvegardeMaintenant')
    .addSeparator()
    .addItem('Créer les profils de démonstration', 'creerProfilsDemo')
    .addItem('Où en sont les profils de démonstration ?', 'afficherAvancementDemo')
    .addItem('Supprimer les profils de démonstration', 'supprimerProfilsDemo')
    .addSeparator()
    .addItem('Vérifier les réglages', 'verifierReglages')
    .addToUi();
}

function envoyerEmailsPrets() {
  const ui = SpreadsheetApp.getUi();
  const liste = emailsEnAttente_();
  if (!liste.length) { ui.alert('Aucun email prêt.'); return; }
  const r = lireReglages_();
  const reel = String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const mode = reel ? 'MODE REEL : les participants vont recevoir ces emails.' : 'Mode TEST : tout sera envoyé à ' + (r.email_test || Session.getEffectiveUser().getEmail()) + '.';
  const apercu = liste.slice(0, 15).map(function (e) { return '• ' + e.cle + ' : ' + e.projet + ' (' + e.email + ')'; }).join('\n') +
    (liste.length > 15 ? '\n… et ' + (liste.length - 15) + ' autres' : '');
  if (ui.alert('Envoyer ' + liste.length + ' email(s) ?', apercu + '\n\n' + mode, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const bilan = { 'Envoyé': 0, 'Erreur': 0, 'Autre': 0 };
  liste.forEach(function (e) {
    const res = envoyerLigneJournal_(e.numero);
    bilan[res.statut === 'Envoyé' ? 'Envoyé' : (res.statut === 'Erreur' ? 'Erreur' : 'Autre')]++;
  });
  ui.alert('Terminé : ' + bilan['Envoyé'] + ' envoyé(s), ' + bilan['Erreur'] + ' erreur(s), ' + bilan['Autre'] + ' en attente, ignoré(s) ou bloqué(s) (contrat manquant).\nDétails dans l\'onglet Journal emails.');
}

function annulerEmailsPrets() {
  const ui = SpreadsheetApp.getUi();
  const liste = emailsEnAttente_();
  if (!liste.length) { ui.alert('Aucun email prêt.'); return; }
  if (ui.alert('Annuler ' + liste.length + ' email(s) prêt(s) ?', 'Les statuts restent inchangés, seuls les emails sont annulés.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const journal = classeur_().getSheetByName(P_TABS.JOURNAL);
  liste.forEach(function (e) { journal.getRange(e.numero, 7, 1, 2).setValues([['Annulé', 'Annulé depuis le menu']]); });
  journalInvalider_();
}

function renvoyerEmailLigne() {
  const ui = SpreadsheetApp.getUi();
  const feuille = SpreadsheetApp.getActiveSheet();
  if (feuille.getName() !== P_TABS.SUIVI || feuille.getActiveCell().getRow() < 2) { ui.alert('Sélectionner une ligne de l\'onglet Suivi.'); return; }
  const reponse = ui.prompt('Quel email renvoyer ?', 'Écrire : recue, acceptee, attente, refusee, final_recu ou confirmee', ui.ButtonSet.OK_CANCEL);
  if (reponse.getSelectedButton() !== ui.Button.OK) return;
  const cle = reponse.getResponseText().trim();
  const prepare = preparerEmail_(cle, lireLigneSuivi_(feuille, feuille.getActiveCell().getRow()), true);
  ui.alert(prepare.statut === 'Erreur' ? 'Impossible : ' + prepare.detail : 'Email ' + cle + ' prêt. Utiliser Portail > Envoyer les emails prêts pour confirmer.');
}

function verifierReglages() {
  const r = lireReglages_();
  const mode = String(r.mode_envoi || 'TEST').toUpperCase() === 'REEL' ? 'REEL (les participants reçoivent les emails)' : 'TEST (rien ne part chez les participants)';
  const vides = ['lien_formulaire_final', 'lien_faq', 'lien_infos_pratiques', 'date_reponses', 'date_limite_dossier'].filter(function (k) { return !String(r[k] || '').trim(); });
  SpreadsheetApp.getUi().alert('Mode d\'envoi : ' + mode + '\nEmails restants aujourd\'hui : ' + MailApp.getRemainingDailyQuota() +
    '\nRéglages encore vides : ' + (vides.length ? vides.join(', ') : 'aucun'));
}

// =====================================================================
// 09. CANDIDATURES : formulaire public, sans code d'accès
// =====================================================================
const CANDIDATURES_HEADERS = ['Date', 'id', 'Pôle', 'Projet', 'Formule', 'Prénom', 'Nom', 'Email', 'Téléphone', 'Déjà participé', 'Dossier Drive', 'Fiche', 'Réponses', 'Alerte'];

// Texte par défaut, utilisé tant que la cellule texte_donnees des Réglages est vide.
const DONNEES_DEFAUT = "Les informations que tu donnes dans ce formulaire (nom, email, téléphone, réponses et photos) sont utilisées uniquement par l'équipe d'organisation du festival, pour étudier ta candidature, te répondre et, si elle est retenue, organiser ta participation.\n\nElles sont consultées par les organisateurs concernés par ton pôle. Ton email et ton téléphone ne sont jamais publiés.\n\nSi ta candidature est retenue, les textes et photos que tu donneras à l'inscription finale pourront être publiés sur le site et les réseaux du festival. Cela te sera précisé à ce moment-là.\n\nPour les artistes et les facilitateurs : l’IBAN éventuel n’est vu que par les personnes qui gèrent les paiements et sert uniquement à te régler ; les allergies ou intolérances alimentaires, facultatives, servent uniquement à préparer tes repas ; les coordonnées d’un invité ne servent qu’à son accueil.\n\nTes données sont conservées le temps nécessaire à l'organisation de l'édition. Pour demander à les consulter, les corriger ou les supprimer, écris à l'équipe du festival.";

// Informations publiques lues par la page : ouverture, conditions et tarifs de chaque pôle.
// Page publique : 1 lecture des Réglages + 1 lecture des Pôles (avant : une douzaine de lectures du Sheet, donc plusieurs secondes).
// Le résultat reste 60 secondes en mémoire : les visiteurs suivants reçoivent la réponse tout de suite.
// Les refus côté serveur (pôle fermé, etc.) lisent toujours le Sheet en direct.
// =====================================================================
// CONDITIONS VALIDÉES (document « Conditions de participation et validation des inscriptions », 27 octobre 2026)
// - Les cases d'engagement : une case par engagement, toutes obligatoires, jamais cochées d'avance. Cocher ne vaut ni sélection, ni inscription, ni signature.
// - La preuve est gardée avec la candidature : version, date et texte exact de chaque case cochée.
// - Si un texte change, changer aussi ENGAGEMENTS_VERSION : les anciennes preuves restent lisibles dans les dossiers.
// =====================================================================
const ENGAGEMENTS_VERSION = '2026-11-17';
const ENG_DATES = "J’ai pris connaissance des dates du festival et de l’installation.";
const ENG_AUTONOME = "Je m’engage à être autonome pour la structure de mon stand et le matériel nécessaire à mon installation.";
const ENG_CLOTURE = "Je m’engage à maintenir mon espace en activité jusqu’à la clôture du festival.";
const ENG_FINANCES = "J’ai pris connaissance des conditions financières et des démarches de confirmation applicables en cas de sélection.";
const ENGAGEMENTS = {};   // Modèle : aucune case d’engagement imposée. Les conditions de chaque pôle se règlent dans le Portail (Réglages, pôle, Conditions).
// Ce qui est gardé avec la candidature (ou le dossier bénévole) : lisible directement dans la fiche.
function preuveEngagements_(pole) {
  const liste = ENGAGEMENTS[pole] || [];
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  try { archiverConditions_(); } catch (err) { Logger.log('Archive des conditions : ' + err.message); }
  return 'Conditions acceptées, version ' + ENGAGEMENTS_VERSION + ', le ' + quand + ' : ' + liste.length + ' cases sur ' + liste.length + ' (textes de cette version dans l’onglet « Versions des conditions »).';
}
// Les textes exacts de chaque version sont gardés une fois dans un onglet : la fiche garde une note courte, l'onglet prouve ce que disait chaque case.
function archiverConditions_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('conditions_archivees')) === ENGAGEMENTS_VERSION) return;
  const f = creerOnglet_(classeur_(), 'Versions des conditions', ['Version', 'Pôle', 'Case', 'Texte'], []);
  const lignes = [];
  Object.keys(ENGAGEMENTS).forEach(function (pole) { ENGAGEMENTS[pole].forEach(function (x) { lignes.push([ENGAGEMENTS_VERSION, pole, x.id, x.texte]); }); });
  Object.keys(CONDITIONS_VALIDEES).forEach(function (pole) { lignes.push([ENGAGEMENTS_VERSION, pole, 'conditions', CONDITIONS_VALIDEES[pole]]); });
  if (lignes.length) f.getRange(f.getLastRow() + 1, 1, lignes.length, 4).setNumberFormat('@').setValues(lignes);   // m2.10 : modèle vide = rien à archiver (plus d'erreur « at least 1 »)
  props.setProperty(cleProp_('conditions_archivees'), ENGAGEMENTS_VERSION);
}
// Vérifie que toutes les cases du pôle ont été cochées. Retourne '' si oui, sinon le message d'erreur.
function verifierEngagements_(pole, recus) {
  const liste = ENGAGEMENTS[pole];
  if (!liste) return '';
  const ids = Array.isArray(recus) ? recus.map(String) : [];
  const manque = liste.some(function (e) { return ids.indexOf(e.id) < 0; });
  return manque ? "Coche toutes les cases d’engagement pour continuer." : '';
}
// Ce qui est montré au public pour un pôle (sans rien d'interne).
function engagementsPublics_(pole) { return (ENGAGEMENTS[pole] || []).map(function (e) { return { id: e.id, texte: e.texte }; }); }

// Textes de conditions validés, montrés avant l'envoi de la candidature. Le lien de paiement n'y figure pas : le paiement vient après la sélection.
const CONDITIONS_VALIDEES = {};   // Modèle : aucun texte imposé.

// Tarifs, liens et référentes validés (27 octobre). Rien n'est écrit sans que la personne ait vu la liste (aperçu, puis confirmation).
const VALEURS_VALIDEES = {};   // Modèle : aucun tarif ni référente imposés.

// Noms montrés aux personnes. Le nom gardé dans le Sheet (clé du pôle) ne change jamais ; le nom montré se règle dans le Portail
// (Réglages, pôle, « Nom affiché »). Vide : les noms du modèle ci-dessous.
const POLE_AFFICHAGE = { 'Atelier': 'Ateliers', 'Artisan': 'Artisanat', "Services": 'Services', 'Restauration': 'Restauration', 'Autre': 'Autre' };
function nomAffiche_(nom) {
  let regle = '';
  try { const p = lirePolesTous_()[normaliserNom_(nom)]; regle = p ? String(p.nom_affiche || '').trim() : ''; } catch (err) { regle = ''; }
  return regle || POLE_AFFICHAGE[nom] || nom;
}
// Un pôle « Affiché : NON » disparaît du formulaire public et refuse les candidatures. Vide ou OUI : affiché.
function poleAffiche_(p) { return String((p && p.affiche) || '').trim().toUpperCase() !== 'NON'; }
function nomsAffiches_() { const s = {}; CATEGORIES.forEach(function (c) { s[c] = nomAffiche_(c); }); return s; }

// Les listes du formulaire (postes bénévoles, types d'artistes, musiciens volants) : une ligne = un élément.
function lignesListe_(v, max) { return String(v || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, max || 40).map(function (x) { return x.slice(0, 300); }); }
function listesFormulaire_(r) {
  r = r || lireReglages_();
  return {
    postes_benevoles: lignesListe_(r.postes_benevoles, 30).map(function (l) { const i = l.indexOf(':'); return i > 0 ? { nom: l.slice(0, i).trim(), desc: l.slice(i + 1).trim() } : { nom: l, desc: '' }; }),
    types_artistes: lignesListe_(r.types_artistes, 20),
    musiciens_volants: lignesListe_(r.musiciens_volants, 30),
    hebergement_artistes: lignesListe_(r.hebergement_artistes, 10),
    dates_benevoles: Object.assign({}, volPeriode_(), { chantier: volJoursChantier_() })
  };
}

// ===================== Constructeur de questions (étape B) =====================
// Onglet « Questions » : une ligne par pôle, la liste de ses questions en JSON (ordre compris). Pas de ligne : les questions du modèle.
// Une question du modèle est reprise par sa clé (on peut changer son texte, son aide, la rendre obligatoire ou la cacher) ;
// une question ajoutée a une clé qui commence par « q_ » et tout se règle : texte, type, choix, aide, condition.
const ONGLET_QUESTIONS = 'Questions';
const QUESTIONS_TYPES = { t: 'Réponse courte', a: 'Réponse longue', n: 'Nombre', chips: 'Un seul choix', cases: 'Plusieurs choix', info: 'Texte d’information' };
function questionsFeuille_(creer) {
  const c = classeur_();
  let f = c.getSheetByName(ONGLET_QUESTIONS);
  if (!f && creer) f = creerOnglet_(c, ONGLET_QUESTIONS, ['Pôle', 'Questions (ne pas modifier à la main)', 'Mis à jour'], []);
  return f;
}
function questionsToutes_() { return memoLire_('questions', questionsToutesBrut_); }
function questionsToutesBrut_() {
  const sortie = {};
  try {
    const f = questionsFeuille_(false);
    if (!f || f.getLastRow() < 2) return sortie;
    f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(function (l) {
      const pole = String(l[0] || '').trim();
      if (CATEGORIES.indexOf(pole) < 0) return;
      try { const liste = JSON.parse(String(l[1] || '[]')); if (Array.isArray(liste)) sortie[pole] = liste; } catch (err) { /* ligne abîmée : questions du modèle */ }
    });
  } catch (err) { /* onglet absent */ }
  return sortie;
}
// Nettoie et vérifie une liste reçue du Portail. Retourne { ok, liste } ou { ok: false, error }.
function questionsValider_(liste) {
  if (!Array.isArray(liste)) return { ok: false, error: 'Liste de questions illisible.' };
  if (liste.length > 60) return { ok: false, error: '60 questions au maximum par pôle.' };
  const vues = {}, propre = [];
  const txt = function (v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max); };
  for (let i = 0; i < liste.length; i++) {
    const q = liste[i] || {};
    const k = txt(q.k, 40);
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(k)) return { ok: false, error: 'Question ' + (i + 1) + ' : identifiant invalide.' };
    if (vues[k]) return { ok: false, error: 'Question ' + (i + 1) + ' : elle existe déjà dans la liste.' };
    vues[k] = true;
    const perso = k.indexOf('q_') === 0;
    const sortie = { k: k };
    if (q.cache) sortie.cache = 1;
    const l = txt(q.l, 300); if (l) sortie.l = l;
    const n = txt(q.n, 800); if (n) sortie.n = n;
    if (q.r === 1 || q.r === true) sortie.r = 1; else if (q.r === 0 || q.r === false) sortie.r = 0;
    if (perso) {
      if (!l) return { ok: false, error: 'Question ' + (i + 1) + ' : écris la question.' };
      const t = txt(q.t, 10);
      if (!QUESTIONS_TYPES[t]) return { ok: false, error: 'Question ' + (i + 1) + ' : type inconnu.' };
      sortie.t = t;
      if (t === 'chips' || t === 'cases') {
        const o = (Array.isArray(q.o) ? q.o : []).map(function (x) { return txt(x, 150); }).filter(Boolean).slice(0, 30);
        if (o.length < 2) return { ok: false, error: 'Question ' + (i + 1) + ' : donne au moins deux choix.' };
        sortie.o = o;
      }
      if (t === 'info') delete sortie.r;
    }
    if (Array.isArray(q.si) && q.si.length === 2 && /^[a-z][a-z0-9_]{0,39}$/.test(txt(q.si[0], 40)) && txt(q.si[1], 150)) sortie.si = [txt(q.si[0], 40), txt(q.si[1], 150)];
    propre.push(sortie);
  }
  return { ok: true, liste: propre };
}
function questionsEcrire_(pole, liste) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  const f = questionsFeuille_(true);
  const lignes = f.getLastRow() >= 2 ? f.getRange(2, 1, f.getLastRow() - 1, 1).getValues() : [];
  let rang = -1;
  for (let i = 0; i < lignes.length; i++) if (String(lignes[i][0]).trim() === pole) { rang = i + 2; break; }
  if (liste === null) {   // revenir aux questions du modèle
    if (rang > 0) f.deleteRow(rang);
    memoVider_(); try { CacheService.getScriptCache().remove(cleProp_('cfg_public')); } catch (err) { /* cache facultatif */ }
    return { ok: true, liste: null };
  }
  const v = questionsValider_(liste);
  if (!v.ok) return v;
  const json = JSON.stringify(v.liste);
  if (json.length > 45000) return { ok: false, error: 'La liste est trop longue pour être enregistrée.' };
  const ligne = [pole, json, Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm')];
  if (rang > 0) f.getRange(rang, 1, 1, 3).setNumberFormat('@').setValues([ligne]);
  else f.getRange(f.getLastRow() + 1, 1, 1, 3).setNumberFormat('@').setValues([ligne]);
  memoVider_(); try { CacheService.getScriptCache().remove(cleProp_('cfg_public')); } catch (err) { /* cache facultatif */ }
  return { ok: true, liste: v.liste };
}

// m2.28 : l'icône de l'application installée (téléphone, ordinateur), fabriquée dans la Mise en route (Habillage) et rangée dans Réglages.
// Une image PNG carrée de 192 px, en texte (data:). Lue à part, pour ne pas alourdir la configuration.
function iconeApp_() {
  const r = lireReglages_(), v = String(r.icone_app || '');
  // m2.30 : l'image est gardée sans fond ; le fond (blanc, noir, transparent, couleur principale) est posé à l'affichage
  let fond = String(r.icone_fond || '#FFFFFF');
  if (fond === 'principale') fond = habillage_(r).couleurs.principale;
  return /^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(v) ? { ok: true, data: v, fond: fond } : { ok: false, error: 'Pas d’icône.' };
}
function configPublique_() {
  const cache = CacheService.getScriptCache();
  const memo = cache.get(cleProp_('cfg_public'));
  if (memo) { try { return JSON.parse(memo); } catch (err) { /* on recalcule */ } }
  const r = lireReglages_();
  const tous = lirePolesTous_();
  const ouvertDe = function (cle) { return ouvertGlobal_(cle, r); };
  const poles = [];
  CATEGORIES.forEach(function (nom) {
    const p = tous[normaliserNom_(nom)];
    if (!p || !poleAffiche_(p)) return;
    poles.push({ nom: nom, nom_affiche: nomAffiche_(nom), ouvert: poleOuvert_(p), payant: String(p.payant).trim().toUpperCase() === 'OUI', montant: String(p.montant), montant_duo: String(p.montant_duo), conditions: String(p.conditions),
      description: descriptionPole_(nom, p), message_ferme: poleOuvert_(p) ? '' : messagePoleFerme_(nom, p),
      engagements: engagementsPublics_(nom),
      invite: (function () { const x = inviteRegles_(nom); return { possible: x.possible, limite: x.texte, limite_iso: x.iso, jours: x.jours }; })(),
      offres: nom === 'Restauration' ? [{ nom: 'Food truck repas', montant: String(p.montant) }, { nom: 'Food truck desserts et glaces', montant: String(p.montant2) }] : [],
      conditions_en: String(p.conditions_en || '').trim(),   // m2.54 : conditions en anglais (traduction), le français reste la référence
      contact: String(p.afficher_contact || '').trim().toUpperCase() === 'OUI' && p.referent ? { nom: String(p.referent), email: String(p.email_referent || ''), tel: String(p.tel_referent || '').trim() } : null });
  });
  const config = { ok: true, version: VERSION, festival: FESTIVAL, habillage: habillage_(r),
    sans_formulaires: sansFormulaires_(r),   // m2.33
    ouvert: { candidatures: ouvertDe('candidatures_ouvertes'), formulaire_final: ouvertDe('formulaire_final_ouvert'), benevoles: ouvertDe('benevoles_ouverts') },
    messages_fermes: { candidatures: messageFerme_('candidatures', r), formulaire_final: messageFerme_('formulaire_final', r), benevoles: messageFerme_('benevoles', r) },
    contrat_obligatoire: String(r.contrat_obligatoire || 'OUI').trim().toUpperCase() !== 'NON',
    iban_obligatoire: String(r.iban_obligatoire || 'OUI').trim().toUpperCase() !== 'NON',
    code_partage_actif: String(r.code_partage_actif || 'OUI').trim().toUpperCase() !== 'NON',
    engagements_version: ENGAGEMENTS_VERSION, engagements_benevoles: engagementsPublics_('Bénévoles'),
    date_reponses: String(r.date_reponses || ''), premier_jour: festivalDebut_(), dernier_jour: (function () { let v = String(r.dernier_jour || '').trim(); if (r.dernier_jour instanceof Date) v = Utilities.formatDate(r.dernier_jour, 'Europe/Paris', 'yyyy-MM-dd'); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; })(), noms_affiches: nomsAffiches_(), questions: questionsToutes_(), listes: listesFormulaire_(r), infos_benevoles: String(r.infos_benevoles || '').trim().slice(0, 3000), texte_donnees: String(r.texte_donnees || '').trim() || DONNEES_DEFAUT, poles: poles,
    contacts_utiles: lignesListe_(r.contacts_utiles, 12),
    demo: demoPubliqueActive_(),   // m2.64 : bouton « Entrer dans la démo »
    entraide: entraideOuverte_(),   // m2.64 : menu « Entraide » dans le Portail
    repas: repasConfig_(),   // m2.64 : repas par jour (null si coupé)
    types_atelier: (function () { const t = typesAtelier_(); return t.actif ? { nom1: t.nom1, nom2: t.nom2, detail1: t.detail1, detail2: t.detail2 } : null; })(),   // m2.56   // m2.54 : « qui contacter pour quoi », en haut des formulaires
    options: { bilingue: optionActive_('bilingue') }, edition: { id: edition_().id, nom: String(r.edition || edition_().nom) } };
  const json = JSON.stringify(config);
  if (json.length < 90000) cache.put(cleProp_('cfg_public'), json, 60);
  return config;
}

function recevoirCandidature_(data) {
  verifierOuverture_('application');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) throw new Error('Un autre envoi est en cours. Réessaie dans un instant.');
  try {
    if (!/^[a-zA-Z0-9-]{8,100}$/.test(data.submission_id || '')) throw new Error('Identifiant de soumission manquant.');
    const pole = clean_(data.pole);
    const infoPole = lirePole_(pole);
    if (CATEGORIES.indexOf(pole) < 0 || !infoPole.trouve || !poleAffiche_(infoPole)) throw new Error('Pôle inconnu.');
    if (!poleOuvert_(infoPole)) throw new Error(messagePoleFerme_(pole, infoPole));
    const projet = clean_(data.name), prenom = clean_(data.first_name), nom = clean_(data.last_name);
    const email = clean_(data.email), telephone = clean_(data.phone);
    if (!projet || !prenom || !nom || !telephone) throw new Error('Nom du projet, prénom, nom et téléphone requis.');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Adresse email invalide.');
    const erreurEng = verifierEngagements_(pole, data.engagements);
    if (erreurEng) throw new Error(erreurEng);
    if ((!ENGAGEMENTS[pole] && !data.consent_terms) || !data.consent_data) throw new Error("Les cases d'acceptation sont obligatoires.");
    const photos = data.photos || [];
    if (!photos.length || photos.length > 6) throw new Error('Ajoute entre 1 et 6 photos.');
    // Longueurs limitées : une cellule Google Sheets accepte 50 000 caractères au maximum.
    const reponses = (Array.isArray(data.answers) ? data.answers : []).slice(0, 80).map(function (a) {
      return { k: clean_(a.k).slice(0, 60), label: clean_(a.label).replace(/^[=+\-@\s]+/, '').slice(0, 200), value: clean_(a.value).slice(0, 2000) };
    });
    // Preuve des engagements acceptés : version, date et texte exact de chaque case, gardés avec la candidature. Celle du navigateur est écartée : seule celle du serveur compte.
    for (let i = reponses.length - 1; i >= 0; i--) if (reponses[i].k === 'conditions_acceptees' || reponses[i].label === 'Conditions acceptées') reponses.splice(i, 1);
    if (ENGAGEMENTS[pole]) reponses.push({ k: 'conditions_acceptees', label: 'Conditions acceptées', value: preuveEngagements_(pole) });
    // SIRET : obligatoire pour tous les pôles sauf Artiste (vérifié ici, avant de créer le moindre dossier Drive).
    const dispenseSiret = reponses.filter(function (a) { return a.k === 'siret_dispense'; })[0];
    const sansSiret = !!dispenseSiret && dispenseSiret.value.trim().length >= 10;   // « Je n'ai pas de SIRET » + l'explication de la personne
    if (pole !== 'Artiste' && !sansSiret) {
      const ligneSiret = reponses.filter(function (a) { return a.k === 'siret'; })[0];
      const chiffres = ligneSiret ? ligneSiret.value.replace(/\s+/g, '') : '';
      if (!chiffres) throw new Error('Le numéro de SIRET est obligatoire pour ce pôle.');
      if (!/^\d{14}$/.test(chiffres)) throw new Error('Le numéro de SIRET doit avoir 14 chiffres.');
      ligneSiret.value = chiffres;
    }
    let formule = clean_(data.formule) === 'Duo' ? 'Duo' : 'Individuel';
    if (pole === 'Atelier') { const ta = typesAtelier_(); if (ta.actif && clean_(data.formule) === ta.nom2) formule = ta.nom2; }   // m2.56 : une immersion se propose dès la candidature

    const classeur = classeur_();
    const onglet = creerOnglet_(classeur, P_TABS.CANDIDATURES, CANDIDATURES_HEADERS, []);
    if (onglet.getLastRow() >= 2 && onglet.getRange(2, 2, onglet.getLastRow() - 1, 1).getValues().some(function (l) { return l[0] === data.submission_id; })) {
      return { ok: true, version: VERSION, doublon: true };
    }

    const racine = racineEdition_();
    const parent = subfolder_(subfolder_(racine, 'Candidatures'), pole.replace(/[\\\/:*?"<>|]/g, '-'));
    const dossier = parent.createFolder(folderName_(pole, projet));
    const idsPhotos = photos.map(function (photo, i) { return saveData_(dossier, photo, 'photo-' + (i + 1) + '.jpg', 'image/jpeg', false).id; });
    const texte = reponses.map(function (a) { return a.label + ' : ' + a.value; }).join('\n').slice(0, 45000);
    const recu = timestamp_();
    const urlFiche = creerFicheCandidature_(dossier, { pole: pole, formule: formule, projet: projet, prenom: prenom, nom: nom, email: email, telephone: telephone,
      passe: clean_(data.past) + (clean_(data.past_years) ? ' (' + clean_(data.past_years) + ')' : ''), reponses: reponses, recu: recu }, idsPhotos);
    onglet.appendRow([recu, data.submission_id, pole, safeCell_(projet), formule, safeCell_(prenom), safeCell_(nom), safeCell_(email), safeCell_(telephone),
      safeCell_(clean_(data.past) + (clean_(data.past_years) ? ' (' + clean_(data.past_years) + ')' : '')), dossier.getUrl(), urlFiche, safeCell_(texte), '']);
    onglet.getRange(onglet.getLastRow(), CANDIDATURES_HEADERS.indexOf('Téléphone') + 1).setNumberFormat('@').setValue(String(safeCell_(telephone)));   // le téléphone reste du texte : le 0 du début ne disparaît plus
    ecrireColonnesReponses_(onglet, reponses);
    const ligneCandidature = onglet.getLastRow();

    let avertissement = '';
    try {
      const invitation = clean_(data.invitation_token) ? invitationPourJeton_(clean_(data.invitation_token)) : null;
      ajouterSuivi_({ id: data.submission_id, pole: pole, projet: projet, formule: formule, prenom: prenom, nom: nom, email: email, telephone: clean_(data.phone), notes: dossier.getUrl(), origine: invitation ? 'Réinvité' : '' }, true);
      if (invitation) { try { invitationMarquerRecue_(invitation); } catch (errInv) { Logger.log('Invitation : ' + errInv.message); } }
    } catch (err) {
      avertissement = String(err && err.message ? err.message : err);
      console.log('Candidature enregistrée, suivi ou accusé en erreur : ' + avertissement);
      onglet.getRange(ligneCandidature, CANDIDATURES_HEADERS.indexOf('Alerte') + 1).setValue('Suivi ou email 1 en erreur : ' + avertissement).setFontColor('#C43D2B');
    }
    return { ok: true, version: VERSION, id: data.submission_id, avertissement: avertissement + (urlFiche ? '' : ' Fiche non créée : ' + LAST_DOC_ERROR) };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

// ---------- Fiche de candidature (document Google dans le dossier Drive) ----------
const CHAMPS_COMMUNS_FICHE = ['name', 'first_name', 'last_name', 'email', 'phone', 'past', 'past_years', 'presentation', 'links'];

function creerFicheCandidature_(dossier, c, idsPhotos) {
  try {
    const titre = 'Candidature - ' + c.pole + ' - ' + c.projet;
    const doc = DocumentApp.create(titre + ' - ' + FESTIVAL);
    const id = doc.getId();
    const body = doc.getBody();
    docSetup_(body);
    docHero_(body, FESTIVAL.toUpperCase() + '  ·  CANDIDATURE  ·  ' + String(c.pole).toUpperCase(), c.projet, 'Reçue le ' + c.recu);
    // Photos tout en haut : première photo en grand, les autres en grille.
    if (idsPhotos && idsPhotos.length) {
      docFeatured_(body, idsPhotos[0]);
      if (idsPhotos.length > 1) docGallery_(body, idsPhotos.slice(1));
    }
    docSpacer_(body, 8);
    docInfo_(body, [['Pôle', c.pole], ['Formule', c.formule], ['Prénom et nom', c.prenom + ' ' + c.nom], ['Email', c.email],
      ['Téléphone', c.telephone], ['A déjà participé', c.passe], ['Reçue le', c.recu]]);
    const val = function (k) { const a = c.reponses.filter(function (x) { return x.k === k; })[0]; return a ? clean_(a.value) : ''; };
    if (val('presentation')) { docSection_(body, 'Activité en une phrase'); docBodyText_(body, val('presentation')); }
    if (val('links')) { docSection_(body, 'Liens'); docBodyText_(body, val('links')); }
    const details = c.reponses.filter(function (x) { return CHAMPS_COMMUNS_FICHE.indexOf(x.k) < 0; }).map(function (x) { return [clean_(x.label), clean_(x.value)]; });
    if (details.length) { docSection_(body, 'Détails de la proposition'); docInfo_(body, details); }
    docSpacer_(body, 8);
    docLinkLine_(body, 'Ouvrir le dossier Drive', dossier.getUrl());
    doc.saveAndClose();
    DriveApp.getFileById(id).moveTo(dossier);
    exporterFichePdf_(id, dossier);   // copie PDF à côté du Doc
    return doc.getUrl();
  } catch (err) {
    LAST_DOC_ERROR = String(err && err.message ? err.message : err);
    console.log('Fiche de candidature non créée : ' + LAST_DOC_ERROR);
    return '';
  }
}

// ---------- PDF des conditions, généré depuis le texte du Sheet ----------
function hashTexte_(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
}

function pdfConditions_(nomPole) {
  const pole = CATEGORIES.filter(function (c) { return normaliserNom_(c) === normaliserNom_(nomPole); })[0];
  if (!pole) throw new Error('Pôle inconnu.');
  const p = lirePole_(pole);
  const texte = String(p.conditions || '').trim();
  if (!p.trouve || !texte) throw new Error("Les conditions de ce pôle ne sont pas encore publiées.");
  const r = lireReglages_();
  const infos = [];
  if (String(p.payant).trim().toUpperCase() === 'OUI' && String(p.montant).trim() !== '') {
    infos.push(['Participation financière', formaterMontant_(p.montant) + (String(p.montant_duo).trim() ? ' en individuel  ·  ' + formaterMontant_(p.montant_duo) + ' en duo' : '')]);
  } else if (String(p.payant).trim().toUpperCase() === 'NON') {
    infos.push(['Participation financière', 'Gratuite']);
  }
  if (String(r.date_reponses || '').trim()) infos.push(['Réponses aux candidatures', String(r.date_reponses)]);
  const cle = 'pdf:' + pole + ':' + hashTexte_(texte + JSON.stringify(infos) + String(r.edition || ''));
  const cache = CacheService.getScriptCache();
  const garde = cache.get(cle);
  if (garde) return { ok: true, filename: 'Conditions-' + slug_(pole) + '.pdf', data: garde };

  const doc = DocumentApp.create('Conditions - ' + pole);
  const id = doc.getId();
  try {
    const body = doc.getBody();
    docSetup_(body);
    docHero_(body, FESTIVAL.toUpperCase() + '  ·  CONDITIONS DE PARTICIPATION', pole, String(r.edition || ''));
    docSpacer_(body, 8);
    docInfo_(body, infos);
    docSection_(body, 'Conditions et critères de sélection');
    texte.split(/\n{2,}/).forEach(function (bloc) { if (bloc.trim()) docBodyText_(body, bloc.trim()); });
    docSpacer_(body, 10);
    docBodyText_(body, 'Document généré à partir des conditions en vigueur au ' + timestamp_().substring(0, 10) + '.');
    doc.saveAndClose();
    const octets = DriveApp.getFileById(id).getAs('application/pdf').getBytes();
    const data = Utilities.base64Encode(octets);
    try { if (data.length < 90000) cache.put(cle, data, 600); } catch (e2) { /* cache plein */ }
    return { ok: true, filename: 'Conditions-' + slug_(pole) + '.pdf', data: data };
  } finally {
    try { DriveApp.getFileById(id).setTrashed(true); } catch (e3) { /* déjà supprimé */ }
  }
}

// Menu Portail : crée dans Suivi les candidatures reçues qui n'y figurent pas (sans envoyer d'email).
function reparerSuiviManquants() {
  const ui = SpreadsheetApp.getUi();
  const classeur = classeur_();
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const suivi = feuilleSuivi_();
  const presents = {};
  if (suivi.getLastRow() >= 2) suivi.getRange(2, 1, suivi.getLastRow() - 1, 1).getValues().forEach(function (l) { presents[String(l[0])] = true; });
  let crees = 0;
  if (cand && cand.getLastRow() >= 2) {
    const entetes = cand.getRange(1, 1, 1, cand.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
    const col = function (nom) { return entetes.indexOf(nom); };
    cand.getRange(2, 1, cand.getLastRow() - 1, cand.getLastColumn()).getValues().forEach(function (l) {
      const id = String(l[col('id')]);
      if (!id || presents[id]) return;
      ajouterSuivi_({ id: id, pole: l[col('Pôle')], projet: l[col('Projet')], formule: l[col('Formule')], prenom: l[col('Prénom')], nom: l[col('Nom')], email: l[col('Email')], notes: l[col('Dossier Drive')] }, false);
      presents[id] = true;
      crees++;
    });
  }
  eqLireOnglet_('Bénévoles').forEach(function (b) {
    const id = String(b.submission_id || '');
    if (!id || presents[id]) return;
    ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: b.name, formule: 'Individuel', prenom: b.first_name, nom: b.last_name, email: b.email, notes: b.drive_folder }, false);
    presents[id] = true;
    crees++;
  });
  Object.keys(TABS).forEach(function (categorie) {
    if (categorie === 'Bénévole') return;
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      const id = String(o.submission_id || '');
      if (!id || presents[id]) return;
      ajouterSuiviParticipant_({ id: id, categorie: String(o.category || categorie), projet: o.name, prenom: o.first_name, nom: o.last_name, email: o.email, dossier: o.drive_folder }, false);
      presents[id] = true;
      crees++;
    });
  });
  ui.alert(crees ? crees + ' ligne(s) créée(s) dans Suivi. Aucun email envoyé.' : 'Rien à réparer : toutes les candidatures, tous les participants et tous les bénévoles sont dans Suivi.');
}


// =====================================================================
// 10. ÉTIQUETTE DE STATUT SUR LE DOSSIER DRIVE
// Accepté, Liste d'attente, Refusé : le nom du dossier devient
// « [Accepté] Artisan - Studio Lune - 09-10-2026 ». À étudier : pas d'étiquette.
// =====================================================================
const ETIQUETTES_SELECTION = ['Accepté', "Liste d'attente", 'Refusé'];
const RE_ETIQUETTE = /^\[(Accepté|Liste d'attente|Refusé)\]\s*/;

// Le dossier de la candidature : lien dans l'onglet Candidatures (par id), sinon dans Notes.
function dossierCandidature_(ligne) {
  let url = '';
  const cand = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  if (cand && cand.getLastRow() > 1) {
    const ci = CANDIDATURES_HEADERS.indexOf('id');
    const di = CANDIDATURES_HEADERS.indexOf('Dossier Drive');
    const valeurs = cand.getRange(2, 1, cand.getLastRow() - 1, CANDIDATURES_HEADERS.length).getValues();
    for (let i = 0; i < valeurs.length; i++) {
      if (valeurs[i][ci] === ligne.id) { url = String(valeurs[i][di] || ''); break; }
    }
  }
  if (!url) url = String(ligne['Notes'] || '');
  const m = url.match(/folders\/([-\w]{20,})/);
  return m ? DriveApp.getFolderById(m[1]) : null;
}

// Renvoie '' si tout va bien, sinon le message d'erreur.
function etiquetterDossier_(ligne, statut) {
  const dossier = dossierCandidature_(ligne);
  if (!dossier) return 'Dossier Drive introuvable pour cette ligne (colonne Dossier Drive de Candidatures).';
  const actuel = dossier.getName();
  const base = actuel.replace(RE_ETIQUETTE, '');
  const nom = ETIQUETTES_SELECTION.indexOf(statut) >= 0 ? '[' + statut + '] ' + base : base;
  if (nom !== actuel) dossier.setName(nom);
  return '';
}

function etiquetterAvecAlerte_(feuille, numero, ligne, statut) {
  if (ligne['Pôle'] === POLE_BENEVOLE) return;   // pas d'étiquette sur les dossiers bénévoles
  try {
    const erreur = etiquetterDossier_(ligne, statut);
    if (erreur) majAlerte_(feuille, numero, 'Étiquette du dossier impossible : ' + erreur);
  } catch (err) {
    majAlerte_(feuille, numero, 'Étiquette du dossier impossible : ' + err.message);
  }
}

// Menu : remet les étiquettes de tous les dossiers selon la colonne Sélection.
function etiquetterTousLesDossiers() {
  const feuille = feuilleSuivi_();
  const dernier = feuille.getLastRow();
  let faits = 0, erreurs = 0;
  for (let n = 2; n <= dernier; n++) {
    const ligne = lireLigneSuivi_(feuille, n);
    if (!ligne.id) continue;
    try {
      if (etiquetterDossier_(ligne, ligne['Sélection'])) erreurs++; else faits++;
    } catch (err) { erreurs++; }
  }
  SpreadsheetApp.getActive().toast(faits + ' dossier(s) à jour, ' + erreurs + ' introuvable(s).', 'Portail', 10);
}


// =====================================================================
// 11. DOSSIER FINAL : un participant a sa propre ligne dans Suivi
// Plus aucun lien avec la candidature : même email ou même nom de projet ne sont pas exigés.
// La ligne porte la référence d'inscription du dossier final ; l'email « dossier final reçu » est préparé et attend la référente (m2.7).
// =====================================================================
function ajouterSuiviParticipant_(p, preparerEmailRecu) {
  const id = String(p.id || '');
  const existant = id ? trouverSuivi_(id) : null;
  if (!id) return;
  if (existant) {
    if (p.invitation) {   // m2.14 : une candidature déjà là, puis le lien d'invitation : la personne devient acceptée et « Invitée »
      const f = feuilleSuivi_(), num = existant._row || 0;
      if (num) { f.getRange(num, SUIVI_HEADERS.indexOf('Sélection') + 1).setValue('Accepté'); f.getRange(num, SUIVI_HEADERS.indexOf('Origine') + 1).setValue('Invitée'); }
    }
    if (p.lie) marquerDossierFinalRecu_(existant, p.dossier, preparerEmailRecu);
    return;
  }   // déjà là : renvoi après une coupure, ou dossier relié à sa candidature : on ne double rien
  const feuille = feuilleSuivi_();
  const pole = lirePole_(p.categorie);
  const payant = String(pole.payant || '').toUpperCase() === 'OUI';
  const valeurs = { 'id': id, 'Pôle': p.categorie, 'Projet': p.projet, 'Formule': 'Individuel', 'Prénom': p.prenom, 'Nom': p.nom, 'Email': p.email,
    'Notes': (p.invitation ? 'Lien d’invitation. ' : '') + 'Dossier final : ' + (p.dossier || ''), 'Sélection': 'Accepté', 'Dossier final': 'Reçu', 'Paiement': payant ? 'À vérifier' : 'Non concerné', 'Confirmation': 'En attente',
    'Origine': p.invitation ? 'Invitée' : '' };   // m2.14 : arrivée par le lien d'invitation : badge « Invitée » dans le Portail
  const ligne = SUIVI_HEADERS.map(function (nom) { return nom === COL_ENVOYER ? false : (valeurs[nom] === undefined ? '' : valeurs[nom]); });
  const numero = premiereLigneLibreSuivi_(feuille);
  feuille.getRange(numero, 1, 1, ligne.length).setValues([ligne]);
  if (preparerEmailRecu) {
    // m2.7 : « Nous avons bien reçu ton dossier final » est PRÊT, pas envoyé : la référente relit le dossier, puis l'envoie (deux appuis) ou choisit de ne pas l'envoyer.
    // (Les accusés de candidature et de bénévole restent automatiques.)
    preparerEmail_('final_recu', lireLigneSuivi_(feuille, numero), false);
  }
}

// =====================================================================
// 12. UNE COLONNE PAR QUESTION dans l'onglet Candidatures
// Après les colonnes fixes, chaque question du formulaire a sa propre colonne
// (créée automatiquement, avec la question comme titre). On peut donc filtrer
// et trier. La colonne « Réponses » reste comme version texte de secours.
// Limite : 120 colonnes de questions, pour qu'un envoi anormal ne fasse pas exploser le Sheet.
// =====================================================================
const MAX_COLONNES_REPONSES = 120;
// Ces réponses ont déjà leur colonne fixe (Projet, Prénom, Nom, Email, Téléphone, Déjà participé).
const CLES_DEJA_EN_COLONNE = ['name', 'first_name', 'last_name', 'email', 'phone', 'past', 'past_years'];

function ecrireColonnesReponses_(onglet, reponses) {
  const base = CANDIDATURES_HEADERS.length;
  const ligne = onglet.getLastRow();
  const largeur = Math.max(onglet.getLastColumn(), base);
  const extra = onglet.getRange(1, 1, 1, largeur).getValues()[0].slice(base).map(String);
  let nouveaux = false;
  reponses.forEach(function (a) {
    if (!a.label || CLES_DEJA_EN_COLONNE.indexOf(a.k) >= 0 || extra.indexOf(a.label) >= 0 || extra.length >= MAX_COLONNES_REPONSES) return;
    extra.push(a.label);
    nouveaux = true;
  });
  if (!extra.length) return;
  if (nouveaux) {
    const entetes = onglet.getRange(1, base + 1, 1, extra.length);
    entetes.setValues([extra]);
    try { onglet.getRange(1, base).copyTo(entetes, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); } catch (err) { entetes.setFontWeight('bold'); }
    try { entetes.setWrap(true); } catch (err2) { /* mise en forme facultative */ }
  }
  const valeurs = extra.map(function (libelle) {
    const a = reponses.filter(function (x) { return x.label === libelle; })[0];
    return a ? safeCell_(a.value) : '';
  });
  onglet.getRange(ligne, base + 1, 1, extra.length).setValues([valeurs]);
}


// =====================================================================
// 13. BÉNÉVOLES : une ligne dans Suivi et l'email « merci pour ta candidature » dès l'envoi
// =====================================================================
function ajouterSuiviBenevole_(ligne, urlDossier) {
  const id = String(ligne.submission_id || '');
  if (!id || trouverSuivi_(id)) return;   // déjà là : renvoi après une coupure, on ne double rien
  ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: ligne.name, formule: 'Individuel', prenom: ligne.first_name, nom: ligne.last_name, email: ligne.email, telephone: ligne.phone, notes: urlDossier || '' }, true);
}


// =====================================================================
// 14. RÉCAP DU MATIN pour chaque référente
// Un seul email par jour et par pôle, seulement s'il y a des candidatures nouvelles.
// En mode TEST il part vers email_test, jamais vers les référentes.
// =====================================================================
function dateCellule_(v) {
  if (!v) return null;
  if (typeof v.getTime === 'function') return v;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : null;
}

function installerDeclencheurRecap_() {
  const existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'envoyerRecapReferentes'; });
  if (existe) return;
  // Ordre et orthographe de l'API Google : atHour, puis everyDays, puis inTimezone (z minuscule).
  ScriptApp.newTrigger('envoyerRecapReferentes').timeBased().atHour(8).everyDays(1).inTimezone('Europe/Paris').create();
}

function envoyerRecapReferentes() {
  // Une seule alarme pour toutes les éditions ouvertes : chacune a ses référentes et son Sheet.
  const faits = [];
  editionsLire_().filter(function (x) { return x.statut === 'ouverte'; }).forEach(function (ed) {
    choisirEdition_(ed.id);
    try { faits.push(recapReferentes_(false)); } catch (err) { Logger.log('Récap ' + ed.id + ' : ' + err.message); }
  });
  return faits[0] || { envoyes: 0 };
}

function envoyerRecapDernieres24h() {
  const r = recapReferentes_(true);
  SpreadsheetApp.getUi().alert(r.envoyes ? r.envoyes + ' email(s) récap envoyé(s) (mode ' + r.mode + ').' : 'Aucun récap à envoyer : ' + (r.raison || 'pas de nouvelle candidature') + '.');
}

function recapReferentes_(manuel) {
  if (!optionActive_('recap')) return { envoyes: 0, raison: 'le récap quotidien n’est pas activé pour ce Portail (option premium)' };
  const reglages = lireReglages_();
  const mode = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST';
  if (!manuel && String(reglages.recap_actif || 'OUI').trim().toUpperCase() === 'NON') return { envoyes: 0, mode: mode, raison: 'récap désactivé' };
  const props = PropertiesService.getScriptProperties();
  const maintenant = new Date();
  const dernier = props.getProperty(cleProp_('recap_dernier'));
  const depuis = (!manuel && dernier) ? new Date(Number(dernier)) : new Date(maintenant.getTime() - 24 * 3600 * 1000);
  const cand = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  const parPole = {};
  if (cand && cand.getLastRow() >= 2) {
    const H = CANDIDATURES_HEADERS;
    cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues().forEach(function (v) {
      const quand = dateCellule_(v[H.indexOf('Date')]);
      if (!quand || quand <= depuis || quand > maintenant || !v[H.indexOf('id')]) return;
      const pole = String(v[H.indexOf('Pôle')]);
      (parPole[pole] = parPole[pole] || []).push({ projet: v[H.indexOf('Projet')], formule: v[H.indexOf('Formule')], prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')] });
    });
  }
  const poles = lirePolesTous_();
  let envoyes = 0;
  Object.keys(parPole).forEach(function (nomPole) {
    const p = poles[normaliserNom_(nomPole)] || {};
    const destinataires = String(p.email_referent || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
    const fiche = { id: '', 'Projet': 'Récap ' + nomPole, 'Email': destinataires.join(', ') };
    if (!destinataires.length) { journal_(fiche, 'recap', 'Ignoré', "Aucune adresse dans « Email référent » du pôle " + nomPole + '.'); return; }
    const email = construireRecap_(nomPole, parPole[nomPole], p.referent, reglages, manuel);
    const vers = mode === 'REEL' ? destinataires.join(',') : (reglages.email_test || Session.getEffectiveUser().getEmail());
    if (MailApp.getRemainingDailyQuota() < destinataires.length) { journal_(fiche, 'recap', 'Erreur', 'Limite quotidienne Google atteinte.'); return; }
    try {
      envoyerMail_({ to: vers, subject: (mode === 'REEL' ? '' : '[TEST pour ' + destinataires.join(', ') + '] ') + email.objet, body: email.texte, htmlBody: email.html, name: reglages.nom_expediteur || FESTIVAL });
      journal_(fiche, 'recap', 'Envoyé', mode === 'REEL' ? '' : 'Mode TEST');
      envoyes++;
    } catch (err) { journal_(fiche, 'recap', 'Erreur', String(err && err.message ? err.message : err)); }
  });
  if (!manuel) props.setProperty(cleProp_('recap_dernier'), String(maintenant.getTime()));
  return { envoyes: envoyes, mode: mode, raison: Object.keys(parPole).length ? '' : 'pas de nouvelle candidature' };
}

function construireRecap_(pole, liste, referent, reglages, manuel) {
  const prenom = String(referent || '').trim().split(/\s+/)[0];
  const n = liste.length;
  const lignes = liste.map(function (c) {
    return '✨ ' + c.projet + (c.formule === 'Duo' ? ' (duo)' : '') + ' · ' + c.prenom + ' ' + c.nom;
  }).join('\n');
  const lien = String(reglages.lien_portail || '').trim();
  const texte = 'Bonjour' + (prenom ? ' ' + prenom : '') + ' ☀️\n\n' +
    'Voici ' + (n > 1 ? 'les nouvelles candidatures reçues' : 'la nouvelle candidature reçue') + (manuel ? ' ces dernières 24 heures' : ' depuis hier matin') + ' pour le pôle ' + pole + ' :\n\n' +
    lignes + '\n\n' +
    '📋 ' + (n > 1 ? 'Elles t\'attendent' : 'Elle t\'attend') + ' dans le Portail Festival : tu peux ' + (n > 1 ? 'les lire' : 'la lire') + ', changer son statut et répondre en un clic.\n\n' +
    (lien ? '👉 Ouvrir le Portail Festival : ' + lien + '\n\n' : '') +
    'Belle journée 🌸\nL\'équipe du ' + (reglages.edition || FESTIVAL) + ' 🌈\n\n' +
    'Tu reçois ce message seulement quand il y a du nouveau.';
  let html = versHtml_(texte, true);
  if (lien && /^https:\/\//.test(lien)) {
    // Dans l'email HTML, le lien devient un bouton (style en ligne : les messageries ignorent les feuilles de style).
    const bouton = '<a href="' + lien.replace(/"/g, '%22') + '" style="display:inline-block;padding:13px 28px;border-radius:999px;background:#B5207F;color:#ffffff;font-weight:700;text-decoration:none;font-size:16px">Ouvrir le Portail Festival</a>';
    html = html.replace(/👉 Ouvrir le Portail Festival : <a [^>]*>[^<]*<\/a>/, bouton);
  }
  return { objet: '✨ ' + n + ' nouvelle' + (n > 1 ? 's' : '') + ' candidature' + (n > 1 ? 's' : '') + ' pour le pôle ' + pole, texte: texte, html: html };
}


// Enlève des textes déjà présents dans l'onglet « Textes emails » les anciennes lignes
// « saisis exactement le même email et le même nom de projet », sans toucher au reste des modifications de l'équipe.
function nettoyerTextesContrainte_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const motif = /\n?Pour que nous retrouvions ta candidature, saisis exactement :\nEmail : \*\*\{email\}\*\*\nNom du projet : \*\*\{projet\}\*\*/;
  let modifies = 0;
  const valeurs = feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues();
  valeurs.forEach(function (l, i) {
    const corps = String(l[2] || '');
    if (motif.test(corps)) { feuille.getRange(i + 2, 3).setValue(corps.replace(motif, '')); modifies++; }
  });
  return modifies;
}


// =====================================================================
// 15. PROFILS DE DÉMONSTRATION
// Des profils fictifs, propres et COMPLETS dans chaque catégorie, pour montrer et tester le Portail.
// Tout est marqué « demo- » : le menu « Supprimer les profils de démonstration » retire tout, d'un clic.
// Les adresses finissent par @example.org (adresse réservée aux exemples) : aucun email ne part vers elles.
// La création se fait par séries : Google coupe un script après 6 minutes, donc on s'arrête avant, puis la suite reprend toute seule.
// =====================================================================
const DEMO_PREFIXE = 'demo-';
const DEMO_BUDGET_MS = 230000;
const DEMO_IMAGES = {"artiste": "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", "atelier": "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", "bienetre": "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", "artisan": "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", "antre": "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", "miam": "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", "autre": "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", "portrait": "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"};
const DEMO_DATA = {"participants": [{"cle": "artiste", "tab": "Artistes", "categorie": "Artiste", "nom": "Les Voix du Soleil", "prenom": "Léa", "famille": "Roux", "typeArtiste": "Cercle de chants", "titrePro": "", "sous": "Des chants qui ouvrent le coeur", "snippet": "Un cercle de chants du monde et de polyphonies, où le public est invité à respirer et à chanter ensemble.", "postTitle": "Les Voix du Soleil, cercle de chants du monde", "long": "Les Voix du Soleil réunissent deux voix et une guitare autour de chants venus de plusieurs continents. Chaque rencontre commence par quelques respirations, puis le cercle se forme et les mélodies s'invitent une à une.\n\nPersonne n'a besoin de savoir chanter : on apprend les refrains en les écoutant, et chacun repart avec une chanson en tête et le cœur plus léger.", "bio": "Les Voix du Soleil réunissent deux voix et une guitare autour de chants venus de plusieurs continents.", "membres": [["Léa Roux", "Chant et direction du cercle. Elle anime des cercles de chants depuis dix ans."], ["Tom Petit", "Guitare et percussions douces. Il accompagne le groupe depuis sa création."]], "slug": "les-voix-du-soleil", "liens": {"instagram": "https://example.org/instagram/les-voix-du-soleil", "facebook": "https://example.org/facebook/les-voix-du-soleil", "website": "https://example.org/les-voix-du-soleil", "other": "https://example.org/ecouter/les-voix-du-soleil", "video": "https://example.org/video/les-voix-du-soleil"}, "seoTitle": "Les Voix du Soleil, cercle de chants du monde", "alt": "Les Voix du Soleil en cercle pendant un chant", "tech": {"duration": "60 minutes", "people": "2", "sound": "2 micros, 1 entrée jack"}, "besoins": "Un tabouret et une table basse sur scène.", "statuts": {"Dossier final": "Validé", "Paiement": "Non concerné", "Confirmation": "Confirmé"}, "payant": false}, {"cle": "atelier", "tab": "Ateliers", "categorie": "Atelier", "nom": "Atelier Respiration Consciente", "prenom": "Marie", "famille": "Lambert", "typeArtiste": "", "titrePro": "Praticienne en respiration consciente", "sous": "Le souffle comme un voyage intérieur", "snippet": "Un atelier pratique pour apprendre à respirer plus lentement, à relâcher les tensions et à retrouver du calme.", "postTitle": "Atelier Respiration Consciente avec Marie Lambert", "long": "Cet atelier invite à découvrir la respiration consciente à travers des exercices simples, accessibles à toutes et à tous. On apprend à ralentir le souffle, à relâcher les épaules et à retrouver un peu de calme intérieur.\n\nChaque séance se termine par un temps de relaxation en musique douce. Il n'y a rien à réussir : il suffit d'être là, à son rythme, et de se laisser porter.", "bio": "Marie accompagne depuis dix ans des groupes dans la découverte de la respiration consciente.", "membres": [["Marie Lambert", "Animation de l'atelier, formée à la respiration consciente depuis dix ans."], ["Sam Duval", "Accompagnement du groupe et musique douce pendant la relaxation."]], "slug": "atelier-respiration-consciente", "liens": {"instagram": "https://example.org/instagram/atelier-respiration-consciente", "facebook": "https://example.org/facebook/atelier-respiration-consciente", "website": "https://example.org/atelier-respiration-consciente", "other": "https://example.org/ecouter/atelier-respiration-consciente", "video": "https://example.org/video/atelier-respiration-consciente"}, "seoTitle": "Atelier Respiration Consciente avec Marie Lambert", "alt": "Marie Lambert animant un atelier de respiration", "tech": {"workshop_duration": "90", "workshop_capacity": "20", "workshop_audio": "Micro", "workshop_electricity": "Une enceinte bluetooth", "workshop_kw": "0.3"}, "besoins": "Des tapis de sol pour 20 personnes si possible.", "statuts": {"Dossier final": "Reçu", "Paiement": "Non concerné", "Confirmation": "En attente"}, "payant": false}, {"cle": "bienetre", "tab": "Bien-être", "categorie": "Bien-être", "nom": "Massage Sonore de la Lune", "prenom": "Hugo", "famille": "Martin", "typeArtiste": "", "titrePro": "Praticien en massage sonore", "sous": "Se laisser bercer par les vibrations", "snippet": "Des séances de massage sonore avec bols chantants pour se détendre en profondeur et apaiser l'esprit.", "postTitle": "Massage Sonore de la Lune avec Hugo Martin", "long": "Le massage sonore utilise des bols chantants et des gongs posés près du corps pour procurer une détente profonde. Les vibrations douces apaisent le mental et aident à relâcher les tensions accumulées.\n\nLes séances durent vingt minutes, allongé·e sur un tapis, dans un espace calme à l'écart des scènes. Aucune expérience n'est nécessaire : il suffit de fermer les yeux et d'écouter.", "bio": "Hugo propose des séances de massage sonore depuis cinq ans, en cabinet et en festival.", "membres": [], "slug": "massage-sonore-de-la-lune", "liens": {"instagram": "https://example.org/instagram/massage-sonore-de-la-lune", "facebook": "https://example.org/facebook/massage-sonore-de-la-lune", "website": "https://example.org/massage-sonore-de-la-lune", "other": "https://example.org/ecouter/massage-sonore-de-la-lune", "video": "https://example.org/video/massage-sonore-de-la-lune"}, "seoTitle": "Massage Sonore de la Lune avec Hugo Martin", "alt": "Bols chantants posés sur un tapis", "tech": {"stand_width": "3", "stand_depth": "3", "stand_electricity": "Une lampe douce", "stand_kw": "0.2"}, "besoins": "Un emplacement au calme, loin des scènes.", "statuts": {"Dossier final": "À compléter", "Paiement": "À vérifier", "Confirmation": "En attente"}, "payant": true}, {"cle": "artisan", "tab": "Artisanat", "categorie": "Artisan", "nom": "Studio Lune", "prenom": "Ana", "famille": "Roche", "typeArtiste": "", "titrePro": "Créatrice de bijoux en argent", "sous": "Des bijoux qui gardent la lumière de la lune", "snippet": "Des bijoux en argent faits main, inspirés par la nature et la lune, créés un par un dans mon atelier.", "postTitle": "Studio Lune, bijoux en argent faits main", "long": "Studio Lune crée des bijoux en argent faits main, inspirés par la nature et par les phases de la lune. Chaque pièce est dessinée, façonnée et polie une par une dans mon atelier, avec des pierres de récupération et beaucoup de patience.\n\nSur le stand, vous pourrez toucher, essayer et choisir un bijou qui vous ressemble. Je grave volontiers un petit mot ou une date à l'intérieur d'un anneau, pour en faire un cadeau unique.", "bio": "Ana crée des bijoux en argent depuis dix ans, avec des pierres de récupération et beaucoup de patience.", "membres": [], "slug": "studio-lune", "liens": {"instagram": "https://example.org/instagram/studio-lune", "facebook": "https://example.org/facebook/studio-lune", "website": "https://example.org/studio-lune", "other": "https://example.org/ecouter/studio-lune", "video": "https://example.org/video/studio-lune"}, "seoTitle": "Studio Lune, bijoux en argent faits main", "alt": "Bijoux en argent posés sur un tissu clair", "tech": {"stand_width": "3", "stand_depth": "2", "stand_electricity": "Une lampe", "stand_kw": "0.1"}, "besoins": "Un emplacement avec un peu d'ombre.", "statuts": {"Dossier final": "Reçu", "Paiement": "Vérifié", "Confirmation": "En attente"}, "payant": true}, {"cle": "antre", "tab": "Services", "categorie": "Services", "nom": "Le Cercle des Contes", "prenom": "Sofia", "famille": "Bernard", "typeArtiste": "", "titrePro": "Conteuse et musicien", "sous": "Des histoires pour traverser la nuit", "snippet": "Un cercle de contes et de musique pour voyager entre rêve et réalité, à la lueur des bougies.", "postTitle": "Le Cercle des Contes, veillée de récits et de harpe", "long": "Le Cercle des Contes est un moment de récits et de musique à la lueur des bougies. Sofia raconte, Elias accompagne à la harpe, et l'histoire se tisse entre le rêve et la réalité.\n\nLe public s'installe sur des coussins, au plus près des conteurs. Les histoires sont adaptées à tous les âges, et chacun est invité à partager un souvenir ou un mot à la fin de la veillée.", "bio": "Sofia raconte, Elias accompagne à la harpe : leurs histoires se partagent comme on partage une soupe chaude.", "membres": [["Sofia Bernard", "Conteuse. Elle raconte des histoires du monde entier depuis quinze ans."], ["Elias Noël", "Harpiste. Il accompagne les récits de mélodies improvisées."]], "slug": "le-cercle-des-contes", "liens": {"instagram": "https://example.org/instagram/le-cercle-des-contes", "facebook": "https://example.org/facebook/le-cercle-des-contes", "website": "https://example.org/le-cercle-des-contes", "other": "https://example.org/ecouter/le-cercle-des-contes", "video": "https://example.org/video/le-cercle-des-contes"}, "seoTitle": "Le Cercle des Contes, veillée de récits et de harpe", "alt": "Une conteuse et un harpiste à la lueur des bougies", "tech": {"stand_width": "4", "stand_depth": "4", "stand_electricity": "Des bougies LED et une lampe", "stand_kw": "0.1"}, "besoins": "Une pièce sombre et calme pour une trentaine de personnes.", "statuts": {"Dossier final": "Validé", "Paiement": "Non concerné", "Confirmation": "Confirmé"}, "payant": true}, {"cle": "miam", "tab": "Restauration", "categorie": "Restauration", "nom": "Cuisine du Soleil", "prenom": "Camille", "famille": "Durand", "typeArtiste": "", "titrePro": "Cuisine végétale de saison", "sous": "Le goût du jardin dans votre assiette", "snippet": "Une cuisine végétale, simple et généreuse, préparée avec des produits locaux et de saison.", "postTitle": "Cuisine du Soleil, cuisine végétale de saison", "long": "La Cuisine du Soleil prépare une cuisine végétale, simple et généreuse, avec des légumes de saison achetés à de petits producteurs voisins. Les plats changent selon les récoltes et se mangent aussi bien assis que sur le pouce.\n\nTout est fait sur place, avec des produits locaux, des contenants réutilisables et un tri attentif des déchets. Il y a toujours une option vegan et une option sans gluten.", "bio": "Camille cuisine végétal depuis toujours, avec des légumes de petits producteurs voisins.", "membres": [], "slug": "cuisine-du-soleil", "liens": {"instagram": "https://example.org/instagram/cuisine-du-soleil", "facebook": "https://example.org/facebook/cuisine-du-soleil", "website": "https://example.org/cuisine-du-soleil", "other": "https://example.org/ecouter/cuisine-du-soleil", "video": "https://example.org/video/cuisine-du-soleil"}, "seoTitle": "Cuisine du Soleil, cuisine végétale de saison", "alt": "Un stand de cuisine végétale avec des légumes colorés", "tech": {"stand_width": "3", "stand_depth": "3", "stand_electricity": "Plaque à induction et mixeur", "stand_kw": "3"}, "besoins": "Un point d'eau à proximité et un branchement de 3 kW.", "statuts": {"Dossier final": "Reçu", "Paiement": "À vérifier", "Confirmation": "En attente"}, "payant": true}, {"cle": "autre", "tab": "Autres", "categorie": "Autre", "nom": "Jardin des Graines", "prenom": "Paul", "famille": "Girard", "typeArtiste": "", "titrePro": "Association de partage de semences", "sous": "Semer aujourd'hui, partager demain", "snippet": "Une association qui échange des graines anciennes et apprend à les semer, en famille ou entre amis.", "postTitle": "Jardin des Graines, partage de semences paysannes", "long": "Le Jardin des Graines est une association qui échange des semences paysannes et apprend à les semer. Sur notre stand, on peut repartir avec des sachets de graines anciennes, des conseils de culture et l'envie de planter.\n\nNous proposons aussi un petit atelier de semis pour les enfants : chacun repart avec un pot de terre et une graine à faire pousser chez soi.", "bio": "Le Jardin des Graines rassemble des jardiniers amateurs autour du partage de semences paysannes.", "membres": [], "slug": "jardin-des-graines", "liens": {"instagram": "https://example.org/instagram/jardin-des-graines", "facebook": "https://example.org/facebook/jardin-des-graines", "website": "https://example.org/jardin-des-graines", "other": "https://example.org/ecouter/jardin-des-graines", "video": "https://example.org/video/jardin-des-graines"}, "seoTitle": "Jardin des Graines, partage de semences paysannes", "alt": "Des sachets de graines anciennes sur une table", "tech": {"stand_width": "3", "stand_depth": "2", "stand_electricity": "Aucune", "stand_kw": "0"}, "besoins": "Une table et deux chaises.", "statuts": {"Dossier final": "Reçu", "Paiement": "Non concerné", "Confirmation": "En attente"}, "payant": false}], "candidatures": [{"cle": "artiste", "pole": "Artiste", "nom": "Trio Aurore", "prenom": "Inès", "famille": "Moreau", "formule": "Individuel", "selection": "Accepté", "passe": "Oui, 2025", "reponses": [["Ton activité en une phrase", "Un trio de chants du monde et de violoncelle, pour chanter ensemble"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/trio-aurore et https://example.org/instagram/trio-aurore"], ["Type de proposition", "Cercle de chants"], ["Les personnes du groupe (une ligne par personne : prénom, nom, rôle)", "Inès Moreau, chant et direction\nPaul Aubert, violoncelle\nNora Blanc, voix et percussions"], ["Durée proposée (en minutes)", "75"], ["Instruments utilisés", "Violoncelle, harmonium, petites percussions"], ["Micros et appareils à brancher", "3 micros, 1 entrée jack pour l'harmonium"], ["As-tu une fiche technique ?", "Oui"], ["Lien vidéo ou audio", "https://example.org/trio-aurore/video"], ["Autres besoins ou contraintes à signaler ?", "Une petite scène stable et un éclairage doux."]], "requis": ["Ton activité en une phrase", "Type de proposition", "Les personnes du groupe (une ligne par personne : prénom, nom, rôle)", "Durée proposée (en minutes)", "Instruments utilisés", "Micros et appareils à brancher", "As-tu une fiche technique ?", "Lien vidéo ou audio"]}, {"cle": "atelier", "pole": "Atelier", "nom": "Yoga du Coeur", "prenom": "Nina", "famille": "Faure", "formule": "Individuel", "selection": "À étudier", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des séances de yoga doux en plein air, pour tous les niveaux"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/yoga-du-coeur"], ["Titre de l’atelier", "Yoga doux du matin"], ["Que vont vivre ou faire les participants ?", "Une séance de yoga doux en plein air : étirements lents, respiration et relaxation finale. Aucun niveau n'est requis, chacun va à son rythme."], ["Les animateurs (une ligne par personne : prénom, nom, rôle)", "Nina Faure, professeure de yoga\nLucas Fabre, assistant et musique douce"], ["Durée (en minutes)", "75"], ["Nombre maximum de participant·es", "25"], ["Public visé et prérequis", "Tous publics, aucun prérequis"], ["Besoin d’un micro ou d’une enceinte fournie par le festival ?", "Micro"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Une enceinte bluetooth (30 W) et un micro sans fil (10 W)"], ["Puissance électrique totale nécessaire (en kW)", "0.1"], ["Autres besoins ou contraintes à signaler ?", "Un espace à l'ombre si possible."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Titre de l’atelier", "Que vont vivre ou faire les participants ?", "Les animateurs (une ligne par personne : prénom, nom, rôle)", "Durée (en minutes)", "Nombre maximum de participant·es", "Public visé et prérequis", "Besoin d’un micro ou d’une enceinte fournie par le festival ?", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "bienetre", "pole": "Bien-être", "nom": "Tisanes du Matin", "prenom": "Louise", "famille": "Chevalier", "formule": "Individuel", "selection": "Liste d'attente", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des mélanges de tisanes bio faits maison, à déguster sur place"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/tisanes-du-matin"], ["Pratiques ou prestations proposées", "Dégustation de tisanes bio, conseils d'infusion et mélanges sur mesure"], ["Déroulement d’une séance et durée (en minutes)", "Une dégustation guidée de 20 minutes, avec des conseils personnalisés pour chaque personne"], ["Séances individuelles ou collectives ?", "Collectives"], ["Nombre de personnes par séance collective", "8"], ["Expérience ou formation dans cette pratique", "Herboriste de formation, dix ans de pratique sur les marchés et en festival"], ["Tarifs prévus pour les festivaliers", "Dégustation gratuite, sachets de tisane de 5 à 8 euros"], ["Praticiens présents : nombre, noms et pratiques", "2 personnes : Louise Chevalier, herboriste, et Agathe Noël, assistante"], ["Largeur nécessaire, tente comprise (en mètres)", "3"], ["Profondeur nécessaire, tente comprise (en mètres)", "2"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Une bouilloire (2 000 W)"], ["Puissance électrique totale nécessaire (en kW)", "2"], ["Autres besoins ou contraintes à signaler ?", "Un point d'eau si possible."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Pratiques ou prestations proposées", "Déroulement d’une séance et durée (en minutes)", "Séances individuelles ou collectives ?", "Nombre de personnes par séance collective", "Praticiens présents : nombre, noms et pratiques", "Largeur nécessaire, tente comprise (en mètres)", "Profondeur nécessaire, tente comprise (en mètres)", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "artisan", "pole": "Artisan", "nom": "Bois Doux", "prenom": "Éva", "famille": "Roy", "formule": "Duo", "selection": "Accepté", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des objets en bois tourné faits main : bols, cuillères, jouets"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/bois-doux"], ["Que proposes-tu précisément à la vente sur ton stand ?", "Cuillères, bols et planches en bois tourné, jouets en bois pour les enfants"], ["Ces produits sont…", "Conçus par moi, Fabriqués par moi"], ["Ta démarche de conception et de fabrication", "Tout est tourné et poncé à la main dans notre atelier, avec du bois local non traité et de l'huile alimentaire."], ["Combien de personnes seront sur le stand ?", "Duo (2 personnes)"], ["Exposant 1 : nom", "Éva Roy"], ["Exposant 2 : nom", "Théo Roy"], ["Largeur nécessaire, tente comprise (en mètres)", "3"], ["Profondeur nécessaire, tente comprise (en mètres)", "2"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Un petit tour à bois pour la démonstration (500 W)"], ["Puissance électrique totale nécessaire (en kW)", "0.5"], ["Autres besoins ou contraintes à signaler ?", "Une table de plus pour la démonstration si possible."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Que proposes-tu précisément à la vente sur ton stand ?", "Ces produits sont…", "Combien de personnes seront sur le stand ?", "Exposant 1 : nom", "Exposant 2 : nom", "Largeur nécessaire, tente comprise (en mètres)", "Profondeur nécessaire, tente comprise (en mètres)", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "antre", "pole": "Services", "nom": "Lanternes de Nuit", "prenom": "Yanis", "famille": "Colin", "formule": "Individuel", "selection": "Refusé", "passe": "Non", "reponses": [["Ton activité en une phrase", "Un spectacle de lanternes et de marionnettes d'ombres"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/lanternes-de-nuit"], ["Quelle activité proposes-tu ?", "Spectacle de lanternes et de marionnettes d'ombres"], ["Comment se déroule ton activité ?", "Le public entre dans une salle sombre. Le spectacle dure 30 minutes, puis chacun peut essayer les marionnettes."], ["Intervenants : nombre, noms et rôles", "2 personnes : Yanis Colin, marionnettiste, et Lila Colin, lumières"], ["Accès à ton activité", "Places limitées, avec inscription"], ["Nombre de places par séance", "20"], ["Surface et configuration souhaitées (en mètres)", "4 mètres sur 4, dans une salle sombre"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Quatre lampes LED (80 W au total)"], ["Puissance électrique totale nécessaire (en kW)", "0.1"], ["Autres besoins ou contraintes à signaler ?", "Une salle qui peut être entièrement occultée."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Quelle activité proposes-tu ?", "Comment se déroule ton activité ?", "Intervenants : nombre, noms et rôles", "Accès à ton activité", "Nombre de places par séance", "Surface et configuration souhaitées (en mètres)", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "miam", "pole": "Restauration", "nom": "Crêpes du Marché", "prenom": "Rose", "famille": "Lemaire", "formule": "Individuel", "selection": "À étudier", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des crêpes sucrées et salées, au sarrasin et au blé"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/crepes-du-marche"], ["Nom de l’activité et ce que tu proposes à manger ou à boire", "Crêperie : crêpes sucrées et salées, boissons chaudes"], ["Menus, produits et prix envisagés", "Crêpe au sucre 3 euros, crêpe complète 7 euros, crêpe au chocolat 4 euros, thé et chocolat chaud 2 euros"], ["Options alimentaires", "Végétarien, Sans gluten"], ["Installation", "Stand"], ["Emprise totale, véhicule et espace de travail compris (en mètres)", "3 mètres sur 2"], ["Nombre de personnes dans l’équipe", "2"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Deux crêpières (3 000 W chacune)"], ["Puissance électrique totale nécessaire (en kW)", "6"], ["As-tu besoin d’un accès à l’eau ?", "Oui"], ["Précise ton besoin en eau", "Un point d'eau potable à proximité pour la pâte et le nettoyage"], ["Utilises-tu du gaz ?", "Non"], ["Besoins pour le froid, les eaux usées et les déchets", "Une glacière, tri des déchets sur place et reprise des déchets chaque soir"], ["Autres besoins ou contraintes à signaler ?", "Une table de service supplémentaire."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Nom de l’activité et ce que tu proposes à manger ou à boire", "Menus, produits et prix envisagés", "Options alimentaires", "Installation", "Emprise totale, véhicule et espace de travail compris (en mètres)", "Nombre de personnes dans l’équipe", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "As-tu besoin d’un accès à l’eau ?", "Précise ton besoin en eau", "Utilises-tu du gaz ?", "Besoins pour le froid, les eaux usées et les déchets", "Ton numéro de SIRET"]}, {"cle": "autre", "pole": "Autre", "nom": "Atelier des Cerfs-volants", "prenom": "Jules", "famille": "Perrin", "formule": "Individuel", "selection": "Accepté", "passe": "Non", "reponses": [["Ton activité en une phrase", "Construire et faire voler des cerfs-volants en famille"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/cerfs-volants"], ["Dis-nous ce que tu proposes et ce dont tu as besoin", "Atelier de construction et de vol de cerfs-volants pour les familles. Besoin : un espace dégagé d'environ 10 mètres sur 10, quelques tables, pas d'électricité."], ["Autres besoins ou contraintes à signaler ?", "Un espace ouvert, sans arbres autour."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Dis-nous ce que tu proposes et ce dont tu as besoin", "Ton numéro de SIRET"]}], "benevoles": [{"cle": "01", "prenom": "Clara", "famille": "Dupuis", "e1": "Accueil", "e2": "CATERING", "selection": "Accepté", "texte": "J'ai déjà aidé à l'accueil d'un festival de quartier et j'adore rencontrer les gens. Je suis ponctuelle et souriante, et je peux aussi aider en cuisine si besoin."}, {"cle": "02", "prenom": "Mathis", "famille": "Garnier", "e1": "INSTALLATION/DÉSINSTALLATION", "e2": "PARKING/CAMPING", "selection": "À étudier", "texte": "Je suis disponible toute la semaine avant le festival pour le montage. Je sais utiliser des outils, conduire un utilitaire et porter des charges."}, {"cle": "03", "prenom": "Zoé", "famille": "Lefèvre", "e1": "Propreté et tri", "e2": "BUVETTE (sans alcool)", "selection": "Liste d'attente", "texte": "Très sensible à l'écologie, je voudrais aider l'équipe Propreté et tri pour le tri des déchets et la sensibilisation du public."}, {"cle": "04", "prenom": "Samir", "famille": "Haddad", "e1": "CATERING", "e2": "SNACK (incluant le petit-déjeuner)/CRÊPES", "selection": "Refusé", "texte": "Je peux aider en cuisine le samedi seulement. Je n'ai pas d'expérience mais je suis très motivé et j'apprends vite."}, {"cle": "05", "prenom": "Alice", "famille": "Renard", "e1": "Point info", "e2": "Accueil", "selection": "À étudier", "texte": "Infirmière de formation, je souhaite proposer mon aide à l'infirmerie du festival et accueillir les personnes avec douceur."}]};

function demoPdf_(titre, nomFichier) {
  const flux = 'BT /F1 18 Tf 60 760 Td (' + titre + ') Tj 0 -28 Td /F1 12 Tf (Document de demonstration - sans valeur) Tj ET';
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + flux.length + ' >>\nstream\n' + flux + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const positions = [];
  objets.forEach(function (o, i) { positions.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const debutXref = pdf.length;
  pdf += 'xref\n0 ' + (objets.length + 1) + '\n0000000000 65535 f \n' + positions.map(function (p) { return ('0000000000' + p).slice(-10) + ' 00000 n \n'; }).join('');
  pdf += 'trailer\n<< /Size ' + (objets.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + debutXref + '\n%%EOF';
  return Utilities.newBlob(pdf, 'application/pdf', nomFichier);
}
function demoImage_(cle, nomFichier) { return Utilities.newBlob(Utilities.base64Decode(DEMO_IMAGES[cle]), 'image/jpeg', nomFichier); }
function demoLien_(fichier) { return 'https://drive.google.com/file/d/' + fichier.getId() + '/view'; }
function demoSlug_(texte) { return String(texte).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
function demoMail_(prenom, famille) { return demoSlug_(prenom) + '.' + demoSlug_(famille) + '@example.org'; }
function demoVide_(v) { return v === undefined || v === null || String(v).trim() === ''; }

function demoTaches_() {
  return DEMO_DATA.participants.map(function (p) { return { type: 'part', cle: p.cle, id: DEMO_PREFIXE + 'part-' + p.cle }; })
    .concat(DEMO_DATA.candidatures.map(function (c) { return { type: 'cand', cle: c.cle, id: DEMO_PREFIXE + 'cand-' + c.cle }; }))
    .concat(DEMO_DATA.benevoles.map(function (b) { return { type: 'benev', cle: b.cle, id: DEMO_PREFIXE + 'benev-' + b.cle }; }));
}
function demoRacine_() {
  const racine = racineEdition_();
  const it = racine.getFoldersByName('DEMO');
  return it.hasNext() ? it.next() : racine.createFolder('DEMO');
}

function demoCreerParticipant_(p, racine, classeur, jour) {
  const id = DEMO_PREFIXE + 'part-' + p.cle;
  const dossier = racine.createFolder('DEMO - ' + p.nom);
  const photos = dossier.createFolder('Photos');
  const galerie = photos.createFolder('Galerie');
  const slug = p.slug;
  const principale = photos.createFile(demoImage_(p.cle, slug + '-principale.jpg'));
  galerie.createFile(demoImage_(p.cle, slug + '-galerie-1.jpg'));
  galerie.createFile(demoImage_(p.cle, slug + '-galerie-2.jpg'));
  galerie.createFile(demoImage_(p.cle, slug + '-galerie-3.jpg'));
  const personne = demoSlug_(p.prenom + ' ' + p.famille);
  const fiche = dossier.createFile(demoPdf_('Fiche - ' + demoSlug_(p.nom), 'fiche-' + slug + '.pdf'));
  const contrat = dossier.createFile(demoPdf_('Contrat signe - ' + demoSlug_(p.nom), personne + '_' + jour + '_contrat-signe.pdf'));
  const preuve = p.payant ? dossier.createFile(demoPdf_('Preuve de paiement - ' + demoSlug_(p.nom), personne + '_' + jour + '_preuve-de-paiement.pdf')) : null;
  const assurance = p.categorie !== 'Artiste' ? dossier.createFile(demoPdf_('Assurance RC - ' + demoSlug_(p.nom), personne + '_' + jour + '_assurance-rc.pdf')) : null;
  const email = demoMail_(p.prenom, p.famille);
  const row = {
    category: p.categorie, name: p.nom, drive_folder: dossier.getUrl(), document_url: demoLien_(fiche), phone: '0600000000', email: email,
    first_name: p.prenom, last_name: p.famille, post_title: p.postTitle, subtitle: p.sous, post_content: p.long, bio: p.bio,
    artist_type: p.typeArtiste || '', title_pro: p.titrePro || '',
    instagram: p.liens.instagram, facebook: p.liens.facebook, website: p.liens.website, other_link: p.liens.other, video_url: p.liens.video,
    post_excerpt: p.snippet, seo_title: p.seoTitle, alt_text: p.alt, slug: slug,
    featured_image: demoLien_(principale), gallery_folder: galerie.getUrl(), gallery_formats: 'square | square | square',
    other_needs: p.besoins, consent: 'OUI', timestamp: timestamp_(), submission_id: id,
    contract_file: demoLien_(contrat), payment_proof: preuve ? demoLien_(preuve) : '', insurance_file: assurance ? demoLien_(assurance) : ''
  };
  (p.membres || []).forEach(function (m, k) { row['member_' + (k + 1) + '_name'] = m[0]; row['member_' + (k + 1) + '_bio'] = m[1]; });
  Object.assign(row, { duration: p.tech.duration, people_on_stage: p.tech.people, sound_connections: p.tech.sound,
    workshop_duration: p.tech.workshop_duration, workshop_capacity: p.tech.workshop_capacity, workshop_audio: p.tech.workshop_audio,
    workshop_electricity: p.tech.workshop_electricity, workshop_kw: p.tech.workshop_kw,
    stand_width_m: p.tech.stand_width, stand_depth_m: p.tech.stand_depth, stand_electricity: p.tech.stand_electricity, stand_kw: p.tech.stand_kw });
  append_(classeur, p.tab, row);
  append_(classeur, 'Toutes les inscriptions', row);
  // la ligne de Suivi vient en dernier : c'est elle qui dit « ce profil est terminé »
  ajouterSuiviParticipant_({ id: id, categorie: p.categorie, projet: p.nom, prenom: p.prenom, nom: p.famille, email: email, dossier: dossier.getUrl() }, false);
  demoStatuts_(id, p.statuts);
}

function demoCreerCandidature_(c, racine, classeur) {
  const id = DEMO_PREFIXE + 'cand-' + c.cle;
  const feuille = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const dossier = racine.createFolder('DEMO - Candidature ' + c.nom);
  dossier.createFile(demoImage_(c.cle, 'photo-1.jpg'));
  dossier.createFile(demoImage_(c.cle, 'photo-2.jpg'));
  dossier.createFile(demoImage_(c.cle, 'photo-3.jpg'));
  const fiche = dossier.createFile(demoPdf_('Candidature - ' + demoSlug_(c.nom), 'candidature-' + demoSlug_(c.nom) + '.pdf'));
  const email = demoMail_(c.prenom, c.famille);
  const reponses = c.reponses.map(function (r, k) { return { k: 'demo' + k, label: r[0], value: r[1] }; });
  feuille.appendRow([timestamp_(), id, c.pole, c.nom, c.formule, c.prenom, c.famille, email, '0600000000', c.passe, dossier.getUrl(), demoLien_(fiche),
    reponses.map(function (r) { return r.label + ' : ' + r.value; }).join('\n'), '']);
  ecrireColonnesReponses_(feuille, reponses);
  ajouterSuivi_({ id: id, pole: c.pole, projet: c.nom, formule: c.formule, prenom: c.prenom, nom: c.famille, email: email, notes: dossier.getUrl() }, false);
  demoStatuts_(id, { 'Sélection': c.selection });
}

function demoCreerBenevole_(b, racine, classeur) {
  const id = DEMO_PREFIXE + 'benev-' + b.cle;
  const dossier = racine.createFolder('DEMO - Bénévole ' + b.prenom + ' ' + b.famille);
  const slug = demoSlug_(b.prenom + ' ' + b.famille);
  dossier.createFile(demoImage_('portrait', slug + '-portrait.jpg'));
  const fiche = dossier.createFile(demoPdf_('Benevole - ' + slug, 'benevole-' + slug + '.pdf'));
  const email = demoMail_(b.prenom, b.famille);
  append_(classeur, 'Bénévoles', { category: 'Bénévole', name: b.prenom + ' ' + b.famille, drive_folder: dossier.getUrl(), document_url: demoLien_(fiche), phone: '0600000000', email: email,
    first_name: b.prenom, last_name: b.famille, volunteer_team_1: b.e1, volunteer_team_2: b.e2, volunteer_motivation: b.texte, timestamp: timestamp_(), submission_id: id });
  ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: b.prenom + ' ' + b.famille, formule: 'Individuel', prenom: b.prenom, nom: b.famille, email: email, notes: dossier.getUrl() }, false);
  demoStatuts_(id, { 'Sélection': b.selection });
}

function demoStatuts_(id, valeurs) {
  const feuille = feuilleSuivi_();
  const ligne = trouverSuivi_(id);
  if (!ligne) return;
  Object.keys(valeurs).forEach(function (nom) {
    const colonne = SUIVI_HEADERS.indexOf(nom) + 1;
    if (colonne) feuille.getRange(ligne._row, colonne).setValue(valeurs[nom]);
  });
}

// Fait autant de profils que possible avant la limite de temps de Google. Retourne où on en est.
function demoTraiter_() {
  const debut = Date.now();
  const props = PropertiesService.getScriptProperties();
  const taches = demoTaches_();
  const classeur = classeur_();
  const racine = demoRacine_();
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const interrompu = props.getProperty(cleProp_('demo_encours'));
  if (interrompu) { demoSupprimerLignes_(function (v) { return v === interrompu; }); props.deleteProperty(cleProp_('demo_encours')); }   // un profil resté à moitié est refait proprement
  let faits = 0;
  for (let i = 0; i < taches.length; i++) {
    const t = taches[i];
    if (trouverSuivi_(t.id)) { faits++; continue; }
    if (Date.now() - debut > DEMO_BUDGET_MS) break;
    props.setProperty(cleProp_('demo_encours'), t.id);
    if (t.type === 'part') demoCreerParticipant_(DEMO_DATA.participants.filter(function (p) { return p.cle === t.cle; })[0], racine, classeur, jour);
    else if (t.type === 'cand') demoCreerCandidature_(DEMO_DATA.candidatures.filter(function (c) { return c.cle === t.cle; })[0], racine, classeur);
    else demoCreerBenevole_(DEMO_DATA.benevoles.filter(function (b) { return b.cle === t.cle; })[0], racine, classeur);
    props.deleteProperty(cleProp_('demo_encours'));
    faits++;
  }
  const resultat = { faits: faits, total: taches.length, fini: faits >= taches.length };
  if (resultat.fini) {
    const problemes = verifierProfilsDemo_();
    resultat.problemes = problemes;
    props.setProperty(cleProp_('demo_resultat'), JSON.stringify({ problemes: problemes, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') }));
  }
  return resultat;
}

// Vérifie que chaque profil a TOUTES ses informations avant de dire « c'est bon ». Retourne la liste de ce qui manque.
function verifierProfilsDemo_() {
  const problemes = [];
  const classeur = classeur_();
  DEMO_DATA.participants.forEach(function (p) {
    const id = DEMO_PREFIXE + 'part-' + p.cle;
    const o = eqLireOnglet_(p.tab).filter(function (x) { return String(x.submission_id) === id; })[0];
    if (!o) { problemes.push(p.nom + ' : absent de l\'onglet ' + p.tab); return; }
    const colonnes = columnsFor_(p.tab);
    const connue = function (cle) { return colonnes.some(function (c) { return c.key === cle; }); };
    let requis = ['name', 'first_name', 'last_name', 'email', 'phone', 'post_title', 'subtitle', 'post_content', 'bio', 'post_excerpt', 'seo_title', 'slug', 'alt_text',
      'featured_image', 'gallery_folder', 'drive_folder', 'document_url', 'instagram', 'facebook', 'website', 'other_link', 'video_url', 'other_needs', 'contract_file', p.tab === 'Artistes' ? 'artist_type' : 'title_pro'];
    if (['Artistes', 'Ateliers', 'Services'].indexOf(p.tab) >= 0) requis = requis.concat(['member_1_name', 'member_1_bio', 'member_2_name', 'member_2_bio']);
    requis = requis.concat(colonnes.map(function (c) { return c.key; }).filter(function (k) { return /^(duration|people_on_stage|sound_connections|workshop_|stand_)/.test(k); }));
    if (p.payant) requis.push('payment_proof');
    if (p.tab !== 'Artistes') requis.push('insurance_file');
    requis.forEach(function (cle) {
      const colonne = colonnes.filter(function (c) { return c.key === cle; })[0];
      if (connue(cle) && demoVide_(o[cle])) problemes.push(p.nom + ' : « ' + colonne.label + ' » est vide');
    });
    if (!trouverSuivi_(id)) problemes.push(p.nom + ' : pas de ligne de suivi');
  });
  // candidatures : toutes les questions du pôle, pas seulement quelques-unes
  const feuille = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const donnees = feuille ? feuille.getDataRange().getValues() : [];
  const entetes = donnees.length ? donnees[0] : [];
  const iId = entetes.indexOf('id');
  DEMO_DATA.candidatures.forEach(function (c) {
    const id = DEMO_PREFIXE + 'cand-' + c.cle;
    const ligne = donnees.filter(function (l, k) { return k > 0 && l[iId] === id; })[0];
    if (!ligne) { problemes.push(c.nom + ' : absente de l\'onglet Candidatures'); return; }
    ['Pôle', 'Projet', 'Prénom', 'Nom', 'Email', 'Téléphone', 'Dossier Drive', 'Fiche'].forEach(function (nom) {
      if (demoVide_(ligne[entetes.indexOf(nom)])) problemes.push(c.nom + ' : « ' + nom + ' » est vide');
    });
    c.reponses.forEach(function (r) {
      const colonne = entetes.indexOf(r[0]);
      if (colonne < 0 || demoVide_(ligne[colonne])) problemes.push(c.nom + ' : réponse manquante à « ' + r[0] + ' »');
    });
    if (!trouverSuivi_(id)) problemes.push(c.nom + ' : pas de ligne de suivi');
  });
  DEMO_DATA.benevoles.forEach(function (b) {
    const id = DEMO_PREFIXE + 'benev-' + b.cle;
    const o = eqLireOnglet_('Bénévoles').filter(function (x) { return String(x.submission_id) === id; })[0];
    const nom = b.prenom + ' ' + b.famille;
    if (!o) { problemes.push(nom + ' : absent de l\'onglet Bénévoles'); return; }
    ['name', 'first_name', 'last_name', 'email', 'phone', 'volunteer_team_1', 'volunteer_team_2', 'volunteer_motivation', 'drive_folder', 'document_url'].forEach(function (cle) {
      if (demoVide_(o[cle])) problemes.push(nom + ' : « ' + cle + ' » est vide');
    });
    if (!trouverSuivi_(id)) problemes.push(nom + ' : pas de ligne de suivi');
  });
  return problemes;
}

function demoPlanifierSuite_() {
  demoArreterSuite_();
  PropertiesService.getScriptProperties().setProperty('continuation_edition', edition_().id);
  ScriptApp.newTrigger('continuerProfilsDemo').timeBased().after(60 * 1000).create();
}
function demoArreterSuite_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'continuerProfilsDemo') ScriptApp.deleteTrigger(t); });
}

function demoPoserReglage_(cle, valeur, explication) {
  const feuille = classeur_().getSheetByName(P_TABS.REGLAGES);
  cacheInvalider_();   // m2.32 : on écrit ici, le cache est vidé
  if (!feuille) return;
  const n = Math.max(feuille.getLastRow() - 1, 0);
  const cles = n ? feuille.getRange(2, 1, n, 1).getValues() : [];
  for (let i = 0; i < cles.length; i++) if (String(cles[i][0]).trim() === cle) { feuille.getRange(i + 2, 2).setValue(valeur); return; }
  feuille.appendRow([cle, valeur, explication || '']);
}

function demoTexteFinal_(r) {
  if (r.problemes && r.problemes.length) {
    return 'Profils créés, mais INCOMPLETS (' + r.problemes.length + ' problème(s)) :\n- ' + r.problemes.slice(0, 12).join('\n- ') +
      (r.problemes.length > 12 ? '\n... et ' + (r.problemes.length - 12) + ' autre(s)' : '') + "\n\nUtilise « Supprimer les profils de démonstration » puis recrée-les.";
  }
  return 'Profils de démonstration créés et VÉRIFIÉS : ' + DEMO_DATA.participants.length + ' participants (un par catégorie), ' + DEMO_DATA.candidatures.length + ' candidatures et ' +
    DEMO_DATA.benevoles.length + " bénévoles, tous complets. Aucun email n'est parti. Ouvre le Portail et clique sur Actualiser.";
}

function demoMajStatut_(r) {
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const texte = r.fini
    ? (r.problemes && r.problemes.length ? 'Terminé le ' + maintenant + ' MAIS incomplet : ' + r.problemes.length + ' problème(s)' : 'Terminé et vérifié le ' + maintenant + ' : ' + r.total + ' profils complets')
    : 'En cours : ' + r.faits + ' profils sur ' + r.total + ' (mise à jour ' + maintenant + ')';
  PropertiesService.getScriptProperties().setProperty(cleProp_('demo_statut'), texte);
  demoPoserReglage_('demo_statut', texte, 'Avancement des profils de démonstration (lecture seule, écrit par le script).');
}

// =====================================================================
// RÉGÉNÉRER LES DOCUMENTS (nouvelle mise en page)
// Refait le Google Doc de chaque participant et de chaque bénévole. Par séries : si le temps du script est presque écoulé,
// la suite reprend toute seule une minute plus tard (un document par ligne, jamais deux fois, jamais oublié).
// =====================================================================
let REGEN_BUDGET_MS = 230000;
let REGEN_PAR_SERIE = 100000;   // nombre maximum de documents par série (réduit seulement par les tests)

function regenTaches_() {
  const taches = [];
  Object.keys(TABS).forEach(function (categorie) {
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      if (o.submission_id && o.drive_folder) taches.push({ tab: TABS[categorie], id: String(o.submission_id), nom: String(o.name || ''), ligne: o });
    });
  });
  return taches;
}

function regenTraiter_() {
  const props = PropertiesService.getScriptProperties();
  const etat = JSON.parse(props.getProperty(cleProp_('regen_etat')) || 'null');
  if (!etat) return null;
  const debut = Date.now();
  const classeur = classeur_();
  const taches = regenTaches_();
  etat.total = taches.length;
  let dansCetteSerie = 0;
  while (etat.suivant < taches.length && Date.now() - debut < REGEN_BUDGET_MS && dansCetteSerie < REGEN_PAR_SERIE) {
    const t = taches[etat.suivant];
    try {
      const url = reconstruireUneFiche_(classeur, t.tab, t.ligne);
      if (url) etat.ok++;
      else { etat.ko++; if (etat.echecs.length < 10) etat.echecs.push(t.nom + ' : document non créé'); }
    } catch (err) {
      etat.ko++;
      if (etat.echecs.length < 10) etat.echecs.push(t.nom + ' : ' + String(err && err.message ? err.message : err).slice(0, 90));
    }
    etat.suivant++;
    dansCetteSerie++;
    props.setProperty(cleProp_('regen_etat'), JSON.stringify(etat));
  }
  etat.fini = etat.suivant >= taches.length;
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  props.setProperty(cleProp_('regen_etat'), JSON.stringify(etat));
  props.setProperty(cleProp_('regen_statut'), etat.fini
    ? 'Terminé le ' + maintenant + ' : ' + etat.ok + ' document(s) refait(s)' + (etat.ko ? ', ' + etat.ko + ' à vérifier' : '')
    : 'En cours : ' + etat.suivant + ' sur ' + etat.total + ' (mise à jour ' + maintenant + ')');
  return etat;
}

function regenTexte_(etat) {
  let texte = etat.ok + ' document(s) refait(s) avec la nouvelle mise en page.';
  if (etat.ko) texte += '\n\n' + etat.ko + ' à vérifier :\n- ' + etat.echecs.join('\n- ');
  return texte;
}
function regenPlanifierSuite_() {
  regenArreterSuite_();
  PropertiesService.getScriptProperties().setProperty('continuation_edition', edition_().id);
  ScriptApp.newTrigger('continuerRegenerationDocuments').timeBased().after(60 * 1000).create();
}
function regenArreterSuite_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'continuerRegenerationDocuments') ScriptApp.deleteTrigger(t); });
}

// Menu : refait les documents de tous les participants et bénévoles
function regenererDocuments() {
  const ui = SpreadsheetApp.getUi();
  const taches = regenTaches_();
  if (!taches.length) { ui.alert("Aucun participant ni bénévole n'a encore de dossier : rien à refaire."); return; }
  const reponse = ui.alert('Régénérer les documents',
    'Cela refait le Google Doc de ' + taches.length + ' dossier(s) (participants et bénévoles) avec la nouvelle mise en page.\n\n' +
    "ATTENTION : le contenu de chaque document est remplacé. Ce que quelqu'un aurait écrit à la main dans un de ces documents sera perdu. Les photos, les dossiers Drive et les réponses du Sheet ne changent pas.\n\nContinuer ?",
    ui.ButtonSet.YES_NO);
  if (reponse !== ui.Button.YES) return;
  regenArreterSuite_();
  PropertiesService.getScriptProperties().setProperty(cleProp_('regen_etat'), JSON.stringify({ suivant: 0, total: taches.length, ok: 0, ko: 0, echecs: [], fini: false }));
  const r = regenTraiter_();
  if (r.fini) { ui.alert(regenTexte_(r)); return; }
  regenPlanifierSuite_();
  ui.alert('Ça prend un peu de temps : ' + r.suivant + ' documents sur ' + r.total + ' sont faits. La suite continue toute seule, une série par minute. Dans quelques minutes, ouvre « Où en est la régénération des documents ? » dans le menu Portail.');
}
// Lancée toute seule par le déclencheur, jusqu'à ce que tout soit refait
function continuerRegenerationDocuments() {
  EDITION_COURANTE = null; memoVider_(); choisirEdition_(PropertiesService.getScriptProperties().getProperty('continuation_edition') || '');
  regenArreterSuite_();
  const r = regenTraiter_();
  if (r && !r.fini) regenPlanifierSuite_();
}
function afficherAvancementRegeneration() {
  const props = PropertiesService.getScriptProperties();
  let detail = '';
  try {
    const etat = JSON.parse(props.getProperty(cleProp_('regen_etat')) || 'null');
    if (etat && etat.ko) detail = '\n\nÀ vérifier :\n- ' + etat.echecs.join('\n- ');
  } catch (err) { /* pas de détail */ }
  SpreadsheetApp.getUi().alert((props.getProperty(cleProp_('regen_statut')) || "Aucune régénération des documents n'a été lancée.") + detail);
}

// Menu : définit le mot de passe administrateur (jamais écrit dans une cellule : seule une empreinte est gardée)
function definirMotDePasseAdmin() {
  const ui = SpreadsheetApp.getUi();
  const rep = ui.prompt('Mot de passe administrateur',
    "Choisis un mot de passe de 10 caractères au moins. Il ouvre la partie Administration de la page Réglages du Portail (mode TEST/REEL, mot de passe de l'équipe, adresse d'envoi, logo).\n\nIl n'est écrit nulle part : si tu l'oublies, tu en choisis un nouveau ici.",
    ui.ButtonSet.OK_CANCEL);
  if (rep.getSelectedButton() !== ui.Button.OK) return;
  const mdp = String(rep.getResponseText() || '').trim();
  if (mdp.length < 10) { ui.alert('Trop court : 10 caractères au moins. Rien n\'a été changé.'); return; }
  const props = PropertiesService.getScriptProperties();
  const sel = Utilities.getUuid();
  props.setProperty('admin_sel', sel);
  props.setProperty('admin_hash', eqAdminHash_(mdp, sel));
  ui.alert("Le mot de passe administrateur est défini. Les accès administrateur déjà ouverts sont fermés.");
}

// Menu : crée les profils de démonstration (par séries, la suite reprend toute seule si besoin)
// Le cœur, sans fenêtre : utilisé par le menu du Sheet et par l'Administration du Portail.
function demoCreer_() {
  if (!classeur_().getSheetByName(P_TABS.CANDIDATURES)) return { ok: false, error: "L'onglet Candidatures n'existe pas encore : lance d'abord installerPortail." };
  demoArreterSuite_();
  const r = demoTraiter_();
  demoMajStatut_(r);
  if (r.fini) return { ok: true, fini: true, message: demoTexteFinal_(r) };
  demoPlanifierSuite_();
  return { ok: true, fini: false, message: r.faits + ' profils sur ' + r.total + ' sont faits. La suite continue toute seule, une série par minute.' };
}
function demoSupprimer_() {
  demoArreterSuite_();
  const props = PropertiesService.getScriptProperties();
  ['demo_encours', 'demo_resultat', 'demo_statut'].forEach(function (k) { props.deleteProperty(cleProp_(k)); });
  const retires = demoSupprimerLignes_(function (v) { return v.indexOf(DEMO_PREFIXE) === 0; });
  try {
    const it = racineEdition_().getFoldersByName('DEMO');
    while (it.hasNext()) it.next().setTrashed(true);
  } catch (err) { Logger.log('Dossier DEMO non mis à la corbeille : ' + err.message); }
  demoPoserReglage_('demo_statut', 'Aucun profil de démonstration.', 'Avancement des profils de démonstration (lecture seule, écrit par le script).');
  invaliderConfig_();
  return { ok: true, retires: retires, message: retires ? 'Profils de démonstration supprimés (' + retires + ' lignes retirées, dossier DEMO mis à la corbeille de Drive).' : 'Aucun profil de démonstration à supprimer.' };
}
function demoEtat_() { return { ok: true, statut: PropertiesService.getScriptProperties().getProperty(cleProp_('demo_statut')) || 'Aucun profil de démonstration.' }; }
function creerProfilsDemo() {
  const ui = SpreadsheetApp.getUi();
  if (!classeur_().getSheetByName(P_TABS.CANDIDATURES)) { ui.alert("L'onglet Candidatures n'existe pas encore : lance d'abord installerPortail."); return; }
  demoArreterSuite_();
  const r = demoTraiter_();
  demoMajStatut_(r);
  if (r.fini) { ui.alert(demoTexteFinal_(r)); return; }
  demoPlanifierSuite_();
  ui.alert('La création prend un peu de temps : ' + r.faits + ' profils sur ' + r.total + ' sont faits. La suite continue toute seule, une série par minute. Rien à faire : dans quelques minutes, ouvre « Où en sont les profils de démonstration ? » dans le menu Portail.');
}
// Lancée toute seule par le déclencheur, jusqu'à ce que tout soit créé
function continuerProfilsDemo() {
  EDITION_COURANTE = null; memoVider_(); choisirEdition_(PropertiesService.getScriptProperties().getProperty('continuation_edition') || '');
  demoArreterSuite_();
  const r = demoTraiter_();
  demoMajStatut_(r);
  if (!r.fini) demoPlanifierSuite_();
}
function afficherAvancementDemo() {
  const props = PropertiesService.getScriptProperties();
  const statut = props.getProperty(cleProp_('demo_statut')) || 'Aucun profil de démonstration créé.';
  let detail = '';
  try {
    const res = JSON.parse(props.getProperty(cleProp_('demo_resultat')) || 'null');
    if (res && res.problemes && res.problemes.length) detail = '\n\nIl manque :\n- ' + res.problemes.slice(0, 12).join('\n- ');
  } catch (err) { /* pas de détail */ }
  SpreadsheetApp.getUi().alert(statut + detail);
}

// Retire toutes les lignes dont la référence (colonne id) correspond. Retourne le nombre de lignes retirées.
function demoSupprimerLignes_(estCible) {
  const classeur = classeur_();
  let retires = 0;
  const tabs = Object.keys(TABS).map(function (c) { return TABS[c]; }).concat(['Toutes les inscriptions']);
  tabs.forEach(function (tab) {
    const feuille = classeur.getSheetByName(tab);
    if (!feuille || feuille.getLastRow() < 2) return;
    const colonnes = columnsFor_(tab);
    const cle = colonnes.filter(function (c) { return c.key === 'submission_id'; })[0];
    const entetes = feuille.getRange(1, 1, 1, feuille.getLastColumn()).getValues()[0];
    const idx = entetes.indexOf(cle.label);
    if (idx < 0) return;
    const valeurs = feuille.getRange(2, idx + 1, feuille.getLastRow() - 1, 1).getValues();
    for (let i = valeurs.length - 1; i >= 0; i--) if (estCible(String(valeurs[i][0]))) { feuille.deleteRow(i + 2); retires++; }
  });
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
  if (cand && cand.getLastRow() > 1) {
    const valeurs = cand.getRange(2, CANDIDATURES_HEADERS.indexOf('id') + 1, cand.getLastRow() - 1, 1).getValues();
    for (let i = valeurs.length - 1; i >= 0; i--) if (estCible(String(valeurs[i][0]))) { cand.deleteRow(i + 2); retires++; }
  }
  const journal = classeur.getSheetByName(P_TABS.JOURNAL);
  if (journal && journal.getLastRow() > 1) {
    const valeurs = journal.getRange(2, 2, journal.getLastRow() - 1, 1).getValues();
    for (let i = valeurs.length - 1; i >= 0; i--) if (estCible(String(valeurs[i][0]))) journal.deleteRow(i + 2);
    journalInvalider_();
  }
  const suivi = feuilleSuivi_();   // les lignes de Suivi sont vidées, pas supprimées : elles gardent leur mise en forme
  if (suivi.getLastRow() > 1) {
    const valeurs = suivi.getRange(2, 1, suivi.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < valeurs.length; i++) {
      if (estCible(String(valeurs[i][0]))) { suivi.getRange(i + 2, 1, 1, SUIVI_HEADERS.length).clearContent(); retires++; }
    }
  }
  return retires;
}

function supprimerProfilsDemo() {
  const ui = SpreadsheetApp.getUi();
  demoArreterSuite_();
  const props = PropertiesService.getScriptProperties();
  ['demo_encours', 'demo_resultat', 'demo_statut'].forEach(function (k) { props.deleteProperty(cleProp_(k)); });
  const retires = demoSupprimerLignes_(function (v) { return v.indexOf(DEMO_PREFIXE) === 0; });
  try {
    const it = racineEdition_().getFoldersByName('DEMO');
    while (it.hasNext()) it.next().setTrashed(true);
  } catch (err) { Logger.log('Dossier DEMO non mis à la corbeille : ' + err.message); }
  demoPoserReglage_('demo_statut', 'Aucun profil de démonstration.', 'Avancement des profils de démonstration (lecture seule, écrit par le script).');
  invaliderConfig_();
  ui.alert(retires ? 'Profils de démonstration supprimés (' + retires + ' lignes retirées, dossier DEMO mis à la corbeille de Drive).' : 'Aucun profil de démonstration à supprimer.');
}


// Ajoute le contrat signé aux textes « acceptee » et « final_recu » déjà présents dans l'onglet « Textes emails »,
// seulement si les phrases d'origine n'ont pas été modifiées par l'équipe (sinon on ne touche à rien).
// Le bloc « documents à préparer + contrat joint » de l'email d'acceptation (remplace le lien de téléchargement du contrat).
const OLD_ACCEPTEE_BLOC = "Complète les informations définitives.\n§facultatif Contrat à signer, à télécharger : {lien_contrat}\nDépose ton contrat signé.\n§payant Dépose ta preuve de paiement.";
const NEW_ACCEPTEE_BLOC = "Complète les informations définitives.\n\n**Prépare ces documents et ces informations :**\n{a_preparer}\n\n§contrat Ton contrat personnel est joint à cet email : lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n§contrat §autres Dépose-le ensuite signé dans le formulaire du dossier final.\n§contrat §artiste Renvoie-le signé par email à {contact_referent}, ou dépose-le dans le formulaire du dossier final.";
// Version 3.39 : l'email d'acceptation devient court (À PRÉPARER d'abord, plus de conditions collées dedans). L'ancien texte commun est gardé dans l'onglet « Anciens textes d'emails » : rien n'est perdu.
function migrerAccepteeCourte_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const valeurs = feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues();
  const neuf = TEXTES_DEFAUT.filter(function (l) { return l[0] === 'acceptee'; })[0];
  for (let i = 0; i < valeurs.length; i++) {
    if (String(valeurs[i][0]).trim() !== 'acceptee') continue;
    const corps = String(valeurs[i][2] || '');
    if (corps.indexOf('En 3 étapes') >= 0 || !/ÉTAPE 1 : RÈGLE TA PARTICIPATION|ÉTAPE UNIQUE : COMPLÈTE TON INSCRIPTION/.test(corps)) return 0;
    const archive = creerOnglet_(classeur_(), "Anciens textes d'emails", ['Date', 'Clé', 'Objet', 'Corps'], []);
    archive.getRange(archive.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([[Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), 'acceptee', String(valeurs[i][1]), corps]]);
    feuille.getRange(i + 2, 3).setValue(neuf[2]);
    return 1;
  }
  return 0;
}
function ajouterContratAuxTextes_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const remplacements = [
    ['§payant [Payer mon forfait]({lien_hello_asso})\n', '§payant §lienpaiement [Payer mon forfait]({lien_hello_asso})\n§payant §virement Par virement bancaire : {infos_virement}\n'],   // m2.10
    ["Télécharge ta confirmation de paiement : elle te sera demandée à l'étape 2.", "Garde ta confirmation de paiement (capture d'écran ou PDF) : elle te sera demandée à l'étape 2."],
    ["Complète les informations définitives.\n§payant Dépose ta confirmation de paiement.", "Complète les informations définitives.\n§facultatif Contrat à signer, à télécharger : {lien_contrat}\nDépose ton contrat signé.\n§payant Dépose ta preuve de paiement."],
    ["§payant Ta participation sera confirmée après vérification et validation de ton dossier et de ton paiement.\n§gratuit Ta participation sera confirmée après vérification et validation de ton dossier.", "§payant Ta participation sera confirmée après vérification de ton dossier, de ton contrat signé et de ton paiement.\n§gratuit Ta participation sera confirmée après vérification de ton dossier et de ton contrat signé."],
    ["§payant L'équipe va vérifier ton dossier et ton paiement.\n§gratuit L'équipe va vérifier ton dossier.", "§payant L'équipe va vérifier ton dossier, ton contrat signé et ton paiement.\n§gratuit L'équipe va vérifier ton dossier et ton contrat signé."],
    [OLD_ACCEPTEE_BLOC, NEW_ACCEPTEE_BLOC],
    ["validation définitive de ta participation.\n\nÀ bientôt", "validation définitive de ta participation.\n\n§facultatif ✏️ Ton invité : tu peux l'ajouter ou le changer avec ce même lien personnel : [Ajouter ou modifier mon invité]({lien_modif_invite})\n§facultatif Dernier jour pour le faire : {limite_invite}.\n\nÀ bientôt"],
    ["§facultatif ✏️ Un changement pour ton invité ? Tu peux modifier ses informations avec ton lien personnel : [Modifier mon invité]({lien_modif_invite})", "§facultatif ✏️ Ton invité : tu peux l'ajouter ou le changer avec ce même lien personnel : [Ajouter ou modifier mon invité]({lien_modif_invite})\n§facultatif Dernier jour pour le faire : {limite_invite}."],   // m2.6 : invité ajouté ou changé jusqu'à la date du pôle
    ["§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n\n**En 3 étapes :**", "§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n§facultatif **Intervention(s) retenue(s) :** {interventions_retenues}\n\n**En 3 étapes :**"],
    ["Tu recevras bientôt les informations pratiques pour ton arrivée et ton pôle.\nMerci pour ton énergie", "Tu recevras bientôt les informations pratiques pour ton arrivée et ton pôle.\n§facultatif Groupe WhatsApp des bénévoles : [Rejoindre le groupe]({lien_whatsapp})\nMerci pour ton énergie"],
    ["({lien_whatsapp})\nMerci pour ton énergie", "({lien_whatsapp})\n§facultatif ✍️ Quand tu as signé ton contrat de bénévolat, envoie-le ici : [Envoyer mon contrat signé]({lien_contrat_benevole})\nMerci pour ton énergie"],
    ["lis-le et signe-le.", "lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé »."],
    ["⏰ Merci de terminer avant le **{date_limite}**.", "⏰ Date limite de réception de ton dossier complet : **{date_limite}**."],
    ["Remplis le formulaire : {lien_final}\nCode d'accès : **{code_acces}**", "Ton lien personnel pour remplir le formulaire : [Ouvrir mon dossier]({lien_final})\n§facultatif Code d'accès : **{code_acces}**"],
    ["\nTon contrat personnel est joint à cet email :", "\n§contrat Ton contrat personnel est joint à cet email :"],
    ["\n§autres Dépose-le ensuite", "\n§contrat §autres Dépose-le ensuite"],
    ["\n§artiste Renvoie-le signé par email", "\n§contrat §artiste Renvoie-le signé par email"],
    ["Conditions et réponses aux questions fréquentes : {lien_faq}", "Conditions et réponses aux questions fréquentes : [Ouvrir la FAQ]({lien_faq})"],
    ["sur HelloAsso : {lien_hello_asso}", "sur HelloAsso : [Payer mon forfait]({lien_hello_asso})"],
    ["Ton lien personnel pour remplir le formulaire : {lien_final}", "Ton lien personnel pour remplir le formulaire : [Ouvrir mon dossier]({lien_final})"],
    ["\n{lien_infos_pratiques}", "\n[Voir les infos pratiques]({lien_infos_pratiques})"],
    ["Groupe WhatsApp (facultatif) : {lien_whatsapp}", "Groupe WhatsApp (facultatif) : [Rejoindre le groupe]({lien_whatsapp})"],
    ["[Ajouter ou modifier mon invité]({lien_modif_invite})", "[Modifier mon arrivée ou mon invité]({lien_modif_invite})"],   // m2.15 (v3.88) : le lien change aussi l'arrivée
    ["\n**Ta candidature est retenue !** 🎉\nNous sommes heureux d'accepter ta proposition « {projet} » dans le pôle {pole}.", "\n§candidate **Ta candidature est retenue !** 🎉\n§candidate Nous sommes heureux d'accepter ta proposition « {projet} » dans le pôle {pole}.\n§invitee **Ta place est confirmée !** 🎉\n§invitee Nous sommes heureux de t'accueillir au festival, dans le pôle {pole}."]
  ];
  let modifies = 0;
  feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues().forEach(function (l, i) {
    let corps = String(l[2] || '');
    const avant = corps;
    remplacements.forEach(function (r) { if (corps.indexOf(r[0]) >= 0) corps = corps.replace(r[0], r[1]); });
    if (corps !== avant) { feuille.getRange(i + 2, 3).setValue(corps); modifies++; }
  });
  return modifies;
}

// =====================================================================
// 21. ENVOIS TEMPORAIRES DU DOSSIER FINAL (v3.67)
// Chaque photo ou document est envoyé au moment où la personne le valide, sans attendre la fin du dossier.
// Rangés dans « Envois en cours » (Drive) et indexés dans l'onglet « Envois temporaires » ; l'envoi final les reprend, puis les supprime.
// Un téléphone qui recharge la page ne fait donc plus perdre les photos.
// =====================================================================
const ONGLET_ENVOIS = 'Envois temporaires';
const ENVOIS_ENTETES = ['Id dossier', 'Emplacement', 'Fichier Drive', 'Nom', 'Type', 'Mis à jour', 'Aperçu'];
const ENVOIS_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const ENVOIS_MAX_OCTETS = 12 * 1024 * 1024;

function envoisFeuille_(creer) {
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_ENVOIS);
  if (!f && creer) { f = classeur.insertSheet(ONGLET_ENVOIS); f.appendRow(ENVOIS_ENTETES); }
  return f;
}
function envoisDossierDrive_() {
  const racine = racineEdition_();
  const trouve = racine.getFoldersByName('Envois en cours');
  return trouve.hasNext() ? trouve.next() : racine.createFolder('Envois en cours');
}
function envoisLignes_(id) {
  const f = envoisFeuille_(false);
  if (!f || f.getLastRow() < 2) return [];
  const l = f.getRange(2, 1, f.getLastRow() - 1, 7).getValues(), sortie = [];
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id)) sortie.push({ rang: i + 2, slot: String(l[i][1]), fichier: String(l[i][2]), nom: String(l[i][3]), type: String(l[i][4]), date: String(l[i][5]), apercu: String(l[i][6] || '') });
  return sortie;
}
function envoiSlotValide_(slot) { return /^[a-z][a-z_]{1,24}(-[a-z0-9]{1,16})?$/.test(String(slot || '')); }

// Reçoit un fichier (données de type data:...;base64,...) et le garde sous le lien personnel. Un nouvel envoi du même emplacement remplace l'ancien.
function envoiTemporaireEcrire_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const slot = String(data.slot || '');
  if (!envoiSlotValide_(slot)) throw new Error('Emplacement de fichier inconnu.');
  const texte = String(data.data || '');
  const m = /^data:([a-z0-9\/+.-]+);base64,/i.exec(texte);
  if (!m || !ENVOIS_TYPES[m[1].toLowerCase()]) throw new Error('Ce fichier doit être un PDF ou une image (JPG, PNG, WebP).');
  const mime = m[1].toLowerCase();
  const octets = Utilities.base64Decode(texte.substring(m[0].length));
  if (octets.length > ENVOIS_MAX_OCTETS) throw new Error('Ce fichier est trop lourd (12 Mo maximum).');
  const nom = String(data.nom || slot).replace(/[\\/:*?"<>|]/g, '-').substring(0, 80);
  // m2.2 : un verrou, car deux envois simultanés (une photo et son original) créaient chacun l'onglet ou le dossier « Envois en cours » et le 2e échouait
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(25000)) throw new Error('Le serveur est occupé. Réessaie dans un instant.');
  try { return envoiTemporaireEcrireVerrouille_(d, slot, mime, octets, data, nom); } finally { verrou.releaseLock(); }
}
function envoiTemporaireEcrireVerrouille_(d, slot, mime, octets, data, nom) {
  const fichier = envoisDossierDrive_().createFile(Utilities.newBlob(octets, mime, d.id + '__' + slot + '.' + ENVOIS_TYPES[mime]));
  const f = envoisFeuille_(true);
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const apercu = /^data:image\/(jpeg|png);base64,/.test(String(data.apercu || '')) && String(data.apercu).length <= 30000 ? String(data.apercu) : '';   // m2.46 : png aussi (vignettes de la passerelle)
  const ancien = envoisLignes_(d.id).filter(function (x) { return x.slot === slot; })[0];
  if (ancien) {
    try { DriveApp.getFileById(ancien.fichier).setTrashed(true); } catch (err) { Logger.log('Envoi temporaire : ancien fichier : ' + err.message); }
    f.getRange(ancien.rang, 1, 1, 7).setValues([[String(d.id), slot, fichier.getId(), nom, mime, quand, apercu]]);
  } else f.appendRow([String(d.id), slot, fichier.getId(), nom, mime, quand, apercu]);
  return { ok: true, slot: slot, nom: nom };
}
function envoiTemporaireRetirer_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const slot = String(data.slot || '');
  const verrou = LockService.getScriptLock();   // m2.2 : même verrou que l'écriture (les numéros de ligne ne bougent pas pendant la suppression)
  if (!verrou.tryLock(25000)) throw new Error('Le serveur est occupé. Réessaie dans un instant.');
  try {
    const x = envoisLignes_(d.id).filter(function (l) { return l.slot === slot; })[0];
    if (x) { try { DriveApp.getFileById(x.fichier).setTrashed(true); } catch (err) { /* déjà supprimé */ } envoisFeuille_(false).deleteRow(x.rang); }
  } finally { verrou.releaseLock(); }
  return { ok: true };
}
// Liste pour la réouverture du lien : emplacement, nom, type, petit aperçu (pas le fichier lui-même).
function envoisListe_(id) {
  return envoisLignes_(id).map(function (l) { return { slot: l.slot, nom: l.nom, type: l.type, apercu: l.apercu, date: l.date }; });
}
// Avant l'envoi final : chaque valeur « staged:emplacement » est remplacée par le fichier réel (data:...;base64,...).
function resoudreEnvois_(valeur, lignes) {
  if (typeof valeur === 'string') {
    if (valeur.indexOf('staged:') !== 0) return valeur;
    const slot = valeur.substring(7);
    const l = lignes.filter(function (x) { return x.slot === slot; })[0];
    if (!l) throw new Error("Un fichier envoyé plus tôt est introuvable (" + slot + "). Ajoute-le de nouveau, puis renvoie ton dossier.");
    const blob = DriveApp.getFileById(l.fichier).getBlob();
    return 'data:' + (blob.getContentType() || l.type) + ';base64,' + Utilities.base64Encode(blob.getBytes());
  }
  if (Array.isArray(valeur)) return valeur.map(function (x) { return resoudreEnvois_(x, lignes); });
  if (valeur && typeof valeur === 'object') { const o = {}; Object.keys(valeur).forEach(function (k) { o[k] = resoudreEnvois_(valeur[k], lignes); }); return o; }
  return valeur;
}
function resoudreEnvoisDonnees_(data, id) {
  const texte = JSON.stringify(data);
  if (texte.indexOf('"staged:') < 0) return data;   // rien à reprendre : le cas habituel
  const lignes = envoisLignes_(id);
  Object.keys(data).forEach(function (k) { data[k] = resoudreEnvois_(data[k], lignes); });
  return data;
}
// Après un envoi réussi : les copies temporaires ne servent plus.
function envoisSupprimer_(id) {
  const f = envoisFeuille_(false);
  envoisLignes_(id).sort(function (a, b) { return b.rang - a.rang; }).forEach(function (l) {
    try { DriveApp.getFileById(l.fichier).setTrashed(true); } catch (err) { /* déjà supprimé */ }
    if (f) f.deleteRow(l.rang);
  });
}
// À lancer à la main dans l'éditeur Apps Script (ou depuis un déclencheur) : supprime les envois temporaires abandonnés depuis plus de 60 jours.
function viderEnvoisAbandonnes() {
  const f = envoisFeuille_(false);
  if (!f || f.getLastRow() < 2) return 0;
  const limite = Date.now() - 60 * 24 * 3600 * 1000;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 7).getValues();
  let n = 0;
  for (let i = l.length - 1; i >= 0; i--) {
    const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)$/.exec(String(l[i][5]));
    const t = m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : 0;
    if (t && t < limite) { try { DriveApp.getFileById(String(l[i][2])).setTrashed(true); } catch (err) { /* déjà supprimé */ } f.deleteRow(i + 2); n++; }
  }
  return n;
}

// =====================================================================
// 22. DOSSIER REÇU : résumé sous le lien personnel + modification de l'accueil et de l'invité (v3.70)
// Une fois le dossier final reçu, le lien personnel montre ce qui a été envoyé (au lieu d'un formulaire vide) et laisse modifier
// l'accueil et l'invité jusqu'à une date limite (m2.5 : premier jour du festival moins le nombre de jours du pôle, ou du réglage « invite_jours_avant »).
// Chaque modification est gardée dans l'onglet « Modifications dossier » et la référente du pôle reçoit un email.
// =====================================================================
const ONGLET_MODIFS = 'Modifications dossier';
const RECU_CLES = ['post_title', 'artist_type', 'title_pro', 'subtitle', 'post_content', 'bio', 'member_1_name', 'member_1_bio', 'member_2_name', 'member_2_bio', 'member_3_name', 'member_3_bio', 'member_4_name', 'member_4_bio', 'member_5_name', 'member_5_bio', 'member_6_name', 'member_6_bio', 'member_7_name', 'member_7_bio', 'member_8_name', 'member_8_bio', 'instagram', 'facebook', 'website', 'other_link', 'video_url', 'photo_credit', 'duration', 'people_on_stage', 'sound_connections', 'musiciens_volants', 'hebergement_artiste', 'workshop_duration', 'workshop_capacity', 'workshop_audio', 'workshop_electricity', 'workshop_kw', 'stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw', 'other_needs', 'insurance_note', 'hygiene_note'];
const RECU_FICHIERS = [['contract_file', 'Contrat signé'], ['payment_proof', 'Preuve de paiement'], ['insurance_file', 'Attestation d’assurance'], ['hygiene_file', 'Justificatif d’hygiène']];

// m2.5 : INVITÉS, réglés par pôle et par festival.
//   « Invité » (pôle) : OUI / NON ; vide = le modèle (artistes et ateliers oui, les autres non).
//   « Jours pour changer l'invité » (pôle) ; vide = le réglage général « invite_jours_avant » (10 par défaut).
// La date limite = premier jour du festival moins ce nombre de jours. Avant : ajout ou changement de l'invité avec le lien personnel ; après : fermé.
// Le dossier final peut toujours partir SANS invité (« Oui, plus tard » ou « Non »).
const INVITE_POLES_DEFAUT = ['Artiste', 'Atelier'];
const INVITE_JOURS_DEFAUT = 10;
function inviteRegles_(pole) {
  let p = {};
  try { p = lirePolesTous_()[normaliserNom_(pole)] || {}; } catch (err) { p = {}; }
  const v = String(p.invite || '').trim().toUpperCase();
  const possible = !optionActive_('invites') ? false : (v === 'OUI' ? true : (v === 'NON' ? false : INVITE_POLES_DEFAUT.indexOf(pole) >= 0));   // m2.6 : module Invités coupé = personne n'a d'invité
  const jp = String(p.invite_jours == null ? '' : p.invite_jours).trim();
  let jg = ''; try { jg = String(lireReglages_().invite_jours_avant == null ? '' : lireReglages_().invite_jours_avant).trim(); } catch (err) { jg = ''; }
  const jours = /^\d{1,3}$/.test(jp) ? +jp : (/^\d{1,3}$/.test(jg) ? +jg : INVITE_JOURS_DEFAUT);
  let debut = ''; try { debut = lireReglages_().premier_jour || ''; } catch (err) { debut = ''; }
  if (debut instanceof Date) debut = Utilities.formatDate(debut, 'Europe/Paris', 'yyyy-MM-dd');
  debut = String(debut).trim();   // festivalDebut_ donne « aujourd'hui » sans date : ici, sans date de festival, pas de limite
  if (!/^\d{4}-\d{2}-\d{2}$/.test(debut)) return { possible: possible, jours: jours, passee: false, texte: '', iso: '' };   // sans date de festival : pas de limite
  const d = new Date(Date.UTC(+debut.slice(0, 4), +debut.slice(5, 7) - 1, +debut.slice(8, 10)));
  d.setUTCDate(d.getUTCDate() - jours);
  const iso = d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  const aujourdhui = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  return { possible: possible, jours: jours, passee: aujourdhui > iso, iso: iso, texte: iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) };
}
// Un pôle a-t-il une partie « accueil » dans le dossier final ? Artistes et ateliers (arrivée, départ...), et tout pôle qui accepte un invité.
function poleAccueil_(pole) { return INVITE_POLES_DEFAUT.indexOf(pole) >= 0 || inviteRegles_(pole).possible; }
// Compatibilité : l'ancien nom.
function limiteModifAccueil_(pole) { const r = inviteRegles_(pole); return { passee: r.passee, texte: r.texte }; }
function accueilDonneesPropres_(a) {
  const o = {};
  if (a && typeof a === 'object' && !Array.isArray(a)) Object.keys(a).forEach(function (k) { if (/^[a-z_]{1,40}$/.test(k)) o[k] = clean_(a[k]).slice(0, 600); });
  return o;
}
// Ce que la personne a envoyé, en lecture seule, plus les données de l'accueil pour pré-remplir la modification. null si le dossier n'est pas encore reçu.
function dossierRecuResume_(d) {
  const tab = TABS[d.pole];
  if (!tab) return null;
  const ligne = existingRow_(classeur_(), tab, d.id);
  if (!ligne) return null;
  const colonnes = columnsFor_(tab), items = [];
  RECU_CLES.forEach(function (k) {
    const v = String(ligne[k] || '').trim();
    if (!v) return;
    const c = colonnes.filter(function (x) { return x.key === k; })[0];
    items.push({ key: k, label: c ? c.label : k, valeur: v.slice(0, 700) });
  });
  RECU_FICHIERS.forEach(function (f) { if (String(ligne[f[0]] || '').trim()) items.push({ key: f[0], label: f[1], valeur: 'reçu' }); });
  let donnees = {};
  try { donnees = JSON.parse(String(ligne.accueil_data || '{}')) || {}; } catch (err) { donnees = {}; }
  // v3.81 : les photos envoyées (déjà partageables par lien, comme dans la fiche) reviennent à la personne
  let photos = { principale: '', galerie: [], portraits: [] };
  try {
    if (ligne.drive_folder) { const ph = findPhotos_(folderFromUrl_(ligne.drive_folder)); photos = { principale: ph.featured || '', galerie: ph.gallery || [], portraits: ph.portraits || [] }; }
  } catch (errPh) { Logger.log('Résumé reçu : photos : ' + errPh.message); }
  const lim = limiteModifAccueil_(d.pole);
  return { date: String(ligne.timestamp || ''), photos: photos, items: items, accueil: String(ligne.accueil || ''), accueil_data: donnees, modifiable: poleAccueil_(d.pole) && !lim.passee, limite: lim.texte, pole_accueil: poleAccueil_(d.pole), invite_possible: inviteRegles_(d.pole).possible,
    contenu: contenuModifiable_(d.pole, tab, ligne), contenu_modifiable: !lim.passee, galerie_max: CONTENU_GALERIE_MAX,   // m2.34 : textes et photos modifiables jusqu'à la même date
    membres: [1, 2, 3, 4, 5, 6, 7, 8].map(function (i) { return String(ligne['member_' + i + '_name'] || '').trim(); }).filter(Boolean),
    groupe: contenuGroupe_(tab, ligne), membres_max: CONTENU_MEMBRES_MAX };   // m2.44 : les personnes du groupe (nom, bio, portrait), modifiables
}
// m2.44 : les personnes du groupe d'un dossier reçu, avec leur place (1 à 8) et leur portrait (fichier « -portrait-<place>.jpg »). null si le pôle n'a pas de groupe.
function contenuGroupe_(tab, ligne) {
  if (!columnsFor_(tab).some(function (x) { return x.key === 'member_1_name'; })) return null;
  let parPlace = {};
  try { if (ligne.drive_folder) parPlace = portraitsParPlace_(folderFromUrl_(ligne.drive_folder)); } catch (e) { Logger.log('Résumé reçu : portraits : ' + e.message); }
  const liste = [];
  for (let n = 1; n <= CONTENU_MEMBRES_MAX; n++) {
    const nom = String(ligne['member_' + n + '_name'] || '').trim();
    if (nom) liste.push({ n: n, nom: nom, bio: String(ligne['member_' + n + '_bio'] || ''), portrait: parPlace[n] ? parPlace[n].getId() : '' });
  }
  return liste;
}
// Fichiers de « Photos/Portraits » rangés par place : { 1: fichier, 2: fichier… }
function portraitsParPlace_(dossier) {
  const it = dossierMediasDe_(dossier).getFoldersByName('Photos');
  if (!it.hasNext()) return {};
  const o = {};
  filesIn_(it.next(), 'Portraits').forEach(function (f) { const m = String(f.getName()).match(/-portrait-(\d+)\.jpe?g$/i); if (m && !o[+m[1]]) o[+m[1]] = f; });
  return o;
}
function modifierAccueilDossier_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (!poleAccueil_(d.pole)) throw new Error("Cette modification n'est pas prévue pour ton pôle. Écris à ta référente.");
  const tab = TABS[d.pole];
  if (!existingRow_(classeur_(), tab, d.id)) throw new Error("Ton dossier final n'est pas encore reçu : remplis-le d'abord.");
  const lim = limiteModifAccueil_(d.pole);
  if (lim.passee) throw new Error('Les modifications sont closes depuis le ' + lim.texte + '. Écris à ta référente.');
  const r = accueilEcrire_(d.id, d.pole, tab, String(d.projet || ''), data.accueil, 'Participant');
  try { prevenirReferenteModif_(d, r.avant, r.accueil); } catch (err) { Logger.log('Modification accueil : email référente : ' + err.message); }
  return { ok: true, accueil: r.accueil, accueil_data: r.accueil_data, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') };
}
// Écrit l'accueil et l'invité d'un dossier reçu (texte lisible + données du formulaire) et garde l'avant / après dans « Modifications dossier ».
function accueilEcrire_(id, pole, tab, projet, accueil, qui) {
  const classeur = classeur_();
  const ligne = existingRow_(classeur, tab, id);
  if (!ligne) throw new Error("Le dossier final n'est pas encore reçu.");
  const verif = verifierAccueil_(pole, accueil);
  if (verif.erreur) throw new Error(verif.erreur);
  const avant = String(ligne.accueil || ''), propre = accueilDonneesPropres_(accueil);
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    updateExisting_(classeur, tab, { submission_id: id, accueil: verif.texte, accueil_data: JSON.stringify(propre) });
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), String(id), String(pole), String(projet || ''), 'Accueil et invité', avant, verif.texte, qui === 'Équipe' && typeof EQ_AUTEUR !== 'undefined' && EQ_AUTEUR ? EQ_AUTEUR : qui]);
  } finally { verrou.releaseLock(); }
  return { avant: avant, accueil: verif.texte, accueil_data: propre };
}
// =====================================================================
// m2.34 (Holly, 10 déc) : après l'envoi du dossier final, la personne peut changer ses TEXTES et ses PHOTOS avec son lien personnel,
// jusqu'à la même date que l'invité (premier jour du festival moins « Jours pour changer l'invité » du pôle, ou « invite_jours_avant », 10 par défaut).
// Pas le contrat ni les autres documents (la personne écrit à sa référente). Rien n'est supprimé : les anciennes photos vont dans « Photos/Anciennes photos ».
// Chaque changement est gardé dans « Modifications dossier » et la référente du pôle reçoit un email avec la liste.
// =====================================================================
const CONTENU_GALERIE_MAX = 6;
const CONTENU_MEMBRES_MAX = 8;
// m2.45 (Holly, 14 déc) : besoins techniques modifiables jusqu'à la même date ; la référente reçoit l'avant / après par email. [clé, longueur max, libellé, choix]
const CONTENU_TECH = [['duration', 100, 'Durée de la prestation'], ['people_on_stage', 50, 'Nombre de personnes sur scène'], ['sound_connections', 1500, 'Instruments, micros ou appareils à brancher au son'],
  ['workshop_duration', 100, 'Durée de l’atelier'], ['workshop_capacity', 50, 'Nombre maximum de participant·es'], ['workshop_audio', 50, 'As-tu besoin d’un micro ?', ['Non', 'Oui, un micro']],
  ['workshop_electricity', 600, 'Électricité : quels appareils ?'], ['workshop_kw', 30, 'Électricité : puissance totale (kW)'],
  ['stand_width_m', 30, 'Largeur du stand, tente comprise (m)'], ['stand_depth_m', 30, 'Profondeur du stand, tente comprise (m)'], ['stand_electricity', 600, 'Électricité : appareils du stand'], ['stand_kw', 30, 'Électricité du stand : puissance totale (kW)'],
  ['other_needs', 1500, 'Autres besoins ou contraintes']];
const CONTENU_TECH_POLE = { 'Artistes': ['duration', 'people_on_stage', 'sound_connections'], 'Ateliers': ['workshop_duration', 'workshop_capacity', 'workshop_audio', 'workshop_electricity', 'workshop_kw'],
  'Bien-être': ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'], 'Artisanat': ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'], 'Services': ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'],
  'Restauration': ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'], 'Autres': ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'] };   // m2.44 : le groupe compte au plus 8 personnes (colonnes member_1 à member_8)
const CONTENU_CLES = [['title_pro', 300], ['subtitle', 300], ['post_excerpt', 400], ['post_content', 6000], ['bio', 3000], ['instagram', 300], ['facebook', 300], ['website', 300], ['other_link', 300], ['video_url', 300], ['photo_credit', 150]];   // m2.44 : la phrase courte (Google) aussi
function contenuClesPour_(pole, ligne) {
  // m2.44 : le nom présenté au public (nom de l'artiste ou du groupe) devient modifiable ; les bios des personnes passent par la partie « groupe »
  const cles = [{ key: 'name', max: 120, label: pole === 'Artiste' ? 'Nom de l’artiste ou du groupe' : 'Nom présenté au public' }];
  // m2.45 : le téléphone et les besoins techniques aussi (les réponses du pôle, plus celles déjà remplies)
  const tech = (CONTENU_TECH_POLE[TABS[pole]] || []).concat(['other_needs']);
  const fin = [{ key: 'phone', max: 30, label: 'Téléphone (jamais publié)', section: 'Contact' }].concat(CONTENU_TECH.filter(function (c) {
    return tech.indexOf(c[0]) >= 0 || String((ligne || {})[c[0]] || '').trim();
  }).map(function (c) { return { key: c[0], max: c[1], label: c[2] || '', choix: c[3] || null, section: 'Besoins techniques' }; }));
  // m2.54 (comme MJ v3.118) : les musiciens volants (cases, « Aucun ») et l'hébergement des artistes aussi
  const listes = (function () { try { return listesFormulaire_(); } catch (e) { return {}; } })();
  const extra = [];
  if (pole === 'Artiste') {
    const vol = Array.isArray(listes.musiciens_volants) ? listes.musiciens_volants : [];
    if (vol.length && String((ligne || {}).artist_type || '') !== 'Musicien volant') extra.push({ key: 'musiciens_volants', max: 1500, label: 'Musiciens volants qui t’accompagnent', multi: vol.concat(['Aucun']), section: 'Besoins techniques', note: 'Cocher un musicien volant n’est pas une confirmation : chacun·e choisira ensuite d’accepter ou non de t’accompagner.' });
    const heb = Array.isArray(listes.hebergement_artistes) ? listes.hebergement_artistes : [];
    if (heb.length || String((ligne || {}).hebergement_artiste || '').trim()) extra.push({ key: 'hebergement_artiste', max: 300, label: 'Hébergement', choix: heb, section: 'Hébergement', facultatif: true });
  }
  return cles.concat(CONTENU_CLES.filter(function (c) { return !(c[0] === 'title_pro' && pole === 'Artiste'); }).map(function (c) { return { key: c[0], max: c[1], label: c[0] === 'post_excerpt' ? 'Phrase courte (sous ta page dans Google)' : '' }; }), extra.filter(function (x) { return x.section === 'Hébergement'; }), fin, extra.filter(function (x) { return x.section !== 'Hébergement'; }));
}
// m2.54 : valeur des cases (musiciens volants) : « a, b » dans la ligne ; « Aucun » seul.
function contenuMultiNettoyer_(c, v) {
  const choisis = String(v || '').split(/\s*(?:\||,)\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
  const connus = choisis.filter(function (x) { return c.multi.indexOf(x) >= 0; });
  if (connus.length !== choisis.length) throw new Error('Réponse inconnue pour « ' + c.label + ' ».');
  if (connus.indexOf('Aucun') >= 0 && connus.length > 1) throw new Error('« Aucun » ne se coche pas avec un musicien.');
  if (!connus.length) throw new Error('Coche au moins un musicien, ou « Aucun ».');
  return connus.join(', ');
}
function contenuModifiable_(pole, tab, ligne) {
  const colonnes = columnsFor_(tab);
  return contenuClesPour_(pole, ligne).filter(function (c) { return colonnes.some(function (x) { return x.key === c.key; }); }).map(function (c) {
    const col = colonnes.filter(function (x) { return x.key === c.key; })[0];
    const o = { key: c.key, label: c.label || (col ? col.label : c.key), valeur: String(ligne[c.key] || ''), max: c.max, long: c.max > 300 && !c.multi };
    if (c.section) o.section = c.section;
    if (c.multi) o.multi = c.multi;
    if (c.note) o.note = c.note;
    if (c.facultatif) o.facultatif = true;
    if (c.choix) o.choix = c.choix.indexOf(o.valeur) >= 0 || !o.valeur ? c.choix : c.choix.concat([o.valeur]);
    return o;
  });
}
function contenuImage_(v) { return typeof v === 'string' && /^data:image\/jpeg;base64,/.test(v) && v.length < 1500000; }
// m2.54 : equipe = { d, qui } quand une référente modifie depuis le Portail (sans date limite, noté avec son nom, pas d'email à la référente)
function modifierContenuDossier_(data, equipe) {
  const d = equipe ? equipe.d : dossierPourJeton_(clean_(data.token));
  const PAR = equipe ? String(equipe.qui || 'Équipe') : 'Participant';
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const tab = TABS[d.pole], classeur = classeur_();
  if (!tab) throw new Error('Pôle inconnu.');
  const ligne = existingRow_(classeur, tab, d.id);
  if (!ligne) throw new Error(equipe ? "Le dossier final n'est pas encore reçu." : "Ton dossier final n'est pas encore reçu : remplis-le d'abord.");
  const lim = limiteModifAccueil_(d.pole);
  if (lim.passee && !equipe) throw new Error('Les modifications sont closes depuis le ' + lim.texte + '. Écris à ta référente.');
  const valeurs = (data.valeurs && typeof data.valeurs === 'object') ? data.valeurs : {};
  const changes = [], maj = { submission_id: d.id };
  contenuModifiable_(d.pole, tab, ligne).forEach(function (c) {
    if (!Object.prototype.hasOwnProperty.call(valeurs, c.key)) return;
    let neuf = clean_(valeurs[c.key]).slice(0, c.max);
    const avant = String(ligne[c.key] || '');
    if (c.multi) { if (neuf.trim() === avant.trim()) return; neuf = contenuMultiNettoyer_(c, neuf); }
    if (neuf === avant.trim()) return;
    if (c.choix && neuf && c.choix.indexOf(neuf) < 0) throw new Error('Réponse inconnue pour « ' + c.label + ' ».');
    if (c.key === 'phone' && !neuf) throw new Error('Le téléphone ne peut pas être vide.');
    maj[c.key] = neuf; changes.push([c.label, avant, neuf]);
  });
  const minPres = PRESENTATION_MIN[d.pole] || 0;
  if (maj.post_content !== undefined && minPres && maj.post_content.length < minPres) throw new Error('La présentation doit faire au moins ' + minPres + ' caractères (elle en fait ' + maj.post_content.length + ').');
  if (maj.name !== undefined && !maj.name) throw new Error('Le nom ne peut pas être vide.');
  if (maj.name !== undefined || maj.title_pro !== undefined) {   // m2.44 : le titre de la page, le titre SEO et les textes alternatifs suivent le nom (le lien de la page, « slug », ne change pas)
    const nomF = maj.name !== undefined ? maj.name : String(ligne.name || ''), tp = maj.title_pro !== undefined ? maj.title_pro : String(ligne.title_pro || ''), at = String(ligne.artist_type || '');
    const role = at || tp || roleByCategory_(d.pole);
    maj.post_title = d.pole === 'Artiste' ? nomF : (tp || nomF);
    maj.seo_title = d.pole === 'Artiste' ? nomF + (at ? ' - ' + at : '') : (tp ? tp + ' - ' : '') + nomF;
    maj.alt_text = nomF + ', ' + role + ' au ' + FESTIVAL;
    const nbG = String(ligne.gallery_formats || '').split(' | ').filter(Boolean).length;
    if (nbG) maj.alt_gallery = Array.from({ length: nbG }, function (x, i) { return nomF + ', ' + role + ' au ' + FESTIVAL + ' - photo ' + (i + 2); }).join(' | ');
  }
  // m2.44 : les personnes du groupe. Changer un nom ou une bio, ajouter une personne (nom et bio obligatoires, portrait possible), en retirer une.
  // Quand quelqu'un est retiré, les places se resserrent (1, 2, 3…) et les portraits sont renumérotés ; l'ancien portrait va dans « Anciennes photos ».
  const G = (data.groupe && typeof data.groupe === 'object') ? data.groupe : {};
  const groupeOk = columnsFor_(tab).some(function (x) { return x.key === 'member_1_name'; });
  const nomDe = function (n) { return String(ligne['member_' + n + '_name'] || '').trim(); };
  let dernier = 0;
  for (let n = 1; n <= CONTENU_MEMBRES_MAX; n++) if (nomDe(n)) dernier = n;
  const membreValide = function (x) { const n = parseInt(x, 10); return n >= 1 && n <= CONTENU_MEMBRES_MAX && nomDe(n) ? n : 0; };
  const retirer = (Array.isArray(G.retirer) ? G.retirer : []).map(membreValide).filter(function (n, i, t) { return n && t.indexOf(n) === i; });
  const garde = [];
  for (let n = 1; n <= dernier; n++) if (nomDe(n) && retirer.indexOf(n) < 0) garde.push(n);
  const place = {};
  garde.forEach(function (n, i) { place[n] = retirer.length ? i + 1 : n; });
  const nouveaux = (Array.isArray(G.nouveaux) ? G.nouveaux : []).map(function (x) {
    const nom = clean_(x && x.nom).slice(0, 120), bio = clean_(x && x.bio).slice(0, 3000);
    if (!nom) throw new Error('Écris le nom de la nouvelle personne.');
    if (!bio) throw new Error('Écris la bio de ' + nom + '.');
    return { nom: nom, bio: bio };
  });
  if ((retirer.length || nouveaux.length || Object.keys(G.noms || {}).length || Object.keys(G.bios || {}).length) && !groupeOk) throw new Error('Ton pôle n’a pas de personnes de groupe à modifier.');
  const debutNouveaux = (retirer.length ? garde.length : dernier) + 1;
  if (debutNouveaux - 1 + nouveaux.length > CONTENU_MEMBRES_MAX) throw new Error('Le groupe compte au plus ' + CONTENU_MEMBRES_MAX + ' personnes.');
  if (garde.length + nouveaux.length < 1 && dernier) throw new Error('Il faut garder au moins une personne dans le groupe.');
  const nomChange = {}, bioChange = {};
  Object.keys(G.noms && typeof G.noms === 'object' ? G.noms : {}).forEach(function (k) {
    const n = membreValide(k); if (!n) throw new Error('Cette personne ne fait pas partie du groupe.');
    if (retirer.indexOf(n) >= 0) return;
    const v = clean_(G.noms[k]).slice(0, 120);
    if (!v) throw new Error('Le nom de ' + nomDe(n) + ' ne peut pas être vide.');
    if (v !== nomDe(n)) { nomChange[n] = v; changes.push(['Nom de ' + nomDe(n), nomDe(n), v]); }
  });
  Object.keys(G.bios && typeof G.bios === 'object' ? G.bios : {}).forEach(function (k) {
    const n = membreValide(k); if (!n) throw new Error('Cette personne ne fait pas partie du groupe.');
    if (retirer.indexOf(n) >= 0) return;
    const v = clean_(G.bios[k]).slice(0, 3000), avant = String(ligne['member_' + n + '_bio'] || '');
    if (v === avant.trim()) return;
    if (!v) throw new Error('La bio de ' + nomDe(n) + ' ne peut pas être vide.');
    bioChange[n] = v; changes.push(['Bio de ' + nomDe(n), avant, v]);
  });
  retirer.forEach(function (n) { changes.push(['Personne retirée du groupe : ' + nomDe(n), String(ligne['member_' + n + '_bio'] || ''), '(retirée)']); });
  nouveaux.forEach(function (x) { changes.push(['Nouvelle personne dans le groupe : ' + x.nom, '', x.bio]); });
  const nomFinal = {};   // place finale -> nom (pour nommer les portraits)
  garde.forEach(function (n) {
    const s = place[n], nomN = nomChange[n] !== undefined ? nomChange[n] : nomDe(n);
    nomFinal[s] = nomN;
    if (s !== n || nomChange[n] !== undefined) maj['member_' + s + '_name'] = nomN;
    if (s !== n || bioChange[n] !== undefined) maj['member_' + s + '_bio'] = bioChange[n] !== undefined ? bioChange[n] : String(ligne['member_' + n + '_bio'] || '');
    if (s !== n) maj['member_' + s + '_portrait'] = String(ligne['member_' + n + '_portrait'] || '');
  });
  nouveaux.forEach(function (x, j) { const s = debutNouveaux + j; nomFinal[s] = x.nom; maj['member_' + s + '_name'] = x.nom; maj['member_' + s + '_bio'] = x.bio; maj['member_' + s + '_portrait'] = ''; });
  const totalFinal = debutNouveaux - 1 + nouveaux.length;
  if (retirer.length) for (let s = totalFinal + 1; s <= dernier; s++) { maj['member_' + s + '_name'] = ''; maj['member_' + s + '_bio'] = ''; maj['member_' + s + '_portrait'] = ''; }
  // Photos
  const ph = data.photos && typeof data.photos === 'object' ? data.photos : {};
  const principale = contenuImage_(ph.principale) ? ph.principale : '';
  const ajouts = (Array.isArray(ph.galerie_ajout) ? ph.galerie_ajout : []).filter(function (x) { return x && contenuImage_(x.data); });
  const retraits = (Array.isArray(ph.galerie_retirer) ? ph.galerie_retirer : []).map(String);
  const portraits = (Array.isArray(ph.portraits) ? ph.portraits : []).filter(function (x) { return x && contenuImage_(x.data); }).map(function (x) {
    let s = 0;   // m2.44 : place finale du portrait
    if (x.nouveau !== undefined && x.nouveau !== null && x.nouveau !== '') { const j = parseInt(x.nouveau, 10); if (j >= 0 && j < nouveaux.length) s = debutNouveaux + j; }
    else { const n = x.n !== undefined ? membreValide(x.n) : (/^[0-7]$/.test(String(x.index)) ? membreValide(+x.index + 1) : 0); if (n && retirer.indexOf(n) < 0) s = place[n]; }
    if (!s) throw new Error('Ce portrait ne correspond à aucune personne du groupe.');
    return { place: s, data: x.data };
  });
  const notesPhotos = [];
  if (principale || ajouts.length || retraits.length || portraits.length || (retirer.length && ligne.drive_folder)) {
    if (!ligne.drive_folder) throw new Error("Ton dossier photo est introuvable. Écris à ta référente.");
    const dossier = folderFromUrl_(ligne.drive_folder), actuelles = findPhotos_(dossier);
    retraits.forEach(function (id) { if (actuelles.gallery.indexOf(id) < 0) throw new Error('Cette photo ne fait pas partie de ton dossier.'); });
    if (actuelles.gallery.length - retraits.length + ajouts.length > CONTENU_GALERIE_MAX) throw new Error('La galerie compte au plus ' + CONTENU_GALERIE_MAX + ' photos.');
    const medias = dossierMediasDe_(dossier), it = medias.getFoldersByName('Photos');
    const photosDossier = it.hasNext() ? it.next() : medias.createFolder('Photos');
    const itA = photosDossier.getFoldersByName('Anciennes photos');
    const anciennes = itA.hasNext() ? itA.next() : photosDossier.createFolder('Anciennes photos');
    const ranger = function (id) { try { DriveApp.getFileById(id).moveTo(anciennes); } catch (e) { Logger.log('Modification photos : ' + e.message); } };
    const base = slug_(String(ligne.name || d.projet || 'photo')).substring(0, 40), stamp = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyyMMdd-HHmm');
    if (principale) {
      if (actuelles.featured) ranger(actuelles.featured);
      const f = saveData_(photosDossier, principale, base + '-principale.jpg', 'image/jpeg');
      maj.featured_image = f.link; notesPhotos.push('photo principale remplacée');
    }
    if (retraits.length || ajouts.length) {
      const formatsAvant = String(ligne.gallery_formats || '').split(' | ');
      const gardes = actuelles.gallery.map(function (id, i) { return { id: id, format: formatsAvant[i] || 'square' }; }).filter(function (g) { return retraits.indexOf(g.id) < 0; });
      retraits.forEach(ranger);
      const itG = photosDossier.getFoldersByName('Galerie'); const galerie = itG.hasNext() ? itG.next() : photosDossier.createFolder('Galerie');
      let n = 1 + actuelles.gallery.length + 1;   // numéros après les anciens : l'ordre de la galerie reste celui de l'envoi
      ajouts.forEach(function (x, k) { saveData_(galerie, x.data, base + '-photo-' + (n + k) + '-' + stamp + '.jpg', 'image/jpeg'); gardes.push({ format: /^(square|portrait|landscape)$/.test(String(x.format)) ? x.format : 'square' }); });
      maj.gallery_formats = gardes.map(function (g) { return g.format; }).join(' | ');
      if (ajouts.length) notesPhotos.push(ajouts.length + ' photo(s) ajoutée(s) à la galerie');
      if (retraits.length) notesPhotos.push(retraits.length + ' photo(s) retirée(s) de la galerie');
    }
    // m2.44 : portraits rangés par place. Personne retirée : son portrait va dans « Anciennes photos ». Les autres prennent le numéro de leur nouvelle place.
    const parPlace = portraitsParPlace_(dossier), aPlace = {};
    Object.keys(parPlace).forEach(function (k) {
      const n = +k, f = parPlace[k];
      if (retirer.indexOf(n) >= 0) { ranger(f.getId()); notesPhotos.push('portrait de ' + nomDe(n) + ' rangé dans « Anciennes photos »'); return; }
      const s = place[n] || n;
      if (s !== n) f.setName(String(f.getName()).replace(/-portrait-\d+(\.jpe?g)$/i, '-portrait-' + s + '$1'));
      aPlace[s] = f;
    });
    if (portraits.length) {
      const itP = photosDossier.getFoldersByName('Portraits'); const dp = itP.hasNext() ? itP.next() : photosDossier.createFolder('Portraits');
      portraits.forEach(function (x) {
        const s = x.place, nomM = String(nomFinal[s] || '').trim();
        if (aPlace[s]) ranger(aPlace[s].getId());
        const f = saveData_(dp, x.data, slug_(nomM || 'personne').substring(0, 40) + '-portrait-' + s + '.jpg', 'image/jpeg');
        maj['member_' + s + '_portrait'] = f.link; notesPhotos.push('portrait de ' + nomM + (s >= debutNouveaux ? ' ajouté' : ' remplacé'));
      });
    }
  }
  if (!changes.length && !notesPhotos.length) return { ok: true, rien: true };
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    updateExisting_(classeur, tab, maj);
    try { updateExisting_(classeur, 'Toutes les inscriptions', maj); } catch (e) { Logger.log('Modification dossier : Toutes les inscriptions : ' + e.message); }
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
    changes.forEach(function (c) { f.appendRow([quand, String(d.id), String(d.pole), String(d.projet || ''), c[0], c[1].slice(0, 1500), c[2].slice(0, 1500), PAR]); });
    if (notesPhotos.length) f.appendRow([quand, String(d.id), String(d.pole), String(d.projet || ''), 'Photos', '', notesPhotos.join(' ; '), PAR]);
  } finally { verrou.releaseLock(); }
  try { reconstruireUneFiche_(classeur, tab, existingRow_(classeur, tab, d.id)); } catch (e) { Logger.log('Modification dossier : fiche : ' + e.message); }
  if (!equipe) { try { prevenirReferenteContenu_(d, changes, notesPhotos); } catch (e) { Logger.log('Modification dossier : email référente : ' + e.message); } }
  try { memoVider_(); } catch (e) { /* pas de mémo */ }
  const recu = dossierRecuResume_(d);
  return { ok: true, recu: recu, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') };
}
function prevenirReferenteContenu_(d, changes, notesPhotos) {
  const reglages = lireReglages_(), reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const p = lirePole_(d.pole) || {};
  const vers = String(p.email_referent || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!vers.length || MailApp.getRemainingDailyQuota() < 1) return;
  const qui = d.projet || ((d.prenom || '') + ' ' + (d.nom || '')).trim() || 'Un participant';
  const corps = 'Bonjour,\n\n' + qui + ' (' + d.pole + ') a modifié son dossier.\n\n' +
    changes.map(function (c) { return '• ' + c[0] + '\nAvant : ' + (c[1] || '(vide)').slice(0, 800) + '\nAprès : ' + (c[2] || '(vide)').slice(0, 800); }).join('\n\n') +
    (notesPhotos.length ? '\n\n• Photos : ' + notesPhotos.join(' ; ') + ' (les anciennes sont gardées dans « Anciennes photos »)' : '') +
    '\n\nTout est noté dans l’onglet « Modifications dossier » du Sheet.';
  envoyerMail_({ to: reel ? vers.join(',') : (reglages.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + vers.join(', ') + '] ') + 'Dossier modifié : ' + qui, body: corps, name: String(reglages.nom_expediteur || FESTIVAL) });
}
function prevenirReferenteModif_(d, avant, apres) {
  if (avant === apres) return;
  const reglages = lireReglages_(), reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const p = lirePole_(d.pole) || {};
  const vers = String(p.email_referent || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!vers.length || MailApp.getRemainingDailyQuota() < 1) return;
  const corps = 'Bonjour,\n\n' + (d.projet || ((d.prenom || '') + ' ' + (d.nom || '')).trim() || 'Un participant') + ' (' + d.pole + ') a modifié son accueil et son invité.\n\nAvant :\n' + (avant || '(vide)') + '\n\nAprès :\n' + apres + '\n\nL\'historique est dans l\'onglet « ' + ONGLET_MODIFS + ' ».';
  envoyerMail_({ to: reel ? vers.join(',') : (reglages.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + vers.join(', ') + '] ') + 'Invité modifié : ' + (d.projet || d.pole), body: corps, name: reglages.nom_expediteur || FESTIVAL });
}


// =====================================================================
// m2.15 : RELANCES AUTOMATIQUES. Deux rappels, chacun ÉTEINT au départ et allumé dans la Mise en route (tâche « Les emails »).
// Une fois par jour (déclencheur créé par installerPortail). Le mode TEST est respecté : tout part à l'adresse de test.
// Chaque envoi est rangé dans le Journal et l'historique de la fiche ; une personne ne reçoit le même rappel qu'une fois.
// =====================================================================
const RELANCE_MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
// La date limite du dossier final est un texte libre : « 31 janvier 2027 », « 31/01/2027 » ou « 2027-01-31 ». Rendu : yyyy-mm-dd, ou '' si illisible.
function dateLimiteIso_(texte) {
  const t = String(texte || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = /(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(t);
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  m = /(\d{1,2})(?:er)?\s+([a-z]+)\s+(\d{4})/.exec(t);
  if (m) { const k = RELANCE_MOIS.indexOf(m[2]); if (k >= 0) return m[3] + '-' + ('0' + (k + 1)).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
  return '';
}
function aujourdhuiIso_(decalage) {
  const d = new Date(Date.now() + (decalage || 0) * 86400000);
  return Utilities.formatDate(d, 'Europe/Paris', 'yyyy-MM-dd');
}
function joursEntre_(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }
function dejaRelance_(id, cle, repere, mode) {
  return journalValeurs_().some(function (l) { return String(l[1]) === String(id) && l[4] === cle && l[5] === mode && l[6] === 'Envoyé' && String(l[7] || '').indexOf(repere) >= 0; });
}
// Qui recevra le prochain rappel « dossier final » (aussi utilisé par « Voir qui recevra la prochaine relance »).
function relanceDossierCibles_() {
  const r = lireReglages_(), limite = dateLimiteIso_(r.date_limite_dossier), jours = Math.max(1, Math.min(60, parseInt(r.relance_dossier_jours, 10) || 7));
  const mode = String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST';
  const sortie = { active: String(r.relance_dossier_active || 'NON').trim().toUpperCase() === 'OUI', limite: limite, jours: jours, mode: mode, jour_envoi: '', personnes: [], erreur: '' };
  if (!limite) { sortie.erreur = "La date limite du dossier final n'est pas lisible (Mise en route, « Les emails »). Écris-la comme « 31 janvier 2027 » ou « 31/01/2027 »."; return sortie; }
  sortie.jour_envoi = Utilities.formatDate(new Date(new Date(limite + 'T12:00:00Z').getTime() - jours * 86400000), 'Europe/Paris', 'yyyy-MM-dd');
  if (!String(r.lien_formulaire_final || '').trim()) { sortie.erreur = "Le lien du dossier final n'est pas réglé (Mise en route, « Les emails »)."; return sortie; }
  const lignes = eqSuiviLignes_();
  lignes.forEach(function (l) {
    if (String(l['Pôle']) === POLE_BENEVOLE || l['Sélection'] !== 'Accepté' || String(l['Dossier final'] || '') === 'Reçu' || !String(l['Email'] || '').trim()) return;
    if (dejaRelance_(l.id, 'relance_dossier', 'limite ' + limite, mode)) return;
    sortie.personnes.push({ id: String(l.id), prenom: String(l['Prénom'] || ''), projet: String(l['Projet'] || ''), pole: String(l['Pôle'] || '') });
  });
  return sortie;
}
// Qui recevra le rappel de créneau demain.
function rappelBenevolesCibles_(demain) {
  const r = lireReglages_(), jour = demain || aujourdhuiIso_(1);
  const mode = String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST';
  const sortie = { active: String(r.rappel_benevoles_actif || 'NON').trim().toUpperCase() === 'OUI', jour: jour, mode: mode, personnes: [], erreur: '' };
  if (typeof optionActive_ === 'function' && !optionActive_('planning_benevoles')) { sortie.erreur = 'Le planning des bénévoles est coupé : pas de créneau à rappeler.'; return sortie; }
  const creneaux = bplanCreneaux_().filter(function (c) { return c.jour === jour; }), par = {};
  creneaux.forEach(function (c) { c.benevoles.forEach(function (id) { (par[id] = par[id] || []).push(c); }); });
  bplanBenevoles_().forEach(function (b) {
    if (!par[b.id] || dejaRelance_(b.id, 'benevole_rappel', 'créneau ' + jour, mode)) return;
    sortie.personnes.push({ id: b.id, prenom: b.prenom, nom: b.nom, creneaux: par[b.id] });
  });
  return sortie;
}
// Le déclencheur quotidien.
function relancesQuotidiennes() {
  const bilan = { dossier: 0, benevoles: 0, erreurs: 0 };
  try {
    const d = relanceDossierCibles_(), aujourd = aujourdhuiIso_(0);
    if (d.active && !d.erreur && aujourd >= d.jour_envoi && aujourd <= d.limite) {
      d.personnes.forEach(function (p) {
        if (MailApp.getRemainingDailyQuota() < 5) return;
        const ligne = trouverSuivi_(p.id); if (!ligne) return;
        const email = construireEmail_('relance_dossier', ligne);
        if (email.erreur) { bilan.erreurs++; journal_(ligne, 'relance_dossier', 'Erreur', email.erreur + ' (limite ' + d.limite + ')'); return; }
        try { envoyerMail_(email.options); bilan.dossier++; journal_(ligne, 'relance_dossier', 'Envoyé', 'Rappel automatique (limite ' + d.limite + ')', contenuJournal_(email.options.subject, email.options.body, 0)); }
        catch (err) { bilan.erreurs++; journal_(ligne, 'relance_dossier', 'Erreur', String(err && err.message ? err.message : err) + ' (limite ' + d.limite + ')'); }
      });
    }
  } catch (err) { Logger.log('Relance dossier : ' + err); }
  try {
    const b = rappelBenevolesCibles_();
    if (b.active && !b.erreur && b.personnes.length) {
      const r = lireReglages_();
      const modele = lireTextes_()['benevole_rappel'] || (function () { const t = TEXTES_DEFAUT.filter(function (x) { return x[0] === 'benevole_rappel'; })[0]; return { objet: t[1], corps: t[2] }; })();
      b.personnes.forEach(function (p) {
        if (MailApp.getRemainingDailyQuota() < 5) return;
        const ligne = trouverSuivi_(p.id); if (!ligne) return;
        const vars = { prenom: p.prenom, edition: String(r.edition || FESTIVAL), planning: bplanTexte_(p.creneaux), contact_benevoles: String(r.email_benevoles || '') };
        const objet = remplirTexte_(modele.objet, vars, false, false).texte, corps = remplirTexte_(modele.corps, vars, false, false).texte;
        const res = envoyerLibre_(ligne, objet, corps, null, 0);
        if (res.statut === 'Envoyé') { bilan.benevoles++; journal_(ligne, 'benevole_rappel', 'Envoyé', 'Rappel automatique (créneau ' + b.jour + ')'); }
        else bilan.erreurs++;
      });
    }
  } catch (err) { Logger.log('Rappel bénévoles : ' + err); }
  Logger.log('Relances : ' + JSON.stringify(bilan));
  return bilan;
}
function installerRelances_() {
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'relancesQuotidiennes'; }))
    ScriptApp.newTrigger('relancesQuotidiennes').timeBased().everyDays(1).atHour(9).create();
}

// =====================================================================
// m2.46 (Holly, 14 déc) : PASSERELLE avec un autre festival (une édition voisine de la même équipe).
// Réglages : « passerelle_sheet » (lien du Sheet de l'autre festival, partagé EN LECTURE SEULE avec le compte de ce Portail) et « passerelle_nom ».
// 1. Le lien personnel du dossier final propose « Reprendre mes infos de <autre festival> » quand la même adresse email y a un dossier :
//    textes, personnes du groupe, liens, besoins techniques et photos (copiées depuis le dossier Médias de l'autre festival, partagé lui aussi en lecture seule).
//    Jamais : contrat, paiement, assurance, IBAN. Les photos arrivent comme des « fichiers déjà envoyés » : la personne vérifie et envoie son dossier.
// 2. L'équipe reprend des personnes de l'autre festival : une par une dans « Ajouter une personne », ou plusieurs d'un coup (sans email).
// Le script ne change jamais un partage : Holly partage elle-même, en lecture seule.
// =====================================================================
function passerelleReglages_() {
  let r = {}; try { r = lireReglages_(); } catch (e) { r = {}; }
  const lien = String(r.passerelle_sheet || '').trim();
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(lien) || /^([a-zA-Z0-9_-]{20,})$/.exec(lien);
  return { id: m ? m[1] : '', nom: String(r.passerelle_nom || '').trim() || 'l’autre festival' };
}
let PASSERELLE_MEMO_ = null;
const TITRE_CATEGORIE_ = (COLUMNS.filter(function (c) { return c.key === 'category'; })[0] || {}).label || 'Catégorie';
// m2.46 : un résumé léger (adresse, pôle, noms, téléphone), gardé 10 minutes et rafraîchi par garderAuChaud : la liste de l'équipe et le lien personnel ne relisent pas tout le Sheet.
function passerelleResume_(frais) {
  const p = passerelleReglages_();
  if (!p.id) return [];
  const c = CacheService.getScriptCache(), cle = 'pass_resume_' + p.id.slice(0, 40);
  if (!frais) { const v = c.get(cle); if (v) { try { return JSON.parse(v); } catch (e) { /* refait */ } } }
  const res = passerelleLignes_().map(function (o) { return { e: o.email, c: String(o.category || ''), g: String(o.name || '').slice(0, 120), p: String(o.first_name || '').slice(0, 80), n: String(o.last_name || '').slice(0, 80), t: String(o.phone || '').slice(0, 40), d: String(o.timestamp || '') }; });
  const texte = JSON.stringify(res);
  try { if (texte.length < 90000) c.put(cle, texte, 21600); } catch (e) { Logger.log('Passerelle : résumé trop grand pour le cache'); }   // m2.52 : gardé 6 h, relu à chaque ouverture de « Reprendre des personnes »
  return res;
}
// Les dossiers finals de l'autre festival : une ligne par personne, avec les clés de ce Portail (les colonnes sont lues par leur titre).
function passerelleLignes_() {
  if (PASSERELLE_MEMO_) return PASSERELLE_MEMO_;
  const p = passerelleReglages_();
  if (!p.id) return (PASSERELLE_MEMO_ = []);
  let classeur = null;
  // m2.49 : vérifier l'accès par Drive d'abord. Sans partage, openById fait échouer toute l'exécution (réponse illisible pour la page).
  try { DriveApp.getFileById(p.id).getName(); } catch (e) { throw new Error('Le Sheet de ' + p.nom + ' n’est pas partagé avec le compte de ce Portail. Avec le compte de ' + p.nom + ' : Partager, ajouter l’adresse du compte de ce Portail, rôle Lecteur.'); }
  try { classeur = SpreadsheetApp.openById(p.id); } catch (e) { throw new Error('Le Sheet de ' + p.nom + ' ne s’ouvre pas : vérifie qu’il est partagé (lecteur) avec le compte de ce Portail.'); }
  const parTitre = {}; COLUMNS.forEach(function (c) { parTitre[c.label] = c.key; });
  const sortie = [];
  // m2.48 : d'abord l'onglet « Toutes les inscriptions » (tous les pôles, une seule lecture) ; sinon les onglets des pôles un par un
  const tout = classeur.getSheetByName('Toutes les inscriptions');
  const feuilles = tout && tout.getLastRow() >= 2 && String(tout.getRange(1, 1).getValue()).trim() === TITRE_CATEGORIE_ ? [tout] : classeur.getSheets().filter(function (f) { return f.getName() !== 'Toutes les inscriptions'; });
  feuilles.forEach(function (f) {
    const nomOnglet = f.getName();
    if (nomOnglet === 'Bénévoles') return;
    if (String(f.getRange(1, 1).getValue()).trim() !== TITRE_CATEGORIE_) return;   // m2.46 : seulement les onglets des pôles (1re colonne « Catégorie ») : un appel par onglet
    if (f.getLastRow() < 2) return;
    const cles = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(function (t) { return parTitre[String(t).trim()] || ''; });
    if (cles.indexOf('email') < 0 || cles.indexOf('category') < 0) return;
    f.getRange(2, 1, f.getLastRow() - 1, cles.length).getValues().forEach(function (l, i) {
      const o = { _onglet: nomOnglet, _rang: i + 2 };
      cles.forEach(function (k, j) { if (k) o[k] = l[j] instanceof Date ? Utilities.formatDate(l[j], 'Europe/Paris', 'yyyy-MM-dd') : String(l[j] == null ? '' : l[j]); });
      if (/^b[ée]n[ée]vole/i.test(String(o.category || '').trim())) return;   // m2.51 : seulement les participants (les bénévoles passent par leurs listes)
      if (/@/.test(o.email || '')) { o.email = String(o.email).trim().toLowerCase(); sortie.push(o); }
    });
  });
  return (PASSERELLE_MEMO_ = sortie);
}
// Le pôle de ce Portail qui correspond (même nom) ; vide si l'autre festival a un pôle que ce Portail n'a pas : l'équipe choisit.
function passerellePole_(cat) { const c = String(cat || '').trim(); return CATEGORIES.indexOf(c) >= 0 && c !== POLE_BENEVOLE ? c : ''; }
// La ligne la plus récente pour une adresse, de préférence dans le même pôle.
function passerelleTrouver_(email, pole) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  const l = passerelleLignes_().filter(function (o) { return o.email === e; });
  if (!l.length) return null;
  const memePole = l.filter(function (o) { return passerellePole_(o.category) === pole; });
  const liste = memePole.length ? memePole : l;
  return liste.sort(function (a, b) { return String(b.timestamp || '').localeCompare(String(a.timestamp || '')); })[0];
}
// Pour le lien personnel : « Reprendre mes infos » s'affiche seulement si l'adresse est connue (réponse gardée 10 minutes).
function passerelleDispo_(d) {
  const p = passerelleReglages_();
  if (!p.id) return null;
  const cle = 'pass_' + String(d.email || '').toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 200);
  const c = CacheService.getScriptCache();
  let v = c.get(cle);
  if (v === null) { let trouve = false; try { const e = String(d.email || '').trim().toLowerCase(); trouve = passerelleResume_(false).some(function (x) { return x.e === e; }); } catch (e) { Logger.log('Passerelle : ' + e.message); } v = trouve ? '1' : '0'; c.put(cle, v, 300); }
  return v === '1' ? { nom: p.nom } : null;
}
// Les réponses de l'autre festival, rangées comme le brouillon du formulaire (identifiants des champs de la page).
const PASSERELLE_CHAMPS = { name: 'name', title_pro: 'title_pro', phone: 'phone', subtitle: 'subtitle', post_excerpt: 'snippet', post_content: 'presentation', bio: 'bio',
  instagram: 'instagram', facebook: 'facebook', website: 'website', other_link: 'other_link', video_url: 'video_url', photo_credit: 'photo_credit',
  duration: 'tech_duration', people_on_stage: 'tech_people', sound_connections: 'tech_sound', workshop_duration: 'workshop_duration', workshop_capacity: 'workshop_capacity',
  workshop_audio: 'workshop_audio', workshop_electricity: 'workshop_electricity', workshop_kw: 'workshop_kw', stand_width_m: 'stand_width', stand_depth_m: 'stand_depth',
  stand_electricity: 'stand_electricity', stand_kw: 'stand_kw', other_needs: 'other_needs' };
function passerelleBrouillon_(o, d, ancien) {
  const champs = Object.assign({}, (ancien && ancien.champs) || {});
  Object.keys(PASSERELLE_CHAMPS).forEach(function (k) { const v = String(o[k] || '').trim(); if (v) champs[PASSERELLE_CHAMPS[k]] = v.slice(0, 6000); });
  const membres = [];
  for (let n = 1; n <= 8; n++) {
    const nom = String(o['member_' + n + '_name'] || '').trim();
    if (!nom) continue;
    const i = nom.indexOf(' ');
    membres.push({ p: i > 0 ? nom.slice(0, i) : nom, n: i > 0 ? nom.slice(i + 1) : '', b: String(o['member_' + n + '_bio'] || '') });
  }
  if (membres.length) champs['nombre-membres'] = String(Math.min(membres.length, 4));
  const etat = Object.assign({}, (ancien && ancien.etat) || {});
  if (String(o.artist_type || '').trim() && d.pole === 'Artiste') etat.artist_type = String(o.artist_type).trim();
  etat.video = String(o.video_url || '').trim() ? 'oui' : (etat.video || 'non');
  return { v: 1, champs: champs, membres: membres.length ? membres.slice(0, 4) : ((ancien && ancien.membres) || []), etat: etat, galerie: [], etape: (ancien && ancien.etape) || '1', passerelle: passerelleReglages_().nom };
}
// Copie les photos de l'autre festival comme « fichiers déjà envoyés » sous le lien personnel. Renvoie le nombre de photos et l'ordre de la galerie.
function passerellePhotos_(d, o) {
  const res = { n: 0, galerie: [] };
  if (!o.media_folder) return res;
  let dossier = null;
  try { dossier = folderFromUrl_(o.media_folder); } catch (e) { return res; }
  const it = dossier.getFoldersByName('Photos');
  if (!it.hasNext()) return res;
  const photos = it.next();
  const formats = String(o.gallery_formats || '').split(' | ');
  const garder = function (slot, f) {
    try {
      const blob = f.getBlob(), mime = String(blob.getContentType() || '').toLowerCase();
      if (!ENVOIS_TYPES[mime] || mime === 'application/pdf') return false;
      const octets = blob.getBytes();
      if (octets.length > ENVOIS_MAX_OCTETS) return false;
      let apercu = '';
      try { const t = f.getThumbnail(); if (t) { const b64 = Utilities.base64Encode(t.getBytes()); if (b64.length < 29000) apercu = 'data:' + (t.getContentType() || 'image/png') + ';base64,' + b64; } } catch (e) { apercu = ''; }
      envoiTemporaireEcrireVerrouille_(d, slot, mime, octets, { apercu: apercu }, String(f.getName()).slice(0, 80));
      res.n++; return true;
    } catch (e) { Logger.log('Passerelle : photo : ' + e.message); return false; }
  };
  const principale = filesIn_(photos).filter(function (f) { return /-principale\.jpe?g$/i.test(f.getName()); })[0];
  if (principale) garder('photo_principale', principale);
  filesIn_(photos, 'Galerie').filter(function (f) { return /\.(jpe?g|png|webp)$/i.test(f.getName()); })
    .sort(function (a, b) { return a.getName().localeCompare(b.getName(), 'fr', { numeric: true }); }).slice(0, 6)
    .forEach(function (f, i) { const id = 'p' + (i + 1); if (garder('galerie-' + id, f)) res.galerie.push({ id: id, f: /^(square|portrait|landscape)$/.test(formats[i] || '') ? formats[i] : 'square' }); });
  filesIn_(photos, 'Portraits').forEach(function (f) { const m = /-portrait-(\d+)\.jpe?g$/i.exec(f.getName()); if (m && +m[1] >= 1 && +m[1] <= 4) garder('portrait-' + (+m[1] - 1), f); });
  return res;
}
function dossierPasserelle_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const p = passerelleReglages_();
  if (!p.id) throw new Error('La reprise depuis un autre festival n’est pas réglée.');
  const tab = TABS[d.pole];
  if (tab && existingRow_(classeur_(), tab, d.id)) throw new Error('Ton dossier est déjà reçu : utilise « Modifier mes textes et mes photos ».');
  const o = passerelleTrouver_(d.email, d.pole);
  if (!o) throw new Error('Aucun dossier à ton adresse email chez ' + p.nom + '.');
  const ancien = brouillonLire_(d.id);
  const b = passerelleBrouillon_(o, d, ancien ? ancien.donnees : null);
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(25000)) throw new Error('Le serveur est occupé. Réessaie dans un instant.');
  let ph = { n: 0, galerie: [] };
  try { ph = passerellePhotos_(d, o); } finally { verrou.releaseLock(); }
  if (ph.galerie.length) b.galerie = ph.galerie;
  brouillonEcrire_(d.id, b);
  return { ok: true, nom: p.nom, brouillon: b, envois: envoisListe_(d.id), photos: ph.n };
}
// Pour l'équipe : les personnes de l'autre festival (une référente ne voit que ses pôles). « deja » : l'adresse est déjà dans ce Portail.
function eqPasserelleListe_(sess, frais) {
  if (frais) { try { CacheService.getScriptCache().remove('pass_ko'); } catch (e) { /* rien */ } }
  const p = passerelleReglages_();
  if (!p.id) return { ok: true, regle: false, nom: '' };
  const lignes = passerelleResume_(!!frais).map(function (x) { return { email: x.e, category: x.c, name: x.g, first_name: x.p, last_name: x.n, phone: x.t, timestamp: x.d }; });
  const connus = {};
  try { const f = feuilleSuivi_(); if (f.getLastRow() >= 2) { const iE = SUIVI_HEADERS.indexOf('Email'); f.getRange(2, iE + 1, f.getLastRow() - 1, 1).getValues().forEach(function (l) { connus[String(l[0]).trim().toLowerCase()] = true; }); } } catch (e) { Logger.log('Passerelle : suivi : ' + e.message); }
  const vus = {}, personnes = [];
  lignes.slice().sort(function (a, b) { return String(b.timestamp || '').localeCompare(String(a.timestamp || '')); }).forEach(function (o) {
    const cle = o.email + '|' + o.category; if (vus[cle]) return; vus[cle] = true;
    const pole = passerellePole_(o.category);
    if (sess.role !== 'maitre' && (!pole || sess.poles.indexOf(pole) < 0)) return;
    personnes.push({ projet: String(o.name || '').slice(0, 120), prenom: String(o.first_name || '').slice(0, 80), nom: String(o.last_name || '').slice(0, 80), email: o.email, telephone: String(o.phone || '').slice(0, 40), pole_source: String(o.category || ''), pole: pole, deja: !!connus[o.email] });
  });
  personnes.sort(function (a, b) { return (a.projet || a.nom).localeCompare(b.projet || b.nom, 'fr'); });
  return { ok: true, regle: true, nom: p.nom, personnes: personnes };
}
// m2.50 (Holly, 15 déc) : reprendre la liste dorée et la liste noire des bénévoles de l'autre festival (onglet « Réglages » de son Sheet).
// Ajoute seulement les personnes absentes ; une personne déjà sur l'autre liste ici n'est pas déplacée (on le signale).
function eqPasserelleListes_() {
  const p = passerelleReglages_();
  if (!p.id) return { ok: false, error: 'La reprise n’est pas réglée.' };
  try { DriveApp.getFileById(p.id).getName(); } catch (e) { return { ok: false, error: 'Le Sheet de ' + p.nom + ' n’est pas partagé avec le compte de ce Portail (Lecteur).' }; }
  const f = SpreadsheetApp.openById(p.id).getSheetByName('Réglages');
  if (!f || f.getLastRow() < 2) return { ok: false, error: 'Pas d’onglet « Réglages » chez ' + p.nom + '.' };
  const src = {};
  f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(function (l) { src[String(l[0]).trim()] = String(l[1] == null ? '' : l[1]); });
  const r = lireReglages_();
  const ici = { doree: eqListeLire_(r.liste_doree), noire: eqListeLire_(r.liste_noire) };
  const res = { doree: 0, noire: 0, deja: 0, conflits: [] };
  ['noire', 'doree'].forEach(function (liste) {
    const autre = liste === 'doree' ? 'noire' : 'doree';
    eqListeLire_(src['liste_' + liste]).forEach(function (e) {
      if (eqDansListe_(ici[liste], e.email, e.nom, e.tel)) { res.deja++; return; }
      if (eqDansListe_(ici[autre], e.email, e.nom, e.tel)) { res.conflits.push((e.nom || e.email || e.tel) + ' (liste ' + (autre === 'doree' ? 'dorée' : 'noire') + ' ici, ' + (liste === 'doree' ? 'dorée' : 'noire') + ' chez ' + p.nom + ')'); return; }
      ici[liste].push(e); res[liste]++;
    });
  });
  if (res.doree) eqEcrireReglage_('liste_doree', ici.doree.map(eqListeLigne_).join('\n'));
  if (res.noire) eqEcrireReglage_('liste_noire', ici.noire.map(eqListeLigne_).join('\n'));
  if (res.doree || res.noire) eqJournalReglage_(EQ_AUTEUR || 'Orga', 'Listes des bénévoles', '', 'Reprise de ' + p.nom + ' : ' + res.doree + ' en liste dorée, ' + res.noire + ' en liste noire');
  cacheInvalider_();
  return { ok: true, nom: p.nom, doree: res.doree, noire: res.noire, deja: res.deja, conflits: res.conflits };
}

// =====================================================================
// m2.54 : ajouts automatiques aux emails, sans toucher aux textes réglés par le festival.
//  1. (Holly, 15 déc) « dossier reçu » et « candidature retenue » disent qu'on MODIFIE son dossier avec le MÊME lien personnel
//     (beaucoup de demandes de modification arrivaient à l'équipe). Rien n'est ajouté si le texte en parle déjà.
//  2. (référente Artistes, 17 déc) une personne qui a rempli le formulaire en anglais reçoit une ligne en anglais en haut de l'email.
// =====================================================================
const EMAIL_NOTE_EN = '🇬🇧 **This email is in French.** Your mail app can translate it (Translate button). You can reply in English: our team will answer you.';
function langueRetenir_(id, langue, effacer) {
  if (id && effacer) { try { PropertiesService.getScriptProperties().deleteProperty(cleProp_('lang_' + id)); } catch (e) { /* rien */ } return; }   // m2.63 : l'équipe repasse en français
  if (!id || langue !== 'en') return;
  try { PropertiesService.getScriptProperties().setProperty(cleProp_('lang_' + id), 'en'); } catch (e) { /* pas grave : email en français seulement */ }
}
function langueDe_(id) {
  try { return id && PropertiesService.getScriptProperties().getProperty(cleProp_('lang_' + id)) === 'en' ? 'en' : 'fr'; } catch (e) { return 'fr'; }
}
// Place une phrase juste avant la formule de fin (« À très vite », « L'équipe »…), sinon à la fin.
function emailInsererAvantFin_(texte, phrase) {
  const lignes = String(texte).split('\n');
  let premiere = -1;   // la PREMIÈRE ligne de la formule de fin, parmi les 6 dernières lignes
  for (let i = lignes.length - 1; i > 0 && i >= lignes.length - 6; i--) if (/^\s*(\*\*)?(à|a) (très|tres) (vite|bientôt)|^\s*(\*\*)?(belle|bonne) (journée|journee|soirée|fin)|^\s*(\*\*)?(l[’']équipe|l[’']equipe|team |avec (joie|amour|douceur)|bises|chaleureusement|au plaisir)|^\s*(\*\*)?(see you|hope to see|looking forward|with (all )?(our )?(love|gratitude)|warmly|the .{0,40} team\s*$)/i.test(lignes[i])) premiere = i;   // m2.62 : formules anglaises aussi
  if (premiere > 0) { lignes.splice(premiere, 0, phrase, ''); return lignes.join('\n'); }
  // Pas de formule reconnue : avant le dernier paragraphe (en général la signature)
  const t = String(texte).replace(/\s*$/, ''), k = t.lastIndexOf('\n\n');
  return k > 0 ? t.slice(0, k) + '\n\n' + phrase + t.slice(k) : t + '\n\n' + phrase;
}
function ajoutsEmail_(cle, texte, ligne, estBenevole, lienPerso, reglages, versionAnglaise) {
  let t = String(texte || '');
  const EN = !!versionAnglaise;
  if (!estBenevole && ligne && ligne['id']) {
    const parleDeModif = /modifier (ton|tes|le) dossier|m[êe]me lien|same link|edit your (dossier|file)/i.test(t);
    if (cle === 'final_recu' && !parleDeModif) {
      const lim = limiteModifAccueil_(String(ligne['Pôle']));
      const lien = lienFinalPour_(ligne['id'], reglages.lien_formulaire_final);
      if (EN && !lim.passee && /^https:\/\//.test(String(lien || ''))) t = emailInsererAvantFin_(t, '✏️ **Need to change something?** You can edit your texts, photos, group members, phone number and technical needs' + (lim.texte ? ' until ' + lim.texte : '') + ', with your personal link (the same one as for the dossier): [Edit my dossier](' + lien + ')');
      else if (!lim.passee && /^https:\/\//.test(String(lien || ''))) t = emailInsererAvantFin_(t, '✏️ **Besoin de changer quelque chose ?** Tu peux modifier tes textes, tes photos, les personnes de ton groupe, ton téléphone et tes besoins techniques' + (lim.texte ? ' jusqu’au ' + lim.texte : '') + ', avec ton lien personnel (le même que pour le dossier) : [Modifier mon dossier](' + lien + ')');
    }
    if ((cle === 'acceptee' || cle === 'relance_dossier') && lienPerso && !parleDeModif) t = emailInsererAvantFin_(t, EN ? '✏️ Keep this email: the same link will also let you edit your dossier after sending it.' : '✏️ Garde cet email : ce même lien servira aussi à modifier ton dossier après l’envoi.');
  }
  if (!EN && ligne && ligne['id'] && langueDe_(ligne['id']) === 'en') t = EMAIL_NOTE_EN + '\n\n' + t;   // pas de version anglaise : la ligne anglaise en haut
  return t;
}

// =====================================================================
// m2.64 (Holly, 18 déc) : REPAS PAR JOUR. Réglage repas_actif = OUI.
// Dans l'accueil du dossier final (et sa modification), la personne coche ses repas jour par jour et choisit un régime.
// Données : accueil_data.repas = « 2027-08-04:Déjeuner|Dîner;2027-08-05:Petit-déjeuner » et accueil_data.regime.
// L'équipe voit l'écran « Repas » : le nombre par jour et par repas, par régime, et la liste des noms (à imprimer pour la cuisine).
// =====================================================================
function repasConfig_() {
  const r = lireReglages_();
  if (String(r.repas_actif || '').trim().toUpperCase() !== 'OUI') return null;
  const repas = lignesListe_(r.repas_liste || 'Petit-déjeuner\nDéjeuner\nDîner', 6), regimes = lignesListe_(r.repas_regimes || 'Classique\nVégétarien', 8);
  const iso = function (v) { if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd'); return String(v || '').trim(); };
  const jours = [], d1 = iso(r.premier_jour), d2 = iso(r.dernier_jour) || d1;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d1)) {
    const avant = Math.max(0, Math.min(5, parseInt(r.repas_jours_avant, 10) || 0));
    const d = new Date(d1 + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - avant);
    const fin = /^\d{4}-\d{2}-\d{2}$/.test(d2) ? d2 : d1;
    for (let i = 0; i < 20; i++) { const iso = d.toISOString().slice(0, 10); if (iso > fin) break; jours.push(iso); d.setUTCDate(d.getUTCDate() + 1); }
  }
  if (!repas.length || !jours.length) return null;
  return { repas: repas, regimes: regimes, jours: jours };
}
function repasLire_(texte) {   // « jour:a|b;jour:c » -> { jour: [a, b] }
  const o = {};
  String(texte || '').split(';').forEach(function (b) { const m = b.split(':'); if (m.length < 2) return; const j = m[0].trim(), l = m.slice(1).join(':').split('|').map(function (x) { return x.trim(); }).filter(Boolean); if (/^\d{4}-\d{2}-\d{2}$/.test(j) && l.length) o[j] = l; });
  return o;
}
function repasVerifier_(a) {
  const cfg = repasConfig_();
  if (!cfg) return {};
  const brut = clean_(a.repas), regime = clean_(a.regime);
  if (!brut && !regime) return {};
  const o = repasLire_(brut), morceaux = [];
  const jours = Object.keys(o).sort();
  for (let i = 0; i < jours.length; i++) {
    if (cfg.jours.indexOf(jours[i]) < 0) return { erreur: 'Un jour de repas n’est pas un jour du festival.' };
    for (let k = 0; k < o[jours[i]].length; k++) if (cfg.repas.indexOf(o[jours[i]][k]) < 0) return { erreur: 'Un repas coché n’existe pas.' };
    morceaux.push(dateFr_(jours[i]) + ' : ' + o[jours[i]].join(', '));
  }
  if (regime && cfg.regimes.indexOf(regime) < 0) return { erreur: 'Ce régime n’est pas dans la liste.' };
  return { texte: morceaux.length ? 'Repas choisis : ' + morceaux.join(' ; ') : 'Repas choisis : aucun', regime: regime };
}

// =====================================================================
// m2.53 (Holly, 15 déc) : ENTRAIDE pour les festivaliers : covoiturage et logement partagé.
// Page publique entraide.html (lien à mettre sur le site du festival). Réglage « entraide_ouverte » (OUI / NON) et « entraide_texte ».
// Chacun publie une annonce (je propose / je cherche) ; le téléphone et l'email ne sont JAMAIS dans la liste :
// ils arrivent du serveur seulement au clic « Voir le contact » (après la case « je ne suis pas un robot »), et seulement ceux que la personne a choisi de montrer.
// L'auteur reçoit un email avec son lien privé pour modifier, marquer « complet » ou retirer l'annonce. L'équipe peut masquer une annonce dans le Portail.
// Rien n'est supprimé automatiquement : une annonce retirée ou masquée reste dans l'onglet « Entraide ».
// =====================================================================
const ENTRAIDE_ONGLET = 'Entraide';
const ENTRAIDE_COLS = ['Id', 'Date', 'Type', 'Sens', 'Prénom', 'Email', 'Téléphone', 'Montrer email', 'Montrer téléphone', 'Ville', 'Dates', 'Places', 'Participation', 'Détails', 'Statut', 'Jeton', 'Masquée par', 'Trajet', 'Jour', 'Heure', 'Jour fin'];   // m2.69 : Trajet (Aller / Retour), Jour, Heure, Jour fin
const ENTRAIDE_TYPES = { covoiturage: 'Covoiturage', logement: 'Logement partagé' };
function entraideFeuille_() {
  const cl = classeur_();
  let f = cl.getSheetByName(ENTRAIDE_ONGLET);
  if (!f) {   // m2.69 : deux demandes en même temps ne plantent plus (l'onglet vient d'être créé par l'autre)
    try { f = cl.insertSheet(ENTRAIDE_ONGLET); f.getRange(1, 1, 1, ENTRAIDE_COLS.length).setValues([ENTRAIDE_COLS]); f.setFrozenRows(1); }
    catch (e) { SpreadsheetApp.flush(); f = cl.getSheetByName(ENTRAIDE_ONGLET); if (!f) throw e; }
  }
  const n = f.getLastColumn();   // m2.69 : les colonnes ajoutées après coup sont mises au bout
  if (n < ENTRAIDE_COLS.length) f.getRange(1, n + 1, 1, ENTRAIDE_COLS.length - n).setValues([ENTRAIDE_COLS.slice(n)]);
  return f;
}
// m2.72 : plus rapide : la liste est gardée 60 s dans le cache (vidé à chaque annonce publiée, modifiée ou masquée)
function entraideCacheVider_() { try { CacheService.getScriptCache().put(cleProp_('ent_v'), String(Date.now()), 21600); } catch (e) { /* sans cache */ } delete MEMO.ent; }
function entraideLire_() {
  let v = '0'; try { v = CacheService.getScriptCache().get(cleProp_('ent_v')) || '0'; } catch (e) { v = 'x'; }
  return memoLire_('ent', function () { return cacheLire_('ent_' + v, 60, entraideLireBrut_); });
}
function entraideLireBrut_() {
  const f = entraideFeuille_();
  if (f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, ENTRAIDE_COLS.length).getValues().map(function (l, i) {
    const o = { _rang: i + 2 }; ENTRAIDE_COLS.forEach(function (c, j) {
      if (l[j] instanceof Date) o[c] = (c === 'Jour' || c === 'Jour fin') ? Utilities.formatDate(l[j], 'Europe/Paris', 'yyyy-MM-dd')
        : (c === 'Dates' ? entraideJourFr_(Utilities.formatDate(l[j], 'Europe/Paris', 'yyyy-MM-dd')) : Utilities.formatDate(l[j], 'Europe/Paris', 'dd/MM/yyyy HH:mm'));   // m2.72 : une date tapée à la main (vieille annonce) s'écrit en clair
      else o[c] = String(l[j] == null ? '' : l[j]).replace(/^'/, '');   // m2.69 : le ' qui force le texte n'est jamais montré
    }); return o;
  });
}
function entraideOuverte_() { return /^oui$/i.test(String(lireReglages_().entraide_ouverte || '').trim()); }
// m2.69 : le lieu du festival, pour écrire « Poitiers → Fanlac (festival) »
function entraideLieu_() { const r = lireReglages_(); return String(r.entraide_lieu || '').trim() || String(r.edition || FESTIVAL); }
// La vue publique d'une annonce : jamais l'email, le téléphone ni le jeton.
function entraidePublique_(o) {
  return { id: o.Id, date: o.Date, type: o.Type, sens: o.Sens, prenom: o['Prénom'], ville: o.Ville, dates: o.Dates, places: o.Places, participation: o.Participation, details: o['Détails'], statut: o.Statut,
    trajet: o.Trajet || '', jour: o.Jour || '', heure: o.Heure || '', jour_fin: o['Jour fin'] || '',
    a_email: o['Montrer email'] === 'OUI' && !!o.Email, a_tel: o['Montrer téléphone'] === 'OUI' && !!o['Téléphone'] };
}
function entraideListe_() {
  const r = lireReglages_();
  const ouvert = entraideOuverte_();
  const preuve = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('ent_p_' + preuve, '1', 7200);   // la page doit avoir été ouverte pour voir un contact
  const annonces = ouvert ? entraideLire_().filter(function (o) { return o.Statut === 'Ouverte' || o.Statut === 'Complète'; }).map(entraidePublique_).reverse() : [];
  const iso = function (v) { if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd'); v = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; };
  return { ok: true, ouvert: ouvert, festival: String(r.edition || FESTIVAL), texte: String(r.entraide_texte || ''), couleurs: /^boheme$/i.test(String(r.entraide_couleurs || '').trim()) ? 'boheme' : 'festival',   /* m2.69 (Holly) : les couleurs du Portail par défaut */ annonces: annonces, preuve: preuve,
    lieu: entraideLieu_(), premier_jour: iso(r.premier_jour), dernier_jour: iso(r.dernier_jour),
    habillage: habillage_(r) };   // m2.72 : un seul appel pour la page (plus d'appel « config » à part)
}
// m2.69 : une date AAAA-MM-JJ en clair (« jeu. 5 août »)
function entraideJourFr_(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const j = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], m = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const d = new Date(iso + 'T12:00:00Z'); return j[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + m[d.getUTCMonth()];
}
function entraideChamps_(data) {
  const o = {
    type: ENTRAIDE_TYPES[clean_(data.type)] ? clean_(data.type) : '', sens: clean_(data.sens) === 'cherche' ? 'Je cherche' : (clean_(data.sens) === 'propose' ? 'Je propose' : ''),
    prenom: clean_(data.prenom).slice(0, 60), email: clean_(data.email).toLowerCase().slice(0, 120), tel: clean_(data.tel).slice(0, 30),
    montrer_email: data.montrer_email === true, montrer_tel: data.montrer_tel === true,
    ville: clean_(data.ville).slice(0, 80), dates: clean_(data.dates).slice(0, 120), places: clean_(data.places).slice(0, 20), participation: clean_(data.participation).slice(0, 60), details: clean_(data.details).slice(0, 800),
    trajet: '', jour: '', heure: '', jour_fin: ''
  };
  if (!o.type) throw new Error('Choisis Covoiturage ou Logement partagé.');
  if (!o.sens) throw new Error('Choisis « Je propose » ou « Je cherche ».');
  if (!o.prenom) throw new Error('Écris ton prénom.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) throw new Error('Écris une adresse email valide : tu y recevras le lien pour modifier ou retirer ton annonce.');
  if (o.montrer_tel && !o.tel) throw new Error('Écris ton téléphone, ou décoche « Montrer mon téléphone ».');
  if (!o.montrer_tel && !o.montrer_email) throw new Error('Choisis au moins un moyen de te contacter (téléphone ou email).');
  if (!o.ville) throw new Error(o.type === 'covoiturage' ? 'Écris ta ville.' : 'Écris le lieu ou le type de logement.');
  // m2.69 : dates choisies au calendrier (AAAA-MM-JJ) ; le texte « Dates » est écrit à partir d'elles
  const jour = clean_(data.jour), fin = clean_(data.jour_fin), heure = clean_(data.heure);
  if (jour && !/^\d{4}-\d{2}-\d{2}$/.test(jour)) throw new Error('Choisis la date dans le calendrier.');
  if (fin && !/^\d{4}-\d{2}-\d{2}$/.test(fin)) throw new Error('Choisis la date dans le calendrier.');
  if (heure && !/^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) throw new Error('L’heure n’est pas valide.');
  o.jour = jour; o.jour_fin = fin; o.heure = heure;
  if (o.type === 'covoiturage') {
    o.trajet = clean_(data.trajet) === 'retour' ? 'Retour' : (clean_(data.trajet) === 'aller' ? 'Aller' : '');
    if (o.trajet && !jour) throw new Error('Choisis la date ' + (o.trajet === 'Aller' ? 'de l’aller.' : 'du retour.'));
    if (jour) o.dates = entraideJourFr_(jour) + (heure ? ', vers ' + Number(heure.slice(0, 2)) + ' h' + (heure.slice(3) !== '00' ? ' ' + heure.slice(3) : '') : '');
  } else if (jour) {
    if (fin && fin < jour) throw new Error('La date de départ est avant la date d’arrivée.');
    o.dates = fin && fin !== jour ? 'Du ' + entraideJourFr_(jour) + ' au ' + entraideJourFr_(fin) : 'Le ' + entraideJourFr_(jour);
  }
  if (!o.dates) throw new Error('Choisis les dates.');
  return o;
}
function entraideLien_(jeton) { return String(lireReglages_().lien_formulaire_final || '').replace(/[^/]*$/, '') + 'entraide.html?a=' + jeton; }
function entraideTitre_(o) {
  if (o.type !== 'covoiturage' || !o.trajet) return ENTRAIDE_TYPES[o.type] + ', ' + o.sens.toLowerCase() + ', ' + o.ville + ', ' + o.dates;
  const lieu = entraideLieu_();
  return 'Covoiturage ' + o.trajet.toLowerCase() + ' (' + o.sens.toLowerCase() + ') : ' + (o.trajet === 'Aller' ? o.ville + ' → ' + lieu : lieu + ' → ' + o.ville) + ', ' + o.dates;
}
// annonces : [{ o, jeton }] (une ou deux : aller et retour publiés ensemble)
function entraideEnvoyerLien_(annonces, nouveau) {
  const r = lireReglages_();
  const reel = String(r.mode_envoi || '').trim().toUpperCase() === 'REEL';
  const o0 = annonces[0].o;
  const a = reel ? o0.email : String(r.email_test || '').trim();
  if (!a) return;
  const nom = String(r.edition || FESTIVAL), deux = annonces.length > 1;
  const blocs = annonces.map(function (x) { return (deux ? '• ' : '') + entraideTitre_(x.o) + '\n' + (deux ? '  ' : '') + entraideLien_(x.jeton); }).join('\n\n');
  envoyerMail_({ to: a, name: String(r.nom_expediteur || nom), subject: (reel ? '' : '[TEST pour ' + o0.email + '] ') + (deux ? 'Tes annonces' : 'Ton annonce') + ' · ' + nom,
    body: 'Bonjour ' + o0.prenom + ',\n\n' + (nouveau ? (deux ? 'Tes annonces sont en ligne' : 'Ton annonce est en ligne') : 'Ton annonce est modifiée') + ' sur la page Entraide de ' + nom + '.\n\n' +
      'Pour ' + (deux ? 'les' : 'la') + ' modifier, ' + (deux ? 'les' : 'la') + ' marquer « complète » ou ' + (deux ? 'les' : 'la') + ' retirer, garde ' + (deux ? 'ces liens (un par annonce)' : 'ce lien') + ' : ' + (deux ? 'ils sont' : 'il est') + ' à toi seul·e.\n\n' + blocs + '\n\nBon festival !' });
}
function entraideLigne_(id, o, jeton) {
  return [id, new Date(), ENTRAIDE_TYPES[o.type], o.sens, o.prenom, o.email, o.tel ? "'" + o.tel : '', o.montrer_email ? 'OUI' : 'NON', o.montrer_tel ? 'OUI' : 'NON', o.ville, o.dates, o.places, o.participation, o.details, 'Ouverte', jeton, '',
    o.trajet, o.jour ? "'" + o.jour : '', o.heure ? "'" + o.heure : '', o.jour_fin ? "'" + o.jour_fin : ''];
}
// m2.69 : covoiturage aller ET retour dans la même fenêtre : data.trajets = [{ trajet: 'aller'|'retour', jour, heure, places }] -> deux annonces
function entraidePublier_(data) {
  if (!entraideOuverte_()) throw new Error('La page Entraide est fermée pour le moment.');
  if (clean_(data.honeypot)) return { ok: true };
  const parts = (clean_(data.type) === 'covoiturage' && Array.isArray(data.trajets) && data.trajets.length) ? data.trajets.slice(0, 2) : [{}];
  if (parts.length === 2 && clean_(parts[0].trajet) === clean_(parts[1].trajet)) throw new Error('Un aller et un retour, pas deux fois le même.');
  const annonces = parts.map(function (t) { return { o: entraideChamps_(Object.assign({}, data, t)) }; });
  if (annonces.length === 2) {   // m2.72 (Holly) : le retour ne peut pas être avant l'aller
    const al = annonces.filter(function (x) { return x.o.trajet === 'Aller'; })[0], re = annonces.filter(function (x) { return x.o.trajet === 'Retour'; })[0];
    if (al && re && re.o.jour < al.o.jour) throw new Error('La date du retour est avant celle de l’aller. Vérifie les deux dates.');
  }
  const c = CacheService.getScriptCache(), cle = 'ent_n_' + annonces[0].o.email.replace(/[^a-z0-9]/g, '_').slice(0, 100);
  const n = +(c.get(cle) || 0);
  if (n + annonces.length > 6) throw new Error('Tu as déjà publié plusieurs annonces aujourd’hui. Réessaie demain, ou modifie une annonce existante avec ton lien.');
  c.put(cle, String(n + annonces.length), 86400);
  const verrou = LockService.getScriptLock(); if (!verrou.tryLock(20000)) throw new Error('Le serveur est occupé. Réessaie dans un instant.');
  try {
    const f = entraideFeuille_();
    annonces.forEach(function (x) {
      x.id = 'ent-' + Utilities.getUuid().slice(0, 8); x.jeton = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
      f.appendRow(entraideLigne_(x.id, x.o, x.jeton));
    });
  } finally { verrou.releaseLock(); }
  entraideCacheVider_();
  try { entraideEnvoyerLien_(annonces, true); } catch (e) { Logger.log('Entraide : email : ' + e.message); }
  return { ok: true, id: annonces[0].id, ids: annonces.map(function (x) { return x.id; }) };
}
function entraideTrouverJeton_(jeton) {
  const j = clean_(jeton);
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  return entraideLire_().filter(function (o) { return o.Jeton === j; })[0] || null;
}
function entraideLireMienne_(data) {
  const o = entraideTrouverJeton_(data.jeton);
  if (!o) throw new Error('Ce lien n’est pas valide.');
  const p = entraidePublique_(o);
  return { ok: true, annonce: Object.assign(p, { email: o.Email, tel: o['Téléphone'].replace(/^'/, ''), montrer_email: o['Montrer email'] === 'OUI', montrer_tel: o['Montrer téléphone'] === 'OUI', type_cle: Object.keys(ENTRAIDE_TYPES).filter(function (k) { return ENTRAIDE_TYPES[k] === o.Type; })[0] || '', trajet_cle: o.Trajet === 'Retour' ? 'retour' : (o.Trajet === 'Aller' ? 'aller' : ''), sens_cle: o.Sens === 'Je cherche' ? 'cherche' : 'propose', masquee: !!o['Masquée par'] }) };
}
function entraideModifier_(data) {
  const o = entraideTrouverJeton_(data.jeton);
  if (!o) throw new Error('Ce lien n’est pas valide.');
  const f = entraideFeuille_(), col = function (c) { return ENTRAIDE_COLS.indexOf(c) + 1; };
  if (data.statut) {
    const s = { ouverte: 'Ouverte', complete: 'Complète', retiree: 'Retirée' }[clean_(data.statut)];
    if (!s) throw new Error('Statut inconnu.');
    f.getRange(o._rang, col('Statut')).setValue(s);
    entraideCacheVider_();   // m2.72
    return { ok: true, statut: s };
  }
  const n = entraideChamps_(Object.assign({}, data, { email: o.Email, trajet: data.trajet || (o.Trajet || '').toLowerCase() }));
  f.getRange(o._rang, col('Type'), 1, 12).setValues([[ENTRAIDE_TYPES[n.type], n.sens, n.prenom, o.Email, n.tel ? "'" + n.tel : '', n.montrer_email ? 'OUI' : 'NON', n.montrer_tel ? 'OUI' : 'NON', n.ville, n.dates, n.places, n.participation, n.details]]);
  f.getRange(o._rang, col('Trajet'), 1, 4).setValues([[n.trajet, n.jour ? "'" + n.jour : '', n.heure ? "'" + n.heure : '', n.jour_fin ? "'" + n.jour_fin : '']]);   // m2.69
  entraideCacheVider_();   // m2.72
  return { ok: true };
}
// Le contact d'une annonce, au clic seulement, avec la preuve donnée par la page (et une limite par minute).
function entraideContact_(data) {
  if (!entraideOuverte_()) throw new Error('La page Entraide est fermée pour le moment.');
  const c = CacheService.getScriptCache();
  if (!/^[a-f0-9]{32}$/.test(clean_(data.preuve)) || !c.get('ent_p_' + clean_(data.preuve))) throw new Error('Recharge la page, puis réessaie.');
  if (data.humain !== true) throw new Error('Coche « Je ne suis pas un robot ».');
  const cleN = 'ent_c_' + clean_(data.preuve), n = +(c.get(cleN) || 0);
  if (n >= 20) throw new Error('Trop de contacts affichés d’un coup. Réessaie dans quelques minutes.');
  c.put(cleN, String(n + 1), 600);
  const o = entraideLire_().filter(function (x) { return x.Id === clean_(data.id) && (x.Statut === 'Ouverte' || x.Statut === 'Complète'); })[0];
  if (!o) throw new Error('Cette annonce n’est plus en ligne.');
  return { ok: true, prenom: o['Prénom'], email: o['Montrer email'] === 'OUI' ? o.Email : '', tel: o['Montrer téléphone'] === 'OUI' ? o['Téléphone'].replace(/^'/, '') : '' };
}
// Pour l'équipe : toutes les annonces (contacts compris), et masquer / remettre une annonce.
function eqEntraideListe_(sess) {
  const demo = !!(sess && sess.demo);   // m2.72 : le visiteur de la démo ne voit pas les vrais contacts
  return { ok: true, ouvert: entraideOuverte_(), lieu: entraideLieu_(), lien: entraideLien_('').replace(/\?a=$/, ''), annonces: entraideLire_().map(function (o) { return Object.assign(entraidePublique_(o), { email: demo ? (o.Email ? 'masqué dans la démo' : '') : o.Email, tel: demo ? (o['Téléphone'] ? 'masqué dans la démo' : '') : o['Téléphone'].replace(/^'/, ''), masquee: o['Masquée par'] }); }).reverse() };
}
function eqEntraideMasquer_(data) {
  const o = entraideLire_().filter(function (x) { return x.Id === clean_(data.id); })[0];
  if (!o) return { ok: false, error: 'Annonce introuvable.' };
  const f = entraideFeuille_(), col = function (c) { return ENTRAIDE_COLS.indexOf(c) + 1; };
  if (data.masquer === true) { f.getRange(o._rang, col('Statut')).setValue('Masquée'); f.getRange(o._rang, col('Masquée par')).setValue((EQ_AUTEUR || 'Orga') + ' · ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm')); }
  else { f.getRange(o._rang, col('Statut')).setValue('Ouverte'); f.getRange(o._rang, col('Masquée par')).setValue(''); }
  entraideCacheVider_();   // m2.72
  return { ok: true };
}

// m2.68 : à qui arrivent les réponses aux emails d'un pôle. « Email de réponse » du pôle s'il est rempli (ex. une adresse commune du pôle),
// sinon la première adresse « Email référent » (comme avant).
function adresseReponse_(pole) {
  const r = String(pole.email_reponse || '').split(/[,;]/)[0].trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r)) return r;
  return String(pole.email_referent || '').split(/[,;]/)[0].trim();
}
