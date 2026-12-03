/* Questions du modèle, pôle par pôle (fabriqué par outils/generer-questions-modele.js : ne pas modifier à la main).
   Le constructeur de questions du Portail part de cette liste. */
window.QUESTIONS_MODELE = {
 "Artiste": [
  {
   "k": "artist_type",
   "l": "Type de proposition",
   "t": "chips",
   "r": 1,
   "o": [],
   "liste": "types_artistes"
  },
  {
   "k": "members",
   "l": "Les personnes du groupe (une ligne par personne : prénom, nom, rôle)",
   "t": "a",
   "r": 1
  },
  {
   "k": "volants",
   "l": "Musiciens volants",
   "t": "cases",
   "n": "Coche les musiciens volants avec qui tu souhaites être accompagné·e. Laisse vide si tu n’en souhaites pas.",
   "o": [],
   "liste": "musiciens_volants",
   "logique": 1
  },
  {
   "k": "tech_sheet",
   "l": "As-tu une fiche technique ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "tech_sheet_link",
   "l": "Lien vers ta fiche technique",
   "t": "t",
   "r": 1,
   "n": "Dépose-la sur Drive, Dropbox ou WeTransfer et colle le lien ici. Tu pourras aussi la déposer à l’inscription finale.",
   "si": [
    "tech_sheet",
    "Oui"
   ]
  },
  {
   "k": "instruments",
   "l": "Instruments utilisés",
   "t": "t",
   "r": 1,
   "n": "Indique ce que tu utilises.",
   "si": [
    "tech_sheet",
    "Non"
   ],
   "logique": 1
  },
  {
   "k": "sound",
   "l": "Micros et appareils à brancher",
   "t": "t",
   "r": 1,
   "n": "Indique ce qu’il faut brancher.",
   "si": [
    "tech_sheet",
    "Non"
   ],
   "logique": 1
  },
  {
   "k": "media_link",
   "l": "Lien vidéo ou audio",
   "t": "t",
   "r": 1
  },
  {
   "k": "elec",
   "l": "As-tu besoin d’électricité ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "elec_devices",
   "l": "Quels appareils ?",
   "t": "a",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_power",
   "l": "Puissance totale : combien de W ou de kW ?",
   "n": "Additionne tes appareils, par exemple : bouilloire 2000 W, enceinte 300 W. En W ou en kW, pas en kWh.",
   "t": "n",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_unit",
   "l": "Unité de la puissance (W ou kW)",
   "t": "chips",
   "r": 1,
   "o": [
    "W",
    "kW"
   ],
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "invite",
   "l": "Viens-tu avec un invité ?",
   "t": "chips",
   "r": 1,
   "n": "Si tu es sélectionné·e, les coordonnées de ton invité te seront demandées dans le dossier final.",
   "o": [
    "Oui",
    "Non"
   ]
  }
 ],
 "Atelier": [
  {
   "k": "siret",
   "l": "Ton numéro de SIRET",
   "t": "t",
   "r": 1,
   "n": "14 chiffres.",
   "logique": 1
  },
  {
   "k": "siret_sans",
   "l": "Je n’ai pas de SIRET",
   "t": "chips",
   "n": "Réponds « Oui » seulement si ton activité n’est pas soumise à cette obligation.",
   "o": [
    "Non",
    "Oui"
   ]
  },
  {
   "k": "siret_dispense",
   "l": "Explique pourquoi tu n’as pas de SIRET",
   "t": "a",
   "r": 1,
   "n": "Une phrase suffit : ton statut, ou pourquoi ton activité n’est pas concernée.",
   "si": [
    "siret_sans",
    "Oui"
   ]
  },
  {
   "k": "interventions",
   "l": "Combien d’interventions proposes-tu ?",
   "t": "chips",
   "r": 1,
   "n": "Le forfait total versé par l’association est de 135 € pour une intervention et de 185 € pour deux interventions.",
   "o": [
    "1 intervention (135 €)",
    "2 interventions (185 €)"
   ]
  },
  {
   "k": "second_same",
   "l": "La deuxième intervention est-elle la même que la première ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ],
   "si": [
    "interventions",
    "2 interventions (185 €)"
   ]
  },
  {
   "k": "workshop_title",
   "l": "Intitulé de l’atelier",
   "t": "t",
   "r": 1
  },
  {
   "k": "workshop_presentation",
   "l": "Présentation de l’intervenant, de ton parcours et de ta pratique",
   "t": "a",
   "r": 1
  },
  {
   "k": "workshop_experience",
   "l": "Expérience dans l’animation d’ateliers ou d’événements similaires",
   "t": "a",
   "r": 1
  },
  {
   "k": "workshop_training",
   "l": "Formations et certifications pertinentes",
   "t": "t",
   "n": "Écris « sans objet » s’il n’y en a pas."
  },
  {
   "k": "workshop_content",
   "l": "Intention et description de l’atelier",
   "t": "a",
   "r": 1
  },
  {
   "k": "workshop_steps",
   "l": "Déroulement et principales étapes de l’atelier",
   "t": "a",
   "r": 1
  },
  {
   "k": "workshop_duration",
   "l": "Durée de l’atelier : 2 h",
   "t": "info",
   "n": "Chaque atelier dure 2 heures, avec un seul facilitateur."
  },
  {
   "k": "public",
   "l": "Public visé",
   "t": "t",
   "r": 1
  },
  {
   "k": "prerequisites",
   "l": "Éventuels prérequis",
   "t": "t",
   "r": 1,
   "n": "Écris « aucun » s’il n’y en a pas."
  },
  {
   "k": "minimum",
   "l": "Nombre minimum de participant·es",
   "t": "n",
   "r": 1
  },
  {
   "k": "capacity",
   "l": "Nombre maximum de participant·es",
   "t": "n",
   "r": 1
  },
  {
   "k": "materiel",
   "l": "Matériel nécessaire à la réalisation de l’atelier",
   "t": "a",
   "r": 1,
   "n": "Distingue ce que tu apportes et ce que tu demandes au festival."
  },
  {
   "k": "technique",
   "l": "Besoins techniques ou logistiques particuliers",
   "t": "a",
   "r": 1
  },
  {
   "k": "space",
   "l": "Type d’espace souhaité",
   "t": "chips",
   "r": 1,
   "n": "Plusieurs choix possibles.",
   "o": [
    "Intérieur",
    "Extérieur",
    "Calme",
    "Dégagé",
    "Autre"
   ]
  },
  {
   "k": "space_other",
   "l": "Précise le type d’espace",
   "t": "t",
   "r": 1,
   "si": [
    "space",
    "Autre"
   ]
  },
  {
   "k": "constraints",
   "l": "Contraintes liées au bruit ou à la configuration de l’espace",
   "t": "a",
   "r": 1,
   "n": "Écris « aucune » s’il n’y en a pas."
  },
  {
   "k": "safety",
   "l": "Précautions de sécurité à prévoir",
   "t": "a",
   "r": 1
  },
  {
   "k": "workshop_title_2",
   "l": "Deuxième intervention : Intitulé de l’atelier",
   "t": "t",
   "r": 1,
   "logique": 1
  },
  {
   "k": "workshop_content_2",
   "l": "Deuxième intervention : Intention et description de l’atelier",
   "t": "a",
   "r": 1,
   "logique": 1
  },
  {
   "k": "workshop_steps_2",
   "l": "Deuxième intervention : Déroulement et principales étapes de l’atelier",
   "t": "a",
   "r": 1,
   "logique": 1
  },
  {
   "k": "public_2",
   "l": "Deuxième intervention : Public visé",
   "t": "t",
   "r": 1,
   "logique": 1
  },
  {
   "k": "prerequisites_2",
   "l": "Deuxième intervention : Éventuels prérequis",
   "t": "t",
   "r": 1,
   "n": "Écris « aucun » s’il n’y en a pas.",
   "logique": 1
  },
  {
   "k": "minimum_2",
   "l": "Deuxième intervention : Nombre minimum de participant·es",
   "t": "n",
   "r": 1,
   "logique": 1
  },
  {
   "k": "capacity_2",
   "l": "Deuxième intervention : Nombre maximum de participant·es",
   "t": "n",
   "r": 1,
   "logique": 1
  },
  {
   "k": "materiel_2",
   "l": "Deuxième intervention : Matériel nécessaire à la réalisation de l’atelier",
   "t": "a",
   "r": 1,
   "n": "Distingue ce que tu apportes et ce que tu demandes au festival.",
   "logique": 1
  },
  {
   "k": "technique_2",
   "l": "Deuxième intervention : Besoins techniques ou logistiques particuliers",
   "t": "a",
   "r": 1,
   "logique": 1
  },
  {
   "k": "space_2",
   "l": "Deuxième intervention : Type d’espace souhaité",
   "t": "chips",
   "r": 1,
   "n": "Plusieurs choix possibles.",
   "o": [
    "Intérieur",
    "Extérieur",
    "Calme",
    "Dégagé",
    "Autre"
   ],
   "logique": 1
  },
  {
   "k": "space_other_2",
   "l": "Deuxième intervention : Précise le type d’espace",
   "t": "t",
   "r": 1,
   "logique": 1
  },
  {
   "k": "constraints_2",
   "l": "Deuxième intervention : Contraintes liées au bruit ou à la configuration de l’espace",
   "t": "a",
   "r": 1,
   "n": "Écris « aucune » s’il n’y en a pas.",
   "logique": 1
  },
  {
   "k": "safety_2",
   "l": "Deuxième intervention : Précautions de sécurité à prévoir",
   "t": "a",
   "r": 1,
   "logique": 1
  },
  {
   "k": "motivation",
   "l": "Pourquoi souhaites-tu participer au festival et qu’as-tu envie d’y partager ou apporter ?",
   "t": "a"
  },
  {
   "k": "elec",
   "l": "As-tu besoin d’électricité ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "elec_devices",
   "l": "Quels appareils ?",
   "t": "a",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_power",
   "l": "Puissance totale : combien de W ou de kW ?",
   "n": "Additionne tes appareils, par exemple : bouilloire 2000 W, enceinte 300 W. En W ou en kW, pas en kWh.",
   "t": "n",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_unit",
   "l": "Unité de la puissance (W ou kW)",
   "t": "chips",
   "r": 1,
   "o": [
    "W",
    "kW"
   ],
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "invite",
   "l": "Viens-tu avec un invité ?",
   "t": "chips",
   "r": 1,
   "n": "Si tu es sélectionné·e, les coordonnées de ton invité te seront demandées dans le dossier final.",
   "o": [
    "Oui",
    "Non"
   ]
  }
 ],
 "Artisan": [
  {
   "k": "siret",
   "l": "Ton numéro de SIRET",
   "t": "t",
   "r": 1,
   "n": "14 chiffres.",
   "logique": 1
  },
  {
   "k": "siret_dispense",
   "l": "Si tu n’as pas de SIRET",
   "t": "cases",
   "o": [
    "Je n’ai pas de SIRET car mon activité n’est pas soumise à cette obligation."
   ]
  },
  {
   "k": "formula",
   "l": "Viens-tu seul·e ou à deux ?",
   "t": "chips",
   "r": 1,
   "n": "Forfait solo : 210 €, camping compris. Forfait duo : 280 €, camping de 5 nuits compris pour les deux personnes.",
   "o": [
    "Solo (1 personne)",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_last",
   "l": "Nom de la deuxième personne",
   "t": "t",
   "r": 1,
   "si": [
    "formula",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_first",
   "l": "Prénom de la deuxième personne",
   "t": "t",
   "r": 1,
   "si": [
    "formula",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_email",
   "l": "Email de la deuxième personne",
   "t": "t",
   "si": [
    "formula",
    "Duo (2 personnes)"
   ],
   "logique": 1
  },
  {
   "k": "second_phone",
   "l": "Téléphone de la deuxième personne",
   "t": "t",
   "si": [
    "formula",
    "Duo (2 personnes)"
   ],
   "logique": 1
  },
  {
   "k": "brand_presentation",
   "l": "Présentation détaillée de l’artisan, de sa marque et de sa démarche créative",
   "t": "a",
   "r": 1
  },
  {
   "k": "sells",
   "l": "Produits proposés",
   "t": "a",
   "r": 1
  },
  {
   "k": "category",
   "l": "Catégorie de créations ou de produits vendus",
   "t": "t",
   "r": 1,
   "n": "Par exemple : bijoux, textile, céramique. Texte libre pour le moment."
  },
  {
   "k": "designed",
   "l": "Les créations sont-elles conçues par toi ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "designed_detail",
   "l": "Précisions sur la conception",
   "t": "t"
  },
  {
   "k": "made",
   "l": "Les créations sont-elles fabriquées par toi ou par des artisans ou ateliers partenaires ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Par moi",
    "Par des artisans ou ateliers partenaires",
    "Par moi et par des partenaires"
   ]
  },
  {
   "k": "made_detail",
   "l": "Qui sont les partenaires, et quel est ton rôle dans la conception ?",
   "t": "a",
   "r": 1,
   "si": [
    "made",
    [
     "Par des artisans ou ateliers partenaires",
     "Par moi et par des partenaires"
    ]
   ]
  },
  {
   "k": "width",
   "l": "Longueur souhaitée du stand, tente ou barnum compris (en mètres)",
   "t": "n",
   "r": 1
  },
  {
   "k": "depth",
   "l": "Profondeur souhaitée du stand, tente ou barnum compris (en mètres)",
   "t": "n",
   "r": 1
  },
  {
   "k": "elec",
   "l": "As-tu besoin d’électricité ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "elec_devices",
   "l": "Quels appareils ?",
   "t": "a",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_power",
   "l": "Puissance totale : combien de W ou de kW ?",
   "n": "Additionne tes appareils, par exemple : bouilloire 2000 W, enceinte 300 W. En W ou en kW, pas en kWh.",
   "t": "n",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_unit",
   "l": "Unité de la puissance (W ou kW)",
   "t": "chips",
   "r": 1,
   "o": [
    "W",
    "kW"
   ],
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "mobility",
   "l": "Contraintes d’accessibilité ou de mobilité à signaler pour l’installation",
   "t": "a",
   "n": "Facultatif. Ce que tu écris ici sert uniquement à préparer ton installation."
  },
  {
   "k": "motivation",
   "l": "Pourquoi souhaites-tu participer au festival et qu’as-tu envie d’y partager ou apporter ?",
   "t": "a"
  }
 ],
 "Bien-être": [
  {
   "k": "siret",
   "l": "Ton numéro de SIRET",
   "t": "t",
   "r": 1,
   "n": "14 chiffres.",
   "logique": 1
  },
  {
   "k": "siret_sans",
   "l": "Je n’ai pas de SIRET",
   "t": "chips",
   "n": "Réponds « Oui » seulement si ton activité n’est pas soumise à cette obligation.",
   "o": [
    "Non",
    "Oui"
   ]
  },
  {
   "k": "siret_dispense",
   "l": "Explique pourquoi tu n’as pas de SIRET",
   "t": "a",
   "r": 1,
   "n": "Une phrase suffit : ton statut, ou pourquoi ton activité n’est pas concernée.",
   "si": [
    "siret_sans",
    "Oui"
   ]
  },
  {
   "k": "formula",
   "l": "Viens-tu seul·e ou à deux ?",
   "t": "chips",
   "r": 1,
   "n": "Forfait solo : 210 €. Forfait duo : 280 €, camping de 5 nuits compris pour les deux personnes.",
   "o": [
    "Solo (1 personne)",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_last",
   "l": "Nom de la deuxième personne",
   "t": "t",
   "r": 1,
   "si": [
    "formula",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_first",
   "l": "Prénom de la deuxième personne",
   "t": "t",
   "r": 1,
   "si": [
    "formula",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_email",
   "l": "Email de la deuxième personne",
   "t": "t",
   "si": [
    "formula",
    "Duo (2 personnes)"
   ],
   "logique": 1
  },
  {
   "k": "second_phone",
   "l": "Téléphone de la deuxième personne",
   "t": "t",
   "si": [
    "formula",
    "Duo (2 personnes)"
   ],
   "logique": 1
  },
  {
   "k": "bio",
   "l": "Mini-biographie : présentation de la personne et de son approche",
   "t": "a",
   "r": 1,
   "n": "3 lignes au maximum."
  },
  {
   "k": "care_count",
   "l": "Combien de soins ou de massages proposes-tu ?",
   "t": "chips",
   "r": 1,
   "n": "3 au maximum.",
   "o": [
    "1",
    "2",
    "3"
   ]
  },
  {
   "k": "care1_title",
   "l": "Soin ou massage 1 : intitulé",
   "t": "t",
   "r": 1
  },
  {
   "k": "care1_desc",
   "l": "Soin ou massage 1 : courte description",
   "t": "a",
   "r": 1
  },
  {
   "k": "care2_title",
   "l": "Soin ou massage 2 : intitulé",
   "t": "t",
   "r": 1,
   "si": [
    "care_count",
    [
     "2",
     "3"
    ]
   ]
  },
  {
   "k": "care2_desc",
   "l": "Soin ou massage 2 : courte description",
   "t": "a",
   "r": 1,
   "si": [
    "care_count",
    [
     "2",
     "3"
    ]
   ]
  },
  {
   "k": "care3_title",
   "l": "Soin ou massage 3 : intitulé",
   "t": "t",
   "r": 1,
   "si": [
    "care_count",
    "3"
   ]
  },
  {
   "k": "care3_desc",
   "l": "Soin ou massage 3 : courte description",
   "t": "a",
   "r": 1,
   "si": [
    "care_count",
    "3"
   ]
  },
  {
   "k": "structure",
   "l": "Type, forme et format de la structure envisagée",
   "t": "t",
   "r": 1
  },
  {
   "k": "length",
   "l": "Longueur de l’installation (en mètres)",
   "t": "n",
   "r": 1
  },
  {
   "k": "depth",
   "l": "Profondeur de l’installation (en mètres)",
   "t": "n",
   "r": 1
  },
  {
   "k": "height",
   "l": "Hauteur de l’installation, si nécessaire (en mètres)",
   "t": "n"
  },
  {
   "k": "elec",
   "l": "As-tu besoin d’électricité ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "elec_devices",
   "l": "Quels appareils ?",
   "t": "a",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_power",
   "l": "Puissance totale : combien de W ou de kW ?",
   "n": "Additionne tes appareils, par exemple : bouilloire 2000 W, enceinte 300 W. En W ou en kW, pas en kWh.",
   "t": "n",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_unit",
   "l": "Unité de la puissance (W ou kW)",
   "t": "chips",
   "r": 1,
   "o": [
    "W",
    "kW"
   ],
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "motivation",
   "l": "Pourquoi souhaites-tu participer au festival et qu’as-tu envie d’y partager ou apporter ?",
   "t": "a"
  }
 ],
 "Restauration": [
  {
   "k": "siret",
   "l": "Ton numéro de SIRET",
   "t": "t",
   "r": 1,
   "n": "14 chiffres.",
   "logique": 1
  },
  {
   "k": "siret_sans",
   "l": "Je n’ai pas de SIRET",
   "t": "chips",
   "n": "Réponds « Oui » seulement si ton activité n’est pas soumise à cette obligation.",
   "o": [
    "Non",
    "Oui"
   ]
  },
  {
   "k": "siret_dispense",
   "l": "Explique pourquoi tu n’as pas de SIRET",
   "t": "a",
   "r": 1,
   "n": "Une phrase suffit : ton statut, ou pourquoi ton activité n’est pas concernée.",
   "si": [
    "siret_sans",
    "Oui"
   ]
  },
  {
   "k": "food_type",
   "l": "Catégorie de ton food truck",
   "t": "chips",
   "r": 1,
   "n": "Forfait pour deux personnes, 5 jours de festival : 550 € (5 nuits de camping incluses) pour un food truck repas, 450 € (5 nuits de camping incluses) pour un food truck desserts et glaces.",
   "o": [
    "Food truck repas",
    "Food truck desserts et glaces"
   ]
  },
  {
   "k": "second_last",
   "l": "Nom de la deuxième personne",
   "t": "t",
   "r": 1
  },
  {
   "k": "second_first",
   "l": "Prénom de la deuxième personne",
   "t": "t",
   "r": 1
  },
  {
   "k": "second_email",
   "l": "Email de la deuxième personne",
   "t": "t",
   "r": 1,
   "logique": 1
  },
  {
   "k": "second_phone",
   "l": "Téléphone de la deuxième personne",
   "t": "t",
   "r": 1,
   "logique": 1
  },
  {
   "k": "offer",
   "l": "Nom de l’activité et ce que tu proposes à manger",
   "t": "t",
   "r": 1
  },
  {
   "k": "menu",
   "l": "Menus, produits et prix envisagés",
   "t": "a",
   "r": 1,
   "n": "Tu peux aussi joindre ta carte avec les photos."
  },
  {
   "k": "plats",
   "l": "Combien de plats différents proposes-tu et quels prix pour chacun ?",
   "t": "a",
   "r": 1
  },
  {
   "k": "origine",
   "l": "D’où viennent tes ingrédients, sont-ils bio, locaux ? Merci de décrire ici ta démarche.",
   "t": "a",
   "r": 1
  },
  {
   "k": "maison",
   "l": "Est-ce que tout est fait maison ?",
   "t": "a",
   "r": 1
  },
  {
   "k": "diet",
   "l": "Options alimentaires",
   "t": "chips",
   "r": 1,
   "n": "Le végétarien est un critère de sélection. Le sans gluten est apprécié.",
   "o": [
    "Végétarien",
    "Vegan",
    "Sans gluten"
   ]
  },
  {
   "k": "install",
   "l": "Installation",
   "t": "chips",
   "r": 1,
   "o": [
    "Food truck",
    "Stand",
    "Autre"
   ]
  },
  {
   "k": "footprint",
   "l": "Emprise totale, véhicule et espace de travail compris (en mètres)",
   "t": "t",
   "r": 1
  },
  {
   "k": "team",
   "l": "Nombre de personnes dans l’équipe",
   "t": "n",
   "r": 1
  },
  {
   "k": "elec",
   "l": "As-tu besoin d’électricité ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "elec_devices",
   "l": "Quels appareils, et leur puissance en watts si tu la connais ?",
   "t": "a",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_kw",
   "l": "Puissance électrique totale nécessaire (en kW)",
   "t": "n",
   "n": "Additionne la puissance de tes appareils, indiquée en W sur leur étiquette : 1 000 W = 1 kW. Si tu ne la connais pas, laisse vide.",
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "water",
   "l": "As-tu besoin d’un accès à l’eau ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "water_details",
   "l": "Précise ton besoin en eau",
   "t": "a",
   "r": 1,
   "si": [
    "water",
    "Oui"
   ]
  },
  {
   "k": "gas",
   "l": "Utilises-tu du gaz ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "gas_details",
   "l": "Précise ton installation au gaz",
   "t": "a",
   "r": 1,
   "si": [
    "gas",
    "Oui"
   ]
  },
  {
   "k": "cold_waste",
   "l": "Besoins pour le froid, les eaux usées et les déchets",
   "t": "a",
   "r": 1,
   "n": "Écris « Aucun » si besoin."
  }
 ],
 "Services": [
  {
   "k": "siret",
   "l": "Ton numéro de SIRET",
   "t": "t",
   "r": 1,
   "n": "14 chiffres.",
   "logique": 1
  },
  {
   "k": "siret_sans",
   "l": "Je n’ai pas de SIRET",
   "t": "chips",
   "n": "Réponds « Oui » seulement si ton activité n’est pas soumise à cette obligation.",
   "o": [
    "Non",
    "Oui"
   ]
  },
  {
   "k": "siret_dispense",
   "l": "Explique pourquoi tu n’as pas de SIRET",
   "t": "a",
   "r": 1,
   "n": "Une phrase suffit : ton statut, ou pourquoi ton activité n’est pas concernée.",
   "si": [
    "siret_sans",
    "Oui"
   ]
  },
  {
   "k": "formula",
   "l": "Viens-tu seul·e ou à deux ?",
   "t": "chips",
   "r": 1,
   "n": "Forfait solo : 210 €, camping de 5 nuits compris pour une personne. Forfait duo : 280 €, camping de 5 nuits compris pour les deux personnes.",
   "o": [
    "Solo (1 personne)",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_last",
   "l": "Nom de la deuxième personne",
   "t": "t",
   "r": 1,
   "si": [
    "formula",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_first",
   "l": "Prénom de la deuxième personne",
   "t": "t",
   "r": 1,
   "si": [
    "formula",
    "Duo (2 personnes)"
   ]
  },
  {
   "k": "second_email",
   "l": "Email de la deuxième personne",
   "t": "t",
   "si": [
    "formula",
    "Duo (2 personnes)"
   ],
   "logique": 1
  },
  {
   "k": "second_phone",
   "l": "Téléphone de la deuxième personne",
   "t": "t",
   "si": [
    "formula",
    "Duo (2 personnes)"
   ],
   "logique": 1
  },
  {
   "k": "bio",
   "l": "Mini-biographie",
   "t": "a",
   "r": 1
  },
  {
   "k": "activity_desc",
   "l": "Mini-description de l’activité et des prestations proposées",
   "t": "a",
   "r": 1,
   "n": "Une prestation ou une expérience créative, artistique, esthétique ou symbolique."
  },
  {
   "k": "sells_also",
   "l": "Proposes-tu des créations à la vente en complément ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "creations",
   "l": "Description des créations proposées à la vente",
   "t": "a",
   "r": 1,
   "n": "Uniquement des créations artisanales ou des produits faits maison.",
   "si": [
    "sells_also",
    "Oui"
   ]
  },
  {
   "k": "installation",
   "l": "Dimensions, structure, besoins techniques et contraintes",
   "t": "a",
   "n": "Facultatif pour le moment : décris ce que tu sais déjà de ton installation."
  },
  {
   "k": "elec",
   "l": "As-tu besoin d’électricité ?",
   "t": "chips",
   "r": 1,
   "o": [
    "Oui",
    "Non"
   ]
  },
  {
   "k": "elec_devices",
   "l": "Quels appareils ?",
   "t": "a",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_power",
   "l": "Puissance totale : combien de W ou de kW ?",
   "n": "Additionne tes appareils, par exemple : bouilloire 2000 W, enceinte 300 W. En W ou en kW, pas en kWh.",
   "t": "n",
   "r": 1,
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "elec_unit",
   "l": "Unité de la puissance (W ou kW)",
   "t": "chips",
   "r": 1,
   "o": [
    "W",
    "kW"
   ],
   "si": [
    "elec",
    "Oui"
   ]
  },
  {
   "k": "motivation",
   "l": "Pourquoi souhaites-tu participer au festival et qu’as-tu envie d’y partager ou apporter ?",
   "t": "a"
  }
 ],
 "Autre": [
  {
   "k": "siret",
   "l": "Ton numéro de SIRET",
   "t": "t",
   "r": 1,
   "n": "14 chiffres.",
   "logique": 1
  },
  {
   "k": "siret_sans",
   "l": "Je n’ai pas de SIRET",
   "t": "chips",
   "n": "Réponds « Oui » seulement si ton activité n’est pas soumise à cette obligation.",
   "o": [
    "Non",
    "Oui"
   ]
  },
  {
   "k": "siret_dispense",
   "l": "Explique pourquoi tu n’as pas de SIRET",
   "t": "a",
   "r": 1,
   "n": "Une phrase suffit : ton statut, ou pourquoi ton activité n’est pas concernée.",
   "si": [
    "siret_sans",
    "Oui"
   ]
  },
  {
   "k": "other_what",
   "l": "Dis-nous ce que tu proposes et ce dont tu as besoin",
   "t": "a",
   "r": 1
  }
 ]
};
