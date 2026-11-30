// ⚙️ Configuration : variables d’environnement (.env) et réglages du jeu
import path from 'node:path'
import './env.js' // charge le .env AVANT la lecture des variables ci-dessous
import { ROOT } from './paths.js'

// ───────── Configuration (variables d’environnement) ─────────
export const P = process.env.PREFIX || '/'
export const AUTH_DIR = process.env.AUTH_DIR || path.join(ROOT, 'auth') // dossier de session : à placer sur un volume persistant
export const PAIRING_NUMBER = (process.env.PAIRING_NUMBER || '').replace(/\D/g, '') // ex. 237600000000 → connexion par code au lieu du QR
// photo : carte image envoyée en privé, supprimée après ROLE_SELF_DESTRUCT s • text : même chose en texte
export const ROLE_DELIVERY = (process.env.ROLE_DELIVERY || 'photo').toLowerCase() === 'text' ? 'text' : 'photo'
export const SELF_DESTRUCT = Number(process.env.ROLE_SELF_DESTRUCT ?? 60) || 0
export const WIPE_DM_CHAT = (process.env.WIPE_DM_CHAT || 'true').toLowerCase() !== 'false'
// Voyante bavarde : le RÔLE découvert est annoncé au village. Mettre true pour annoncer aussi le NOM du joueur.
export const VOYANTE_REVEAL_NAME = (process.env.VOYANTE_REVEAL_NAME || 'false').toLowerCase() === 'true'
// Groupe secret des loups : keep = le bot crée le groupe, y reste, retire les loups morts et le dissout à la fin
// leave = le bot crée le groupe puis le quitte aussitôt (il ne voit plus rien, mais ne peut plus le dissoudre)
// off = pas de groupe, les messages des loups sont relayés par le bot en privé
export const WOLF_GROUP = ['keep', 'leave', 'off'].includes((process.env.WOLF_GROUP || 'keep').toLowerCase()) ? (process.env.WOLF_GROUP || 'keep').toLowerCase() : 'keep'
// Joueurs éliminés dans le groupe principal : delete = le bot supprime leurs messages (il doit être admin) • off = rien
export const DEAD_SILENCE = (process.env.DEAD_SILENCE || 'delete').toLowerCase() === 'off' ? 'off' : 'delete'
// Révéler le rôle des joueurs morts
export const REVEAL_ROLES = (process.env.REVEAL_ROLES || 'true').toLowerCase() !== 'false'

// ───────── Réglages du jeu ─────────
export const MIN_PLAYERS = Math.max(6, Number(process.env.MIN_PLAYERS) || 6) // 6 minimum pour que tous les rôles existent
export const MAX_PLAYERS = 20
export const LOBBY_SECONDS = 120 // temps pour rejoindre avant le lancement automatique
export const READ_SECONDS = 25 // lecture de sa carte avant la première nuit
export const NIGHT_STEP_SECONDS = 40 // temps accordé au Garde, à la Voyante, à la Sorcière
export const NIGHT_WOLF_SECONDS = 60 // temps accordé aux Loups
export const NIGHT_MIN_STEP = 12 // durée minimale d’une étape de nuit (évite de deviner qui est vivant au temps de réponse)
export const HUNTER_SECONDS = 30 // dernière balle du Chasseur
export const DAY_SECONDS = 120 // débat
export const VOTE_SECONDS = 60
export const DM_DELAY_SECONDS = 4 // pause entre deux cartes envoyées en privé (limite les risques de blocage)

// Mots qui déclenchent le bot : « /loup », « /loups » ou « /lg »
export const COMMAND_WORDS = new Set(['loup', 'loups', 'lg'])


// ───────── Maire ─────────
// Élu au jour 1 : sa voix compte double, il tranche les égalités, et désigne son successeur s’il meurt.
export const MAYOR = (process.env.MAYOR || 'true').toLowerCase() !== 'false'
export const MAYOR_ELECTION_SECONDS = 60 // élection (discussion + vote)
export const MAYOR_TIE_SECONDS = 30 // temps accordé au maire pour trancher une égalité
export const MAYOR_SUCCESSION_SECONDS = 25 // temps accordé au maire mourant pour désigner son successeur

// ───────── Persistance ─────────
// Statistiques des joueurs + sauvegarde des parties en cours (à placer sur un volume persistant en hébergement)
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data')
// Reprendre les parties interrompues par un redémarrage/plantage (au début de la phase en cours)
export const RESUME_GAMES = (process.env.RESUME_GAMES || 'true').toLowerCase() !== 'false'
export const RESUME_MAX_MINUTES = Math.max(1, Number(process.env.RESUME_MAX_MINUTES) || 120) // au-delà, la partie est abandonnée

// ───────── Cartes d’information (règles, rôles, composition) ─────────
// photo : images • text : messages texte
export const INFO_DELIVERY = (process.env.INFO_DELIVERY || 'photo').toLowerCase() === 'text' ? 'text' : 'photo'


