// Les questions écrites pour les pages de thème du site.
//
// Elles ne sont NI dans le jeu NI dans les packs, et un test le vérifie : une
// page de référencement qui recopierait la banque la dévoilerait à ceux qui
// vont y jouer. Ici, on donne la réponse avec la question : ceux qui arrivent
// par « question vrai ou faux avec réponse » veulent des questions à poser tout
// de suite, pas une démonstration.
//
// Chaque entrée : [question, réponse, explication].
//
// Les thèmes servis en premier ont été choisis sur les chiffres de la Search
// Console de décembre 2026 : ceux qui apparaissaient déjà, et pas trop loin.

export const QUESTIONS_DU_SITE = {
  fake: {
    // Le titre reprend la recherche réelle ; {n} est le nombre de questions.
    titre: 'Vrai ou faux : {n} questions avec réponses, à poser entre amis',
    accroche: '{n} questions vrai ou faux avec leurs réponses, des plus faciles aux plus surprenantes.',
    conseil: 'Pour y jouer à voix haute : une personne lit l’affirmation, tout le monde lève la main en même temps pour « vrai », et celui qui se trompe explique pourquoi il en était si sûr. C’est là que c’est drôle.',
    parties: [
      ['Vrai ou faux facile', [
        ['Les araignées sont des insectes.', 'Faux', 'Un insecte a six pattes. L’araignée en a huit : c’est un arachnide, comme le scorpion.'],
        ['Le requin est un poisson.', 'Vrai', 'Contrairement au dauphin et à la baleine, qui sont des mammifères.'],
        ['Le Soleil est une étoile.', 'Vrai', 'Une étoile assez ordinaire, simplement beaucoup plus proche que les autres.'],
        ['Rio de Janeiro est la capitale du Brésil.', 'Faux', 'C’est Brasilia, depuis 1960. Rio l’était avant.'],
        ['Les pingouins vivent au pôle Sud.', 'Faux', 'Au Sud, ce sont des manchots. Les pingouins vivent dans l’hémisphère Nord, et eux savent voler.'],
        ['Une année compte exactement cinquante-deux semaines.', 'Faux', 'Cinquante-deux semaines et un jour, ou deux les années bissextiles. C’est pour ça que votre anniversaire change de jour.'],
        ['Le diamant est fait de carbone.', 'Vrai', 'Comme la mine d’un crayon. Seul l’arrangement des atomes change, et le prix.'],
        ['La cacahuète est une noix.', 'Faux', 'C’est une légumineuse, cousine du pois et du haricot. Elle pousse sous terre.'],
      ]],
      ['Vrai ou faux sur les animaux', [
        ['Chez l’hippocampe, c’est le mâle qui porte les petits.', 'Vrai', 'La femelle dépose ses œufs dans sa poche, et il s’occupe du reste.'],
        ['Les crottes du wombat ont la forme de cubes.', 'Vrai', 'C’est le seul animal connu à y parvenir. L’avantage : elles ne roulent pas.'],
        ['Les flamants roses naissent roses.', 'Faux', 'Ils naissent gris. La couleur vient de ce qu’ils mangent.'],
        ['L’autruche met la tête dans le sable quand elle a peur.', 'Faux', 'Elle s’enfuit, et très vite. La légende vient sans doute de ce qu’elle baisse la tête pour retourner ses œufs.'],
        ['Les vaches ont quatre estomacs.', 'Faux', 'Un seul, mais divisé en quatre compartiments.'],
        ['Il arrive aux loutres de mer de dormir en se tenant la patte.', 'Vrai', 'Pour ne pas s’éloigner l’une de l’autre en flottant. Vous pouvez dire « oh ».'],
        ['Le cœur de la crevette se trouve dans sa tête.', 'Vrai', 'Du moins dans la partie avant de sa carapace, où tête et thorax ne font qu’un.'],
        ['Les ours polaires ont la peau blanche.', 'Faux', 'Leur peau est noire. Leurs poils sont transparents et paraissent blancs.'],
      ]],
      ['Vrai ou faux sur le corps et la science', [
        ['Le sang est bleu tant qu’il est dans les veines.', 'Faux', 'Il est toujours rouge, plus ou moins sombre. C’est la peau qui donne cette impression.'],
        ['Faire craquer ses doigts donne de l’arthrose.', 'Faux', 'Les études n’ont pas trouvé de lien. Ça agace seulement les voisins.'],
        ['Le cerveau ne ressent pas la douleur.', 'Vrai', 'Il traite celle de tout le corps, mais n’a pas de récepteurs pour la sienne.'],
        ['L’être humain n’a que cinq sens.', 'Faux', 'L’équilibre ou la perception de la température, par exemple, s’ajoutent aux cinq qu’on apprend à l’école.'],
        ['L’eau bout à cent degrés partout sur Terre.', 'Faux', 'Plus on monte, plus elle bout tôt : autour de soixante-dix degrés au sommet de l’Everest.'],
        ['Un éclair est plus chaud que la surface du Soleil.', 'Vrai', 'Environ cinq fois plus, pendant une fraction de seconde.'],
        ['Vénus est plus chaude que Mercure.', 'Vrai', 'Mercure est pourtant plus près du Soleil, mais l’atmosphère de Vénus retient la chaleur.'],
        ['Un gros nuage peut peser plusieurs centaines de tonnes.', 'Vrai', 'Toute cette eau est répartie en gouttelettes si fines qu’elle reste en l’air.'],
      ]],
      ['Vrai ou faux sur l’histoire et le monde', [
        ['La guerre la plus courte de l’Histoire a duré moins d’une heure.', 'Vrai', 'Entre le Royaume-Uni et Zanzibar, en 1896 : une quarantaine de minutes.'],
        ['La Russie et les États-Unis sont à moins de cinq kilomètres l’un de l’autre.', 'Vrai', 'Entre les deux îles Diomède, dans le détroit de Béring.'],
        ['Au Moyen Âge, les savants croyaient que la Terre était plate.', 'Faux', 'Sa rondeur était connue depuis l’Antiquité. L’idée reçue date surtout du XIXe siècle.'],
        ['On enseignait déjà à Oxford avant la fondation de la capitale des Aztèques.', 'Vrai', 'Dès la fin du XIe siècle à Oxford, vers 1325 pour Tenochtitlan.'],
        ['Le drapeau du Népal est rectangulaire.', 'Faux', 'C’est le seul drapeau national qui ne le soit pas : deux triangles superposés.'],
        ['La Chine n’utilise qu’un seul fuseau horaire.', 'Vrai', 'Malgré ses cinq mille kilomètres de large. À l’ouest, le soleil peut se lever à dix heures en hiver.'],
        ['L’animal national de l’Écosse est la licorne.', 'Vrai', 'Elle figure sur ses armoiries depuis des siècles.'],
        ['Le croissant a été inventé en France.', 'Faux', 'Son ancêtre vient de Vienne, en Autriche. La pâte feuilletée, elle, est bien française.'],
      ]],
      ['Vrai ou faux insolite', [
        ['Le ketchup a été vendu comme médicament.', 'Vrai', 'Aux États-Unis, dans les années 1830, sous forme de pilules à la tomate.'],
        ['Un dentiste a participé à l’invention de la barbe à papa.', 'Vrai', 'William Morrison, en 1897. Il préparait sans doute l’avenir de son cabinet.'],
        ['Une partie des cendres de l’inventeur du tube Pringles repose dans un tube Pringles.', 'Vrai', 'C’était son souhait. Ses enfants se sont arrêtés au magasin en chemin.'],
        ['En Suisse, on ne peut pas avoir un seul cochon d’Inde.', 'Vrai', 'La loi considère l’animal comme sociable : il lui faut de la compagnie.'],
        ['La boîte noire d’un avion est noire.', 'Faux', 'Elle est orange vif, pour qu’on la retrouve plus facilement.'],
        ['Le Scrabble a toujours porté ce nom.', 'Faux', 'Son inventeur l’avait d’abord appelé Lexiko, puis Criss-Crosswords.'],
        ['Les cotons-tiges sont faits pour nettoyer l’intérieur des oreilles.', 'Faux', 'Les fabricants eux-mêmes le déconseillent. Tout le monde le fait quand même.'],
        ['Il existe un championnat du monde de porter d’épouse.', 'Vrai', 'En Finlande, tous les ans. Le vainqueur gagne le poids de sa partenaire en bière.'],
      ]],
    ],
  },

  annees2000: {
    titre: 'Quiz années 2000 : {n} questions avec réponses',
    accroche: '{n} questions sur les années 2000 avec leurs réponses : musique, télé, téléphones et grands moments.',
    conseil: 'Le bon usage : mettez dans la même équipe quelqu’un né avant 1990 et quelqu’un né après 2000. L’un connaît les réponses, l’autre découvre que tout ça a vraiment existé.',
    parties: [
      ['Musique des années 2000', [
        ['Qui chantait « Ces soirées-là » en 2000 ?', 'Yannick', 'Sur l’air de « Cette année-là » de Claude François, lui-même repris d’une chanson américaine.'],
        ['Quelle chanteuse a débuté en 2000 avec « Moi… Lolita » ?', 'Alizée', 'Une chanson écrite par Mylène Farmer et composée par Laurent Boutonnat.'],
        ['Quel groupe espagnol a fait danser l’été 2002 avec « The Ketchup Song » ?', 'Las Ketchup', 'Trois sœurs de Cordoue. Vos mains se souviennent encore de la chorégraphie.'],
        ['Qui chantait « Femme Like U » en 2004 ?', 'K-Maro', 'Un rappeur de Montréal, resté à jamais associé à ce refrain.'],
        ['Quelle grenouille à moto est passée d’une sonnerie de téléphone aux hit-parades en 2005 ?', 'Crazy Frog', 'Sur l’air du « Flic de Beverly Hills ». Personne n’a demandé la suite, on l’a eue quand même.'],
        ['Qui chantait « Hips Don’t Lie » en 2006 ?', 'Shakira', 'Avec Wyclef Jean.'],
        ['Quel groupe parodique de Michaël Youn chantait « Fous ta cagoule » ?', 'Fatal Bazooka', 'Un conseil de saison, sorti en 2006.'],
      ]],
      ['Télé et séries des années 2000', [
        ['Quelle série de M6 raconte depuis 2005 les ennuis du roi Arthur ?', 'Kaamelott', 'D’Alexandre Astier. On en sort une réplique par repas, au minimum.'],
        ['Quelle série courte réunissait Jean Dujardin et Alexandra Lamy ?', 'Un gars, une fille', 'Chouchou et Loulou, sur France 2, jusqu’en 2003.'],
        ['Dans quelle série les voisines habitent-elles Wisteria Lane ?', 'Desperate Housewives', 'Le quartier le plus fleuri et le plus dangereux de la télévision.'],
        ['Dans quelle série un homme se fait-il tatouer les plans d’une prison pour en faire évader son frère ?', 'Prison Break', 'Lancée en 2005. Le tatouage demandait des heures de maquillage.'],
        ['Quelle série met en scène un médecin génial, boiteux et odieux ?', 'Dr House', 'Son diagnostic favori : ce n’est jamais un lupus.'],
        ['Quel acteur joue Jack Sparrow dans « Pirates des Caraïbes » ?', 'Johnny Depp', 'Le premier film est sorti en 2003. Il s’est inspiré du guitariste Keith Richards.'],
      ]],
      ['Téléphones, Internet et jeux', [
        ['Quel téléphone à clapet ultrafin de Motorola tout le monde voulait-il vers 2005 ?', 'Le Razr', 'On raccrochait en le claquant, et aucun écran tactile n’a jamais remplacé ce plaisir.'],
        ['Quel logiciel de téléchargement avait un âne ou un mulet pour emblème ?', 'eMule', 'Trois jours d’attente pour un film, et ce n’était pas toujours le bon.'],
        ['Quel lapin connecté français remuait les oreilles pour donner la météo ?', 'Nabaztag', 'Sorti en 2005. Son nom veut dire « lièvre » en arménien.'],
        ['Dans quel jeu en ligne de 2004 croise-t-on des orcs, des elfes et des amis qui ne dorment plus ?', 'World of Warcraft', 'Il a dépassé les dix millions d’abonnés à la fin de la décennie.'],
        ['Comment appelait-on la peur d’une panne mondiale des ordinateurs au 1er janvier 2000 ?', 'Le bug de l’an 2000', 'On avait craint le pire ; il ne s’est presque rien passé.'],
      ]],
      ['Sport et grands moments', [
        ['Quel joueur italien a reçu le coup de tête de Zidane en finale de la Coupe du monde 2006 ?', 'Marco Materazzi', 'L’image du siècle, que tout le monde a vue et que personne ne voulait voir.'],
        ['Quelle planète a perdu son titre de planète en 2006 ?', 'Pluton', 'Devenue « planète naine ». Certains ne s’en sont jamais remis.'],
        ['Quelle ville a accueilli les Jeux olympiques d’été de 2008 ?', 'Pékin', 'La cérémonie a commencé le 8 août 2008, soit le 08/08/08.'],
        ['Quel avion supersonique a effectué son dernier vol en 2003 ?', 'Le Concorde', 'Paris-New York en trois heures et demie, à deux fois la vitesse du son.'],
      ]],
    ],
  },

  telerealite: {
    titre: 'Quiz télé-réalité : {n} questions avec réponses',
    accroche: '{n} questions de télé-réalité avec leurs réponses, du Loft à la Star Academy.',
    conseil: 'La règle qui change tout : celui qui répond doit aussi avouer s’il regardait l’émission. Les « jamais, mais ma sœur, oui » comptent comme des aveux.',
    parties: [
      ['Les débuts de la télé-réalité', [
        ['Qui a remporté la première saison de « Loft Story » avec Christophe ?', 'Loana', 'En 2001. Une piscine est restée dans toutes les mémoires.'],
        ['Quel mensonge cachait « Greg le millionnaire » en 2003 ?', 'Il n’était pas millionnaire', 'Les candidates l’ont appris à la toute fin, devant des millions de téléspectateurs.'],
        ['Quelle émission envoyait des couples sur une plage pour tester leur fidélité ?', 'L’Île de la tentation', 'Diffusée sur TF1 à partir de 2002. Peu de couples repartaient bronzés ET réconciliés.'],
        ['Quelle émission de 2004 envoyait des célébrités s’occuper de vaches et de cochons ?', 'La Ferme Célébrités', 'Sur TF1. Les animaux ont été irréprochables.'],
      ]],
      ['Star Academy, Nouvelle Star et compagnie', [
        ['Dans quelle ville se trouvait le château de la « Star Academy » ?', 'Dammarie-les-Lys', 'En Seine-et-Marne, près de Melun.'],
        ['Qui a gagné la deuxième saison de la « Star Academy » en France ?', 'Nolwenn Leroy', 'En 2002. Elle a ensuite vendu plus d’un million d’exemplaires de son album « Bretonne ».'],
        ['Quel chanteur a remporté la « Star Academy » en 2004 et ému toute la France ?', 'Grégory Lemarchal', 'Atteint de mucoviscidose. L’association qui porte son nom continue de lutter contre la maladie.'],
        ['Quel gagnant de la « Nouvelle Star » s’accompagnait au ukulélé, une barrette dans les cheveux ?', 'Julien Doré', 'En 2007. Sa reprise de « Moi… Lolita » a retourné le jury.'],
        ['Qui a gagné la « Nouvelle Star » en 2006 ?', 'Christophe Willem', 'Surnommé « la Tortue » par le jury.'],
      ]],
      ['Aventure, amour et cuisine', [
        ['Qui présente « Koh-Lanta » ?', 'Denis Brogniart', 'Son « Ah ! » est devenu une image culte d’Internet.'],
        ['Dans « Koh-Lanta », comment la sentence du conseil est-elle qualifiée ?', 'Irrévocable', 'À dire en éteignant une bougie, pour tout son effet.'],
        ['Qui présente « L’amour est dans le pré » depuis 2010 ?', 'Karine Le Marchand', 'Des dizaines de mariages et de bébés sont nés de l’émission.'],
        ['Que remet « le Bachelor » aux candidates qu’il souhaite garder ?', 'Une rose', 'Il y en a toujours une de moins que de candidates. C’est tout le principe.'],
        ['Quel chef vient au secours des restaurants en difficulté dans « Cauchemar en cuisine » ?', 'Philippe Etchebest', 'La première chose qu’il ouvre est toujours le réfrigérateur. Il ne devrait pas.'],
        ['Dans « Un dîner presque parfait », qui note les repas ?', 'Les autres candidats', 'Chacun reçoit à son tour. Le sourire à table et la note en voiture racontaient deux histoires.'],
      ]],
      ['Répliques cultes', [
        ['De quel produit manquait la fille imaginaire de Nabilla dans « Allô, non mais allô quoi » ?', 'De shampoing', 'En 2013, dans « Les Anges de la téléréalité ». La phrase a fait le tour du monde.'],
        ['Dans « Secret Story », qui dit « C’est tout… pour le moment » ?', 'La Voix', 'Celle qui convoquait les habitants et savait tout avant eux.'],
      ]],
    ],
  },

  crimes: {
    titre: 'Quiz serial killers et true crime : {n} questions avec réponses',
    accroche: '{n} questions sur les affaires criminelles, la police scientifique et le true crime, avec leurs réponses.',
    conseil: 'Ces affaires ont fait de vraies victimes. Ici, on parle d’enquêtes, d’histoire et de fiction, sans détails sordides.',
    parties: [
      ['Grandes affaires criminelles', [
        ['Dans quel quartier de Londres sévissait Jack l’Éventreur ?', 'Whitechapel', 'En 1888. L’affaire n’a jamais été résolue.'],
        ['Quel criminel français était surnommé « le Barbe-Bleue de Gambais » ?', 'Henri Désiré Landru', 'Il recrutait ses victimes par petites annonces matrimoniales, pendant la Première Guerre mondiale.'],
        ['Quel tueur californien signait ses lettres codées d’un cercle barré d’une croix ?', 'Le tueur du Zodiaque', 'Il n’a jamais été identifié. L’un de ses messages n’a été déchiffré qu’en 2020.'],
        ['Sous quel surnom connaît-on David Berkowitz, arrêté à New York en 1977 ?', 'Le Fils de Sam', 'Une contravention de stationnement a mis les enquêteurs sur sa piste.'],
        ['Dans quel département se trouve « l’Auberge rouge » de Peyrebeille ?', 'L’Ardèche', 'Ses aubergistes ont été exécutés en 1833. Les historiens discutent encore de leur culpabilité.'],
      ]],
      ['Police scientifique et enquêtes', [
        ['Quel Français a inventé la fiche signalétique avec photo de face et de profil ?', 'Alphonse Bertillon', 'À la préfecture de police de Paris, à la fin du XIXe siècle.'],
        ['Dans quelle ville est né le premier laboratoire de police scientifique, en 1910 ?', 'Lyon', 'Fondé par Edmond Locard, à qui l’on doit le principe : « tout contact laisse une trace ».'],
        ['Comment appelle-t-on en anglais une vieille affaire jamais résolue ?', 'Un cold case', 'La France a depuis 2022 un pôle judiciaire qui leur est consacré, à Nanterre.'],
        ['Pour quel délit Al Capone a-t-il fini en prison ?', 'La fraude fiscale', 'Condamné en 1931. Il avait échappé à tout, sauf aux impôts.'],
      ]],
      ['Casses et cavales', [
        ['Quel couple de braqueurs américains est mort dans une embuscade en 1934 ?', 'Bonnie et Clyde', 'Bonnie Parker et Clyde Barrow, en Louisiane.'],
        ['Dans quelle ville a eu lieu en 1976 le casse signé « sans armes, ni haine, ni violence » ?', 'Nice', 'Albert Spaggiari et ses complices étaient passés par les égouts.'],
        ['Qu’ont attaqué des malfaiteurs britanniques, en août 1963, entre Glasgow et Londres ?', 'Un train postal', 'Plus de deux millions et demi de livres. Ronald Biggs a passé des décennies en cavale.'],
      ]],
      ['Le crime en séries, films et livres', [
        ['Quelle série suit deux agents du FBI qui interrogent des tueurs en série ?', 'Mindhunter', 'Produite par David Fincher, d’après le livre d’un véritable agent.'],
        ['Dans quel film de 1991 une jeune agente demande-t-elle l’aide d’Hannibal Lecter ?', 'Le Silence des agneaux', 'Anthony Hopkins a reçu l’Oscar pour un peu plus d’un quart d’heure à l’écran.'],
        ['Qui a écrit « De sang-froid », récit d’un quadruple meurtre au Kansas ?', 'Truman Capote', 'Publié en 1966. On le considère souvent comme l’acte de naissance du true crime moderne.'],
        ['Quel détective de fiction habite au 221B Baker Street ?', 'Sherlock Holmes', 'L’adresse n’existait pas à l’époque. Elle reçoit aujourd’hui du courrier.'],
      ]],
    ],
  },
};

/** Le nombre de questions écrites pour la page d'un thème. */
export const compterDuSite = (contenu) => contenu.parties.reduce((n, [, liste]) => n + liste.length, 0);
