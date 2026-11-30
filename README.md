# 🐺 Bot WhatsApp — Loup-Garou

Bot autonome (Baileys), exécuté dans **Docker** et déployé par CI/CD. Préfixe par défaut : `/`.

## Rôles

| Rôle | Pouvoir |
|---|---|
| 🐺 Loup-Garou | choisit une victime chaque nuit avec ses complices |
| 🧙‍♀️ Sorcière | 1 potion de vie + 1 potion de mort (une seule potion par nuit) |
| 🏹 Chasseur | à sa mort (nuit ou vote), il tire une dernière balle **en public** |
| 🔮 Voyante bavarde | découvre un rôle chaque nuit… et **le village l'apprend** (sans son nom) |
| 🛡️ Garde | protège un joueur chaque nuit (pas deux fois de suite le même) |
| 👻 Nécromancien *(dès 8 joueurs)* | rejoint chaque nuit le groupe des morts pour les interroger |
| 🎩 Mentaliste *(dès 10 joueurs)* | reçoit en privé des prémonitions vagues pendant le vote |
| 🧑‍🌾 Simple villageois | aucun pouvoir, sa voix compte |

Composition **tirée au sort à chaque partie** (**6 à 20 joueurs**, `MAX_PLAYERS` dans `src/config.js`). Composition type : 4 rôles spéciaux + 1 loup tous les 3 joueurs (Nécromancien dès 8, Mentaliste dès 10), le reste en villageois — voir « L'aléatoire » ci-dessous pour les variantes. À 20 joueurs : 6 loups, 6 rôles spéciaux, 8 villageois. La distribution des cartes en privé est étalée (`DM_DELAY_SECONDS` entre deux envois) : compter ~1 min 20 pour 20 joueurs.
(6 joueurs : 2 loups ; 9 joueurs : 3 loups ; 12 joueurs : 4 loups…). Voir `/loup roles`.

## Installation

Le bot tourne dans **Docker**, construit depuis le dossier du bot sur le VPS, et redéployé automatiquement par **GitHub Actions** à chaque `git push` sur `master` (tests → `git pull` sur le VPS → `docker compose up -d --build`).
👉 **Guide pas à pas : [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md)** (clé SSH, secrets GitHub, arrêt de pm2, vérifications, retour arrière, sauvegardes, dépannage).

Lancement manuel, dans le dossier du bot (Docker requis) :

```bash
cp .env.example .env            # puis ajuste, par ex. PAIRING_NUMBER=237XXXXXXXXX pour lier sans QR
docker compose up -d --build    # construit l'image et lance le bot
docker compose logs -f wolfbot  # code de jumelage / QR à la première liaison
```

Sans Docker (développement) : Node **≥ 22.13**, puis `npm ci`, `npm run dev` (redémarre à chaque modification), `npm run lint`, `npm test`.

| Commande (dans le dossier du bot) | Effet |
|---|---|
| `docker compose logs -f wolfbot` | logs en direct |
| `docker compose ps` | état : `healthy` = connecté à WhatsApp |
| `docker compose restart wolfbot` | redémarrer |

Les données persistantes restent **dans le dossier du bot** : `auth/` (session WhatsApp), `data/` (base SQLite) et `.env` — hors de git, jamais écrasés par un déploiement. Le conteneur n'expose aucun port et signale à Docker s'il est connecté (`healthcheck`).

## Important : le bot doit être ADMIN du groupe

La nuit, le bot **ferme le groupe** (seuls les admins peuvent écrire) et le **rouvre** au lever du jour.
S'il n'est pas admin, il prévient et la partie continue, mais le silence de nuit repose sur le fair-play.
Si le groupe reste fermé après un plantage : `/loup ouvrir`.

## Les morts ne parlent plus

Un joueur éliminé reste dans le groupe pour regarder la partie, mais le bot **supprime tous ses messages** dans le groupe principal
(texte, images, vocaux, stickers…). Il prévient le joueur une seule fois et affiche un rappel général à la première mort.
- Le bot doit être **admin** du groupe pour supprimer les messages des autres (sinon il prévient une fois et la règle repose sur le fair-play).
- Les commandes de consultation restent autorisées aux morts : `/loup etat`, `/loup vivants`, `/loup role`, `/loup roles`, `/loup regles`, `/loup top`, `/loup aide`.
- La suppression est quasi immédiate, mais un message peut rester visible une seconde ou deux, et les réactions ne peuvent pas être supprimées.
- `DEAD_SILENCE=off` désactive ce comportement.

**Annonces de nuit :** quand le joueur d'un rôle est éliminé, le bot **n'annonce plus son réveil** dans le groupe (et la nuit est plus courte).
Avec `REVEAL_ROLES=false` (rôles des morts cachés), il continue de tout annoncer : se taire révélerait le rôle du mort.
Un rôle encore en vie mais sans pouvoir utilisable (par exemple une sorcière sans potion) continue d'être annoncé, pour ne rien révéler.

## Groupe secret des loups