// ───────── Nécromancien et Mentaliste ─────────
// Désactivables si tu ne veux pas ces rôles (NECROMANCER=false : plus de groupe des morts ; MENTALIST=false).
// Groupe des morts : créé au premier mort, chaque mort y est ajouté (false = désactivé, et le Nécromancien aussi)
export const DEAD_GROUP = (process.env.DEAD_GROUP || 'true').toLowerCase() !== 'false'
export const NECROMANCER = (process.env.NECROMANCER || 'true').toLowerCase() !== 'false' && DEAD_GROUP
export const MENTALIST = (process.env.MENTALIST || 'true').toLowerCase() !== 'false'
export const NECRO_MIN_PLAYERS = 8 // le Nécromancien apparaît à partir de ce nombre de joueurs
export const MENTALIST_MIN_PLAYERS = 10 // le Mentaliste apparaît à partir de ce nombre de joueurs
export const NIGHT_NECRO_SECONDS = 90 // durée minimale de la visite du Nécromancien au groupe des morts (la nuit ne finit pas avant)
export const MENTALIST_EXTRA_SECONDS = 30 // temps de vote supplémentaire quand un Mentaliste est dans la partie

// ───────── Aléatoire ─────────
// Rotation des rôles : une valeur de 0 à 1 qui réduit la probabilité de retomber sur un rôle déjà reçu dans les
// 4 dernières parties du groupe (0 = hasard pur sans mémoire, 1 = rotation maximale). Jamais de probabilité nulle.
const rotation = Number.parseFloat(process.env.ROLE_ROTATION)
export const ROLE_ROTATION = Number.isFinite(rotation) ? Math.min(1, Math.max(0, rotation)) : 0.8
// Composition variable : ±1 loup dès 10 joueurs, rôles spéciaux parfois absents ou remplacés par un « invité »
// (false = composition fixe, toujours identique pour un nombre de joueurs donné)
export const COMPOSITION_RANDOM = (process.env.COMPOSITION_RANDOM || 'true').toLowerCase() !== 'false'

// ───────── Moteur d’images : file d’attente et mode dégradé ─────────
// Au plus RENDER_CONCURRENCY images sont fabriquées en même temps (évite les pics de mémoire quand plusieurs groupes jouent).
// Si le moteur échoue RENDER_FAIL_LIMIT fois de suite, dépasse RENDER_TIMEOUT_SECONDS ou si plus de RENDER_MAX_PENDING images
// attendent, le bot bascule seul en cartes texte et prévient ADMIN_NUMBERS ; il retente une image toutes les RENDER_RECOVER_SECONDS.
export const RENDER_CONCURRENCY = Math.max(1, Math.floor(Number(process.env.RENDER_CONCURRENCY)) || 2)
export const RENDER_MAX_PENDING = Math.max(1, Math.floor(Number(process.env.RENDER_MAX_PENDING)) || 24)
export const RENDER_TIMEOUT_SECONDS = Math.max(1, Number(process.env.RENDER_TIMEOUT_SECONDS) || 20)
export const RENDER_FAIL_LIMIT = Math.max(1, Math.floor(Number(process.env.RENDER_FAIL_LIMIT)) || 3)
export const RENDER_RECOVER_SECONDS = Math.max(1, Number(process.env.RENDER_RECOVER_SECONDS) || 60)
// Numéros des administrateurs du bot (indicatif inclus, sans +, séparés par des virgules) : ils reçoivent les alertes en privé
export const ADMIN_NUMBERS = (process.env.ADMIN_NUMBERS || '')
  .split(/[,;\n]+/) // séparateurs : virgule, point-virgule, retour à la ligne (un numéro peut contenir des espaces : « +237 600 00 00 01 »)
  .map((n) => n.replace(/\D/g, ''))
  .filter(Boolean)

// ───────── Anti-spam des commandes qui envoient une image ─────────
// Délai (en secondes) entre deux usages d’une même commande par un même joueur dans un groupe (0 = pas de limite).
const seconds = (name, def) => {
  const v = Number.parseFloat(process.env[name])
  return Number.isFinite(v) && v >= 0 ? v : def
}
export const CMD_COOLDOWNS = {
  top: seconds('COOLDOWN_TOP', 60),
  stats: seconds('COOLDOWN_STATS', 30),
  etat: seconds('COOLDOWN_ETAT', 15),
  versus: seconds('COOLDOWN_VERSUS', 30),
  records: seconds('COOLDOWN_RECORDS', 60),
  groupe: seconds('COOLDOWN_GROUPE', 60),
  voyants: seconds('COOLDOWN_VOYANTS', 60),
}