Au début de la partie, le bot **crée un groupe WhatsApp réservé aux loups** (« 🐺 Meute — Loup-Garou ») et y ajoute les loups.

**Mode `keep` (défaut) :**
- Le groupe est **fermé** (seul le bot peut écrire) et ne s'ouvre que **pendant l'étape de nuit où les loups votent**.
- À ce moment, le bot **rouvre le groupe** et y envoie la **carte « Qui dévorer ? »** (une seule carte commune, **pas de carte privée**). Les loups se concertent librement, puis votent en envoyant **seulement un numéro** (ex. `3`).
  Un message qui n'est pas un numéro seul n'est jamais pris pour un vote ; le dernier vote de chacun compte.
- Le bot annonce chaque vote dans le groupe, rappelle le temps restant (30 s, 10 s), annonce la victime retenue, puis **referme** le groupe jusqu'à la nuit suivante.
- Un loup éliminé est **retiré** du groupe. À la fin de la partie, le bot **dissout** le groupe (il retire tous les membres puis le quitte : WhatsApp supprime un groupe vide).
  Un groupe resté ouvert après un plantage est dissous au redémarrage suivant.

| `WOLF_GROUP` | Comportement |
|---|---|
| `keep` (défaut) | comme ci-dessus : vote dans le groupe, ouvert uniquement pendant l'étape des loups, dissous à la fin |
| `leave` | le bot crée le groupe puis **le quitte aussitôt** : il ne voit plus rien, donc il ne peut pas recevoir leurs votes dans le groupe. Les loups reçoivent alors leur **carte de vote en privé** et le groupe reste ouvert. Le bot ne peut plus le dissoudre : il prévient les loups de le quitter à la fin. |
| `off` | pas de groupe : cartes de vote privées, et le bot relaie les messages des loups en privé |