// ───────── Semaines, XP et niveaux ─────────
// Les classements sont HEBDOMADAIRES : la semaine va du lundi 00:00 au dimanche 23:59 (fuseau TIMEZONE). Rien n’est remis à zéro
// dans la base : une semaine n’est qu’une fenêtre de dates sur le journal des parties (voir persistence/stats.js).
export const TIMEZONE = process.env.TIMEZONE || 'Africa/Douala'
// Heure (0-23, fuseau TIMEZONE) à laquelle le bot annonce le MVP de la semaine écoulée, le lundi
export const WEEKLY_ANNOUNCE_HOUR = Math.min(23, Math.max(0, Math.floor(Number(process.env.WEEKLY_ANNOUNCE_HOUR ?? 8)) || 0))
// Parties minimum dans la semaine pour pouvoir être MVP
export const MVP_MIN_GAMES = Math.max(1, Math.floor(Number(process.env.MVP_MIN_GAMES)) || 2)
// Parties minimum dans un camp (loup / village) pour figurer dans /loup top loup et /loup top villageois
export const ROLE_TOP_MIN_GAMES_WEEK = Math.max(1, Math.floor(Number(process.env.ROLE_TOP_MIN_GAMES_WEEK)) || 2)
export const ROLE_TOP_MIN_GAMES_GLOBAL = Math.max(1, Math.floor(Number(process.env.ROLE_TOP_MIN_GAMES_GLOBAL)) || 5)

// XP gagnée à chaque partie terminée : participation + victoire (+ bonus loup, plus difficile) + survie + mandat de maire.
// Les valeurs par défaut sont reprises dans la migration 4 de db.js (XP des joueurs existants calculée depuis leurs totaux).
export const XP = { game: 20, win: 25, wolfWin: 10, survive: 5, mayor: 5 }
// Courbe des niveaux : passer du niveau L au suivant coûte LEVEL_BASE_XP + LEVEL_STEP_GROWTH × (L − 1) XP
export const LEVEL_BASE_XP = Math.max(1, Math.floor(Number(process.env.LEVEL_BASE_XP)) || 60)
export const LEVEL_STEP_GROWTH = Math.max(0, Math.floor(Number(process.env.LEVEL_STEP_GROWTH ?? 15)) || 0)
// Niveau à partir duquel on peut « passer prestige » (retour au niveau 1, étoile en plus)
export const PRESTIGE_LEVEL = Math.max(2, Math.floor(Number(process.env.PRESTIGE_LEVEL)) || 20)

// ───────── Surnoms (style de jeu) ─────────
// Le style est calculé sur les STYLE_WINDOW_GAMES dernières parties d'un joueur, à partir de STYLE_MIN_GAMES parties.
export const STYLE_WINDOW_GAMES = Math.max(3, Math.floor(Number(process.env.STYLE_WINDOW_GAMES)) || 10)
export const STYLE_MIN_GAMES = Math.max(2, Math.floor(Number(process.env.STYLE_MIN_GAMES)) || 4)

// ───────── Revanche, paris des spectateurs, rivalités et retours ─────────
// /loup revanche : relance avec les mêmes joueurs si la dernière partie date de moins de REVANCHE_MAX_MINUTES
export const REVANCHE_MAX_MINUTES = Math.max(1, Number(process.env.REVANCHE_MAX_MINUTES) || 120)
export const REVANCHE_LOBBY_SECONDS = Math.max(5, Number(process.env.REVANCHE_LOBBY_SECONDS) || 45)
// Un joueur absent depuis plus de RETURN_DAYS jours est accueilli à son retour
export const RETURN_DAYS = Math.max(1, Number(process.env.RETURN_DAYS) || 14)
// Rivalité : chacun a voté au moins RIVALRY_MIN_VOTES fois contre l'autre • acharnement : OBSESSION_MIN_VOTES votes à sens unique (l'autre ≤ 1)
export const RIVALRY_MIN_VOTES = Math.max(2, Math.floor(Number(process.env.RIVALRY_MIN_VOTES)) || 3)
export const OBSESSION_MIN_VOTES = Math.max(3, Math.floor(Number(process.env.OBSESSION_MIN_VOTES)) || 5)
// Duo complice : au moins DUO_MIN_GAMES parties ensemble, dont DUO_MIN_WINS victoires communes (≥ DUO_MIN_RATE des parties)
export const DUO_MIN_GAMES = Math.max(2, Math.floor(Number(process.env.DUO_MIN_GAMES)) || 4)
export const DUO_MIN_WINS = Math.max(2, Math.floor(Number(process.env.DUO_MIN_WINS)) || 3)
export const DUO_MIN_RATE = Math.min(1, Math.max(0.1, Number(process.env.DUO_MIN_RATE) || 0.6))
// Un même duo ou une même rivalité n'est pas mis en scène deux fois en moins de STAGING_COOLDOWN_DAYS jours
export const STAGING_COOLDOWN_DAYS = Math.max(0, Number(process.env.STAGING_COOLDOWN_DAYS ?? 3))