- Si un loup ne peut pas être ajouté (réglage « Qui peut m'ajouter à des groupes »), le bot lui envoie un **lien d'invitation** en privé.
- Si la création du groupe ou l'envoi de la carte dans le groupe échoue, la partie continue avec les **cartes de vote privées**.
- WhatsApp n'a pas de bouton « supprimer le groupe » pour un bot : « dissoudre » veut dire vider puis quitter.
- **Équité :** en mode `keep`, le bot est membre du groupe, donc le **téléphone du bot** voit ses membres (= la liste des loups), la carte et leurs messages.
  Utilise un numéro dédié et ne regarde pas ce téléphone pendant la partie, ou choisis `leave` (mais les votes repassent alors par des cartes privées).

## Cartes en image avec emojis

Chaque joueur reçoit en privé une **carte image** avec l'emoji de son rôle (🐺 🧙‍♀️ 🏹 🔮 🛡️ 🧑‍🌾) :
- les emojis (`assets/emoji/`) et les polices (`fonts/`) sont **embarqués** dans le projet : aucun paquet de polices à installer sur le serveur ;
- les cartes de choix de nuit (« Qui protéger ? », « Qui dévorer ? », « Tes potions »…) sont des listes numérotées ;
- chaque carte est **supprimée** après `ROLE_SELF_DESTRUCT` secondes (60 par défaut) et la conversation est **effacée côté bot** ;
- `ROLE_DELIVERY=text` envoie la même chose en texte (sans image).

### Noms des joueurs sur les cartes

Les cartes de choix affichent le nom WhatsApp de chaque joueur, tel qu'il l'a défini dans son profil :
- les **emojis** (😎 🔥 🇨🇲 💖 👑…) sont dessinés en couleur (`assets/emoji-names.json`) ;
- les lettres « fantaisie » (𝓤𝓻𝓼𝓾𝓵𝓮, ＭＯＨＡＭＥＤ…) sont converties en lettres normales ;
- les caractères que la police ne sait pas afficher (alphabets non pris en charge) sont retirés, sans carrés vides ;
- si deux joueurs ont le même nom, ou un nom vide ou réduit à des points, le bot ajoute les 4 derniers chiffres de son numéro (« Alex ·0009 », « Joueur 0008 »).

Les cartes affichent le nom de **profil** du joueur, pas le nom enregistré dans ton répertoire : ils peuvent différer.

### File de rendu et mode dégradé 🚦
Toutes les images passent par une **file d'attente** (`src/cards/renderGate.js`) : **2 rendus à la fois** (`RENDER_CONCURRENCY`), les autres attendent leur tour, ce qui évite les pics de mémoire quand plusieurs groupes jouent.
Si le moteur d'images est **en panne** (3 échecs d'affilée), **trop lent** (rendu de plus de 20 s) ou **surchargé** (plus de 24 images en attente), le bot bascule **tout seul en cartes texte** (cartes privées comprises : elles partent en texte au lieu d'échouer) et **prévient les administrateurs** (`ADMIN_NUMBERS`, message privé). Toutes les 60 s, il retente une image d'essai : dès qu'elle réussit, les cartes en image reviennent et les administrateurs en sont informés. Une même alerte n'est envoyée qu'une fois toutes les 5 minutes. Sans `ADMIN_NUMBERS`, l'alerte reste dans les logs.

### Anti-spam des commandes d'image ⏳
`/loup top`, `/loup stats` et `/loup etat` ont un **délai par joueur et par groupe** (60 s, 30 s et 15 s ; réglable avec `COOLDOWN_TOP`, `COOLDOWN_STATS`, `COOLDOWN_ETAT`, `0` = sans limite). Une demande trop rapide reçoit **un seul** message d'attente, puis le bot se tait jusqu'à la fin du délai. Les autres joueurs ne sont pas bloqués. `/loup top` ne mentionne plus personne.

### Journal des parties 🗂️
En plus des totaux (`players`), chaque partie terminée écrit **une ligne par joueur** dans `player_games` (rôle, victoire, survie, type et nuit de la mort, maire) et **les votes du village** dans `vote_log` (qui a voté contre qui, avec les rôles de chacun). Rien n'est jamais remis à zéro : une semaine, une saison ou un mois ne sont que des **fenêtres de dates** sur ces lignes (classements par période, titres, rivalités, duels). Le journal des votes est inclus dans la sauvegarde des parties en cours. Il commence au jour du déploiement : les parties antérieures n'ont que leurs totaux.

### Scores hebdomadaires, XP, niveaux et prestige 📅
- **Semaine = lundi 00:00 → dimanche 23:59** (fuseau `TIMEZONE`, `Africa/Douala` par défaut ; changements d'heure gérés). Rien n'est supprimé : les classements de la semaine sont une **fenêtre de dates** sur le journal des parties, et les totaux « depuis le début » restent intacts.
- `/loup top` = classement **de la semaine** • `/loup top global` = **depuis le début** • `/loup top loup` et `/loup top villageois` = meilleurs **par camp** (taux de victoire ; minimum 2 parties dans le camp cette semaine, 5 en global — `ROLE_TOP_MIN_GAMES_WEEK` / `_GLOBAL`). Les variantes se combinent : `/loup top loup global`.
- `/loup stats [@x]` = statistiques **de la semaine** • `/loup stats global [@x]` = depuis le début. La carte affiche le **niveau**, la barre d'XP, l'étoile de prestige et l'XP gagnée dans la semaine.
- **MVP de la semaine** : le lundi à `WEEKLY_ANNOUNCE_HOUR` (8 h par défaut), le bot annonce dans chaque groupe où l'on a joué le n° 1 de la semaine écoulée (au moins `MVP_MIN_GAMES` = 2 parties et 1 victoire), en carte podium ; **seul le MVP est mentionné**. Une annonce par groupe et par semaine (table `week_announced`) : elle attend la fin d'une partie en cours et est rattrapée si le bot était éteint (seule la semaine la plus récente).
- Le classement affiché en **fin de partie** est celui de la semaine.
- **XP par partie** : participation **20** • victoire **+25** • victoire en loup **+10** en plus • survivant **+5** • maire **+5** (de 20 à 65 XP). Passer du niveau *L* au suivant coûte `60 + 15 × (L − 1)` XP (`LEVEL_BASE_XP`, `LEVEL_STEP_GROWTH`) : niveau 2 à 60 XP, niveau 20 à 3 705 XP. L'XP des joueurs existants a été **reconstituée depuis leurs totaux** à la mise à jour.
- Fin de partie : le bot annonce « @x passe niveau N » (seuls ces joueurs sont mentionnés) et signale qui peut passer prestige.
- **Prestige** : dès le niveau `PRESTIGE_LEVEL` (20), `/loup prestige` propose, puis `/loup prestige oui` confirme : retour au niveau 1, une **étoile** de plus (⭐, ⭐2…), victoires et statistiques conservées, date enregistrée (`prestige_log`, pour le futur hall des prestiges).
- Le délai anti-spam est **propre à chaque variante** : `/loup top` puis `/loup top global` s'enchaînent sans attente.

### Surnoms, titres, duels, records et portrait du groupe 🏷️
- **Surnom (style de jeu)** : dès **4 parties** (`STYLE_MIN_GAMES`), chaque joueur reçoit un surnom calculé sur ses **10 dernières parties** (`STYLE_WINDOW_GAMES`). **14 styles** + un par défaut, définis un par un dans `src/style.js` avec leur règle chiffrée : 🗣️ Le Bavard et 🤐 Le Silencieux (messages écrits pendant les débats, **comparés à la médiane du groupe**), 🕵️ Le Fin Limier et 🙈 Le Naïf (précision des votes), 🎭 Le Comédien et 🐺 Le Loup Maladroit (victoires en loup), 🛡️ Le Survivant, 💀 Le Martyr (éliminé dès le 1ᵉʳ jour), 👑 Le Politicien (maire), 🐑 La Tête de Turc (votes reçus en étant innocent), 🏆 L'Invincible, 🌀 Le Poissard, 🦎 Le Caméléon, et 🎲 Le Joueur Régulier si rien n'est marqué. Le style au score le plus fort gagne ; pour éviter qu'il oscille, on ne change que si l'ancien ne s'applique plus ou si le nouveau est **25 % plus marqué**.
- **Annonce** en fin de partie : « @x reçoit le surnom 🛡️ *Le Survivant* — en vie à la fin 4 fois sur 4 » ou « @x : « Le Bavard » devient 🤐 *Le Silencieux* — 4 messages par partie (médiane du groupe : 14) », avec une phrase d'humour. Au plus 4 lignes par partie ; seuls les joueurs concernés sont mentionnés.
- **Messages comptés** : les messages texte (hors commandes) d'un joueur **en vie** pendant le débat, le vote, l'élection du maire et la succession. Les parties d'avant ce comptage ont « messages = inconnu » (jamais « zéro ») et sont ignorées pour Bavard/Silencieux.
- **Titres** (`src/titles.js`) : 🎖️ Menteur né (5 victoires en loup), Détective (5 loups démasqués : votes d'un villageois contre un loup bien éliminé par ce vote), Increvable (15 parties survécues), Élu du peuple (5 mandats de maire), Sur une lancée (5 victoires d'affilée), Vétéran (30 parties), Légende (un prestige). La carte `/loup stats` montre le surnom, les titres (+N s'il y en a beaucoup) et le **prochain titre le plus proche** (ex. « Détective 3/5 »).
- **`/loup stats`** indique aussi, **sans mention**, ta **bête noire** (qui a le plus voté contre toi, dont combien « à tort »), ta **cible favorite** et le **loup que tu as le plus démasqué** (minimum 2 votes).
- **`/loup versus @x`** : toi contre @x ; **`/loup versus @x @y`** : deux autres joueurs ; `semaine` pour la semaine en cours (sinon depuis le début). Carte de duel : niveau, parties, victoires, taux, victoires par camp, série (la meilleure valeur est surlignée), **face-à-face** (parties communes, qui gagne quand l'autre perd, qui accuse l'autre) et une **ligne de compatibilité des styles** avec les chiffres (« 🗣️ Le Bavard (19 msg/partie) contre 🤐 Le Silencieux (3 msg/partie) : le choc des méthodes »).
- **`/loup records`** (panthéon) : plus longue série, plus gros score (le plus de victoires en une semaine), **plus grand bluff** (un loup dont le camp a gagné, avec le plus de votes contre lui), plus haut niveau, plus longue et plus grosse partie, et le **hall des prestiges** (étoile et date).
- **`/loup groupe`** : parties, joueurs, taux de victoire des loups, jour et heure où vous jouez le plus, rôle le plus gagnant (10 parties minimum), style dominant, et la **tendance** du mois en cours face au mois précédent.
- Les données de **votes** (`vote_log`) et de **messages** commencent au jour du déploiement : les surnoms, titres « Détective », rivalités et le bluff se construisent avec les parties à venir.

### Revanche, paris des spectateurs, rivalités et retours 🔁
- **`/loup revanche`** : rouvre une salle avec **les mêmes joueurs** de la dernière partie (ceux qui sont encore dans le groupe), départ automatique après `REVANCHE_LOBBY_SECONDS` (45 s) ou `/loup go` du lanceur (celui qui a tapé la commande). Les cartes sont **redistribuées et le bot ne retombe jamais sur exactement les mêmes loups** (jusqu'à 12 tirages). Réservé aux joueurs de la dernière partie, dans les `REVANCHE_MAX_MINUTES` (120) qui suivent. La composition est gardée en base, donc la revanche survit à un redémarrage. **`/loup quitter`** sort de la salle d'attente (le lanceur passe la main au suivant ; salle fermée s'il ne reste personne).
- **Paris des spectateurs** : une fois les cartes distribuées, les membres qui **ne jouent pas** (les morts aussi n'y ont pas droit) désignent un loup avec **`/loup parier @joueur`**, en public comme un vote par mention ; la **confirmation arrive en privé** pour ne pas encombrer le groupe. Un seul pari par spectateur, modifiable, sur un joueur encore en vie, **jusqu'à la fin du premier vote du village**. Un pari est juste si le joueur désigné est un loup. En fin de partie : « 🔮 Paris des spectateurs — 3 paris : 2 ont deviné un loup : @a, @b » (seuls les gagnants sont mentionnés).
- **`/loup voyants`** : classement des voyants de la **semaine** (`voyants global` : depuis le début) : bons paris, puis taux de réussite. Sans mention. Les paris sont en reprise après redémarrage.
- **Rivalités et duos** (mis en scène au lancement, après la distribution, **sans jamais citer un rôle**) : *rivalité* = chacun a voté au moins 3 fois contre l'autre ; *acharnement* = au moins 5 votes à sens unique (l'autre ≤ 1) ; *duo complice* = au moins 4 parties ensemble dont 3 victoires communes (≥ 60 %). Au plus une tension et un duo par partie, et une même paire n'est pas remise en scène avant 3 jours (`STAGING_COOLDOWN_DAYS`). Seuils réglables dans `.env`.
- **Bonus de retour** : un joueur dont la dernière partie date de plus de `RETURN_DAYS` (14) jours reçoit « Content de te revoir @x ! Ça faisait 20 jours. Ta série de semaines repart ici (ton record : 4 semaines d'affilée) » (4 lignes au plus). Les joueurs jamais vus dans le journal (avant la mise à jour) ne sont pas concernés : on ne sait pas depuis quand ils sont partis.

### Équité : ce que l'hébergeur du bot peut voir

- **Les numéros sont mélangés différemment pour chaque joueur** : voir qu'un joueur répond « 3 » ne dit rien sans avoir vu sa carte.
- Les cartes disparaissent vite et la conversation est effacée côté bot quelques secondes après chaque envoi.
- Le bot n'écrit jamais les rôles ni les choix dans ses logs.
- **Limite** : les réponses des joueurs arrivent quand même sur le téléphone du bot (un instant), et celui qui contrôle le serveur
  pourrait modifier le programme. Pour que la partie soit équitable : utilise un **numéro dédié**, ne regarde pas le téléphone du bot
  pendant la partie, et si tu veux jouer, fais-le avec ton compte habituel.

## Déroulement

1. `/loup` ouvre le salon (rappels de décompte), `/loup join` pour rejoindre, `/loup go` pour lancer (départ auto sinon).
2. **Distribution** des cartes avec barre de progression, puis composition annoncée.
3. **Nuit** (groupe fermé) : 👻 Nécromancien (en parallèle) → 🛡️ Garde → 🔮 Voyante → 🐺 Loups → 🧙‍♀️ Sorcière (l'ordre classique du jeu). Chaque étape est annoncée dans le groupe ;
   un rôle mort attend un temps aléatoire pour ne rien révéler. Les loups discutent et votent dans leur groupe secret, ouvert seulement pendant leur étape (ou par cartes privées si le groupe est désactivé).
4. **Jour** (groupe rouvert) : annonce dramatique des morts (rôle révélé + épitaphe), annonce de la voyante bavarde, débat chronométré,
   puis **vote** : la liste des joueurs en vie est envoyée dans le groupe, on vote en **mentionnant (@)** le suspect : un seul @ par message, et répondre à un message ne vote pas.
   Votes publics, fin anticipée quand tout le monde a voté. L'annonce des morts de nuit est volontairement neutre : on ne dit jamais *comment* le joueur est mort.
5. Le Chasseur tire quand il meurt, **en public** : la carte de choix (joueurs vivants numérotés) est postée dans le **groupe principal**, il répond dans le groupe par le **numéro** de sa cible (`3`), en la **mentionnant** (@) ou avec `/loup tir 3` (30 s ; sans réponse il ne tire pas). Tout le monde voit qui il emporte. Son tir n'est plus envoyé en privé. Fin de partie : récap des rôles, statistiques mises à jour, classement `/loup top`.

### L'aléatoire 🎲
Tout ce qui est « au hasard » passe par un seul module, `src/random.js` : générateur **cryptographique** (`node:crypto`), mélange de Fisher-Yates sans biais (vérifié par test du χ² : permutations et positions équiprobables), jamais `Math.random`.
- **Rotation des rôles** (`ROLE_ROTATION`, 0 à 1, défaut 0,8) : un tirage 100 % indépendant produit beaucoup de répétitions (à 20 joueurs, ~27 % retombent sur le rôle de la partie précédente). Le bot garde en base (`role_history`) les rôles reçus lors des 4 dernières parties de chaque joueur dans le groupe et **réduit la probabilité de retomber sur un rôle déjà reçu** (jamais à zéro : « moins probable », pas « impossible »). Mesuré sur 30 000 parties simulées à 20 joueurs : même rôle que la partie précédente 26,5 % → **17 %**, loup deux fois de suite 30 % → **18 %**, séries de 3 d'affilée ÷ 2,3, sans changer la fréquence moyenne de chaque rôle ni favoriser un siège. `ROLE_ROTATION=0` redonne le hasard pur sans mémoire.
- **Composition variable** (`COMPOSITION_RANDOM`, défaut true) : dès 10 joueurs, 1 loup de plus ou de moins (25 % / 50 % / 25 %, jamais plus de 42 % de loups) ; dès 7 joueurs, un rôle spécial peut manquer (30 %, ou deux : 10 %, toujours au moins 3) et le Nécromancien ou le Mentaliste peut venir « en invité » avant son seuil habituel (25 %). À 6 joueurs la partie reste classique. La **vraie** composition est annoncée en image au lancement ; le tableau de `/loup roles` montre la composition type.
- **Annonce des morts de nuit** : l'ordre est tiré au sort. (Avant, la victime des loups était toujours annoncée avant celle du poison, ce qui trahissait la Sorcière.)
- **Narrateur** : chaque événement pioche **sans remise** dans ses variantes (une phrase ne revient qu'après avoir vu toutes les autres), au lieu d'un simple « pas deux fois la même de suite ». Idem pour les épitaphes.
- Aussi tirés avec ce générateur : ordre des choix sur chaque carte (différent pour chaque joueur), égalités du maire, victime des loups en cas d'égalité, durée des étapes factices de nuit.

### Le maire 👑
Au **jour 1**, avant le débat, le village élit un maire (60 s, on vote en mentionnant le candidat, on peut voter pour soi ; égalité ou aucun vote = tirage au sort).
- Sa **voix compte double** (affiché dans le décompte).
- Il **tranche les égalités** du vote : le bot lui envoie en privé la liste des ex æquo (30 s) ; sans réponse, le sort décide. Sans maire, une égalité n'élimine personne.
- S'il meurt, il **désigne son successeur** en privé (25 s) ; sans réponse, le sort décide.
- Désactivable avec `MAYOR=false`.

### Le Nécromancien 👻 et le groupe des morts
- Le **groupe des morts** est un groupe WhatsApp créé par le bot **dès le premier mort** (qu'il y ait un Nécromancien dans la partie ou non). **Chaque nouveau mort y est ajouté** dès son élimination et y reste : ils peuvent discuter librement, les vivants ne les lisent pas. Si on ne peut pas ajouter un joueur (confidentialité), il reçoit un lien d'invitation en privé.
- **Chaque nuit**, le Nécromancien est ajouté au groupe, **pendant que les autres rôles jouent**, pour au moins `NIGHT_NECRO_SECONDS` (90 s) : l'aube ne se lève pas avant. Il pose ses questions ; les morts répondent… ou mentent. **À l'aube il est retiré** : il n'est jamais dans le groupe de jour.
- Nuit 1 (personne n'est encore mort) : il en est prévenu en privé. S'il meurt, il devient un mort comme les autres et reste dans le groupe.
- Le groupe est dissous en fin de partie ; après un plantage, il est retrouvé (reprise) ou nettoyé (partie perdue).
- ⚠️ Comme dans tout groupe WhatsApp, les membres voient le numéro de celui qui est ajouté : les morts savent donc qui est le Nécromancien (ils sont hors jeu, mais pourraient le répéter en privé).
- Robustesse : si WhatsApp refuse la création, le bot essaie 3 formes de participants (numéro, identifiant, groupe vide complété ensuite), **affiche l'erreur dans le groupe principal** (une seule fois par partie) et réessaie à chaque mort suivante. Le groupe, une fois créé, n'est jamais « perdu » ni recréé en double. Si le Nécromancien ne peut pas y être ajouté, il reçoit un lien d'invitation en privé.
- Désactivable avec `NECROMANCER=false` (plus de Nécromancien) ou `DEAD_GROUP=false` (plus de groupe des morts, donc plus de Nécromancien non plus).

### Le Mentaliste 🎩
- Pendant le vote du village, il reçoit **deux prémonitions privées** (à mi-vote, puis vers la fin), volontairement vagues : *ça se passe bien* (le suspect en tête, voix double du maire comprise, est un loup), *quelque chose cloche* (c'est un innocent) ou *rien de net* (trop peu de votes, ou égalité). Jamais de nom, de chiffre ni de camp.
- Le vote dure `MENTALIST_EXTRA_SECONDS` (30 s) de plus dès qu'un Mentaliste est dans la partie (même mort, pour ne pas trahir son état), et ne peut pas se clore avant sa première prémonition : si tout le monde a déjà voté, le bot l'indique et chacun peut encore changer d'avis.
- Désactivable avec `MENTALIST=false`.

### Statistiques et reprise après plantage 💾
Les données sont écrites dans `DATA_DIR` (par défaut `./data`, **à placer sur un volume persistant** en hébergement) :
- `wolfbot.db` (SQLite) — table `players` : par groupe et par joueur — parties, victoires (loup / village), série en cours et record, survies, mandats de maire, rôles joués. Voir `/loup top` et `/loup stats [@x]`. `/loup stats` répond par une **carte image** : rang dans le groupe, parties / victoires / taux (avec barre), victoires en loup et en village, série en cours et record, survies, mandats de maire, répartition des rôles joués et **6 derniers rôles reçus** (texte de repli si `INFO_DELIVERY=text`).
- table `saved_games` : sauvegarde des parties en cours, écrite au début de chaque nuit et de chaque jour. Après un redémarrage, le bot **reprend la partie** (rôles, morts, potions, maire et groupe des loups conservés) ; la phase en cours recommence depuis son début. Une partie sauvegardée depuis plus de `RESUME_MAX_MINUTES` (120) est abandonnée et le groupe rouvert. Le salon d'attente et la distribution des cartes ne sont pas repris.
- Les tables `game_history` (une ligne par partie terminée) et `wolf_groups` (groupes de loups à nettoyer après un plantage) complètent la base. Le schéma évolue via la liste `MIGRATIONS` de `src/persistence/db.js`.
- Utilise le module `node:sqlite` intégré à Node : **Node ≥ 22.13 requis**, aucune dépendance native. Les anciens fichiers `stats.json` / `games.json` / `wolf-groups.json` (v2) sont importés automatiquement au premier lancement, puis renommés en `.imported`.
- Sauvegarde conseillée : copier `data/wolfbot.db` (ou utiliser `sqlite3 wolfbot.db .backup`).

### Règles, rôles et composition en image 🖼️
`/loup regles`, `/loup roles` (rôles + tableau de composition) et la composition annoncée au lancement sont envoyées en **images lisibles**.
`INFO_DELIVERY=text` (ou un problème de génération d'image) les remplace automatiquement par du texte.

### Design des cartes 🎨
Toutes les cartes partagent un même design system (`src/cards/kit.js`) : fond dégradé, halo de la couleur du rôle, cadre lumineux à double filet, pastilles (camp), badges numérotés, encadrés de consignes. Règle de lisibilité : sur un téléphone une image de 900 px s'affiche à ~40 % de sa taille, donc **aucun texte sous 22 px**, corps à 26-33 px, titres à 40 px et plus. Les textes trop longs sont réduits ou coupés automatiquement (jamais de débordement), et les listes de choix passent sur deux colonnes dès 8 joueurs.
Fichiers : `draw.js` (SVG→JPEG, texte, noms avec emojis) • `kit.js` (design system) • `render.js` (cartes privées) • `infoCards.js` • `endCards.js`.

### Fin de partie en images 🏁
À la fin d'une partie, le bot envoie deux images dans le même style que les cartes :
- **Récap des rôles** : bandeau coloré selon le camp vainqueur, puis une ligne par joueur (rôle, survivant ou cause et moment de la mort : dévoré, empoisonné, éliminé par le vote, abattu par le chasseur), avec 👑 pour le maire et 🏆 pour les vainqueurs. Au-delà de 10 joueurs, le récap passe **sur deux colonnes** (≈ 1400 px de haut à 20 joueurs). Les homonymes sont distingués par les 4 derniers chiffres de leur numéro.
- **Podium du groupe** : les 3 premiers *vainqueurs* sur un podium, puis la liste (jusqu'à 20 joueurs), **y compris ceux qui n'ont pas encore gagné** (ils n'apparaissent jamais sur le podium), et un « +1 » pour ceux qui viennent de gagner. La même image est envoyée par `/loup top` (titre et sous-titre adaptés : semaine, global, camp).

Les cartes sont dans `src/cards/endCards.js` (briques de dessin communes dans `kit.js`). Sans image possible, le récap est envoyé en texte comme avant.

### Le narrateur 🎙️
Toutes les annonces ont plusieurs variantes tirées au hasard (jamais deux fois la même d'affilée) : nuit qui tombe, réveil des rôles, aube, morts de nuit / de vote / du chasseur, vote, maire, victoire… avec une **épitaphe** pour chaque mort
(propre au rôle si `REVEAL_ROLES=true`, générique sinon). Tout est dans `src/game/narrator.js` : ajouter une phrase = ajouter une ligne dans la liste de l'événement.

Toutes les mentions de joueurs sont de vraies mentions WhatsApp (@).

## Commandes (dans un groupe)

| Commande | Effet |
|---|---|
| `/loup` | ouvrir une partie |
| `/loup join` | rejoindre |
| `/loup go` | lancer (lanceur) |
| `/loup stop` | annuler (lanceur) |
| `/loup role` | renvoyer sa carte (aussi en privé avec le bot) |
| `/loup roles` | rôles disponibles et composition |
| `/loup regles` | règles du jeu |
| `/loup etat` | phase en cours et temps restant |
| `/loup vivants` | joueurs en vie |
| `/loup vote @x` / `vote 3` | voter par mention ou par **numéro de la liste** affichée (ou simplement mentionner @x pendant le vote) |
| `/loup vote moi` (ou `/loup moi`) | **voter pour soi-même** à l'élection du maire (se mentionner n'est pas toujours possible sur WhatsApp) |
| `/loup passer` | passer le débat (lanceur) |
| `/loup top` | classement de la semaine (`top global` : depuis le début ; `top loup` / `top villageois` : par camp) |
| `/loup stats [@x]` | statistiques de la semaine d'un joueur (les siennes par défaut ; `stats global` : depuis le début) |
| `/loup prestige` | passer prestige à partir du niveau 20 (`prestige oui` pour confirmer) |
| `/loup versus @x [@y]` | duel entre deux joueurs (toi contre @x, ou @x contre @y ; `semaine` pour la semaine en cours) |
| `/loup records` | panthéon du groupe et hall des prestiges |
| `/loup revanche` | relance avec les mêmes joueurs, cartes redistribuées, d'autres loups (`/loup quitter` pour se retirer de la salle) |
| `/loup parier @x` | spectateur : désigne un loup (jusqu'à la fin du 1ᵉʳ vote) ; `/loup voyants` : classement des voyants |
| `/loup groupe` | portrait du groupe : parties, taux des loups, jour favori, tendance |
| `/loup ouvrir` | rouvrir le groupe (hors partie) |
| `/loup aide` | liste des commandes |

**Actions de nuit (en privé avec le bot)** : répondre par le **numéro** affiché sur la carte. La Sorcière répond
`vie`, `mort 3` ou `rien`.

## Réglages

Dans `.env` : `PREFIX`, `ROLE_DELIVERY`, `ROLE_SELF_DESTRUCT`, `WIPE_DM_CHAT`, `VOYANTE_REVEAL_NAME`
(annoncer aussi le nom du joueur sondé), `REVEAL_ROLES` (révéler le rôle des morts), `DEAD_SILENCE` (supprimer les messages des morts), `WOLF_GROUP` (`keep`, `leave` ou `off`), `MIN_PLAYERS`, `MAYOR`, `NECROMANCER`, `MENTALIST`, `COMPOSITION_RANDOM` (true/false), `ROLE_ROTATION` (0 à 1), `DATA_DIR`, `RESUME_GAMES`, `RESUME_MAX_MINUTES`, `INFO_DELIVERY` (`photo` ou `text`), `ADMIN_NUMBERS`, `RENDER_*` (file et mode dégradé), `TIMEZONE`, `WEEKLY_ANNOUNCE_HOUR`, `MVP_MIN_GAMES`, `ROLE_TOP_MIN_GAMES_WEEK` / `_GLOBAL`, `LEVEL_BASE_XP`, `LEVEL_STEP_GROWTH`, `PRESTIGE_LEVEL`, `STYLE_MIN_GAMES`, `STYLE_WINDOW_GAMES`, `COOLDOWN_VERSUS` / `_RECORDS` / `_GROUPE` / `_VOYANTS`, `REVANCHE_MAX_MINUTES`, `REVANCHE_LOBBY_SECONDS`, `RETURN_DAYS`, `RIVALRY_MIN_VOTES`, `OBSESSION_MIN_VOTES`, `DUO_MIN_GAMES` / `_WINS` / `_RATE`, `STAGING_COOLDOWN_DAYS`, `COOLDOWN_TOP` / `COOLDOWN_STATS` / `COOLDOWN_ETAT`.
Les durées (débat, vote, étapes de nuit…) sont dans `src/config.js`.

Le bot Imposteur et ce bot utilisent chacun leur propre commande (`/imposteur …` et `/loup …`) : ils peuvent cohabiter, mais un bot = une session WhatsApp (un numéro).

## Structure du code

`index.js` est un simple point d'entrée ; toute la logique est dans `src/` :

```
src/
├── main.js            démarrage (vérifie les cartes, lance la connexion)
├── config.js          variables .env + durées/limites du jeu
├── env.js, paths.js   chargement du .env, racine du projet
├── state.js           parties en cours (en mémoire)
├── persistence/       db.js (SQLite + migrations) • stats.js • saves.js • roleHistory.js
├── utils.js           petits utilitaires génériques
├── random.js          source d'aléa unique (crypto, tirages sans biais, sacs sans remise)
├── whatsapp/          socket.js (socket courant) • connection.js (QR, reconnexion)
│                      messaging.js (say, sendText, sendCard…) • group.js (admin, verrouillage, dissolution)
│                      admins.js (alertes aux administrateurs)
│   ├── periods.js (semaines, mois, fuseau) • progress.js (XP, niveaux, prestige) • weekly.js (annonce du MVP)
│   ├── staging.js (phrases : rivalités, duos, retours) • game/social.js (ouverture et clôture : mise en scène, paris, revanche) • persistence/social.js
│   ├── style.js (catalogue des surnoms) • titles.js (titres) • persistence/insights.js (analyses : styles, rivaux, duel, records, groupe)
├── cards/             render.js (SVG→JPEG) • names.js (noms/emojis) • assets.js • fonts.js • roleCard.js
│                      renderGate.js (file de rendu, mode dégradé) • draw.js (dessin bas niveau) • kit.js (design system) • render.js (cartes privées)
│                      infoCards.js (règles, rôles, composition) • endCards.js (récap des rôles, podium)
├── game/              roles.js (rôles + composition) • players.js • timers.js • prompts.js
│                      flow.js (lancement, distribution, boucle) • night.js • day.js • mayor.js • resume.js
│                      deadGroup.js (groupe des morts, Nécromancien) • mentalist.js (prémonitions, durée du vote)
│                      assignment.js (attribution pondérée des rôles) • narrator.js (phrases variées + épitaphes)
│                      deaths.js (morts, chasseur, silence) • lifecycle.js (fin/annulation)
│                      wolfGroup.js (groupe secret des loups)
├── handlers/          messages.js (aiguillage) • private.js (réponses aux cartes en privé)
└── commands/          index.js (registre) • info.js • lobby.js • play.js • admin.js • texts.js
```

- **Ajouter une commande** : une entrée `{ names, groupOnly, run }` dans `src/commands/*.js`.
- **Ajouter un rôle** : `src/game/roles.js` (+ image dans `assets/emoji/`), puis une étape dans `src/game/night.js`.
- **Changer un réglage** : `src/config.js`.

## Licences

Emojis (cartes de rôle et noms) : images Noto Color Emoji (Google), licence Apache-2.0 (`assets/emoji/NOTO-EMOJI-LICENSE.txt`).
Police : DejaVu Sans (`fonts/DEJAVU-LICENSE.txt`).