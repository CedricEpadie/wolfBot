// 🚪 Salle d’attente : ouvrir une partie, rejoindre, lancer, annuler
import { P, MIN_PLAYERS, MAX_PLAYERS, LOBBY_SECONDS, REVANCHE_LOBBY_SECONDS, REVANCHE_MAX_MINUTES } from '../config.js'
import { say } from '../whatsapp/messaging.js'
import { isBotAdmin } from '../whatsapp/group.js'
import { sock } from '../whatsapp/socket.js'
import { num, tag } from '../utils.js'
import { lastRosterOf } from '../persistence/social.js'
import { tell } from '../game/narrator.js'
import { games } from '../state.js'
import { findPlayer, hasId, jidsOf, listOf, toPlayer } from '../game/players.js'
import { ROLES, ROLE_ORDER } from '../game/roles.js'
import { waitStep } from '../game/timers.js'
import { beginGame } from '../game/flow.js'
import { abort } from '../game/lifecycle.js'

const logError = (e) => console.error('[loup-garou]', e)

// Crée la salle d’attente d’un groupe et lance son compte à rebours (départ automatique à la fin).
// intro(warn) construit le message d’ouverture ; avoidWolves : loups de la partie précédente (revanche : on en tire d’autres).
const startLobby = async ({ key, starter, players, seconds, marks, intro, mentions, avoidWolves = null }) => {
  const created = { key, phase: 'lobby', starter, players, timer: null, ticks: [], deadline: 0, prompts: new Map() }
  if (avoidWolves) created.avoidWolves = avoidWolves
  games.set(key, created)
  const admin = await isBotAdmin(key)
  const warn = admin === false ? `\n⚠️ Je ne suis pas *admin* : je ne pourrai pas fermer le groupe la nuit. Faites-moi admin !` : ''
  waitStep(created, seconds, {
    marks,
    tick: (m) =>
      say(key, `⏳ Départ dans *${m} s* — ${created.players.length}/${MAX_PLAYERS} joueurs (minimum ${MIN_PLAYERS}).\n👥 ${listOf(created.players)}\n➡️ Rejoindre : *${P}loup join*`, jidsOf(created.players)),
  })
    .then(() => {
      if (games.get(key) === created && created.phase === 'lobby') return beginGame(key)
    })
    .catch(logError)
  return say(key, intro(warn), mentions)
}

// « /loup » seul : ouvre une partie dans le groupe
export const openGame = {
  names: [],
  groupOnly: true,
  run: async ({ chat: key, me, g }) => {
    if (g) {
      return say(
        key,
        g.phase === 'lobby'
          ? `⏳ Une partie attend des joueurs (${g.players.length}/${MAX_PLAYERS}). Rejoins-la avec *${P}loup join* !`
          : '⚠️ Une partie est déjà en cours dans ce groupe.'
      )
    }
    const starter = toPlayer(me)
    return startLobby({
      key,
      starter,
      players: [starter],
      seconds: LOBBY_SECONDS,
      marks: [90, 60, 30, 10],
      mentions: [me.jid],
      intro: (warn) =>
        `${tell('lobbyIntro')}\n\n` +
        `🎭 Rôles : ${ROLE_ORDER.map((r) => ROLES[r].emoji).join(' ')} (*${P}loup roles*)\n` +
        `👥 Joueurs (1/${MAX_PLAYERS}, minimum ${MIN_PLAYERS}) : ${tag(me.jid)}\n` +
        `➡️ Rejoindre : *${P}loup join*\n▶️ Lancer : *${P}loup go* (lanceur), sinon départ automatique dans *${LOBBY_SECONDS} s*\n` +
        `📖 Règles : *${P}loup regles*${warn}`,
    })
  },
}

// Membres actuels du groupe (numéros), ou null si la liste est indisponible
const membersOf = async (chat) => {
  try {
    const meta = await sock.groupMetadata(chat)
    const ids = new Set()
    for (const p of meta?.participants || []) for (const x of [p.id, p.lid, p.phoneNumber, p.jid]) if (x) ids.add(num(x))
    return ids.size ? ids : null
  } catch {
    return null
  }
}

// « /loup revanche » : relance avec les mêmes joueurs (ceux encore dans le groupe), cartes redistribuées, d’autres loups
const revanche = async ({ chat, g, me }) => {
  if (g) {
    return say(chat, g.phase === 'lobby' ? `⏳ Une partie attend déjà des joueurs (${g.players.length}/${MAX_PLAYERS}). Rejoins-la avec *${P}loup join* !` : '⚠️ Une partie est déjà en cours dans ce groupe.')
  }
  const last = lastRosterOf(chat)
  if (!last || Date.now() - last.at > REVANCHE_MAX_MINUTES * 60_000) {
    return say(chat, `🔁 Pas de partie récente à rejouer (moins de ${REVANCHE_MAX_MINUTES} min). Lance-en une avec *${P}loup* !`)
  }
  if (!last.players.some((p) => hasId(p, me.ids))) {
    return say(chat, `🔁 Seuls les joueurs de la dernière partie peuvent demander la revanche. Lance plutôt une nouvelle partie avec *${P}loup*, ou attends que la salle s’ouvre.`)
  }
  const present = await membersOf(chat)
  const starter = toPlayer(me)
  const others = last.players
    .filter((p) => !hasId(p, me.ids) && (!present || [...p.ids].some((i) => present.has(i))))
    .slice(0, MAX_PLAYERS - 1)
    .map((p) => ({ num: p.num, jid: p.jid, dm: p.dm, ids: p.ids, name: p.name, role: null, alive: true }))
  const players = [starter, ...others]
  return startLobby({
    key: chat,
    starter,
    players,
    seconds: REVANCHE_LOBBY_SECONDS,
    marks: [30, 10],
    avoidWolves: last.wolves,
    mentions: jidsOf(players),
    intro: (warn) =>
      `🔁 *REVANCHE !* ${players.length} joueur${players.length > 1 ? 's' : ''} de la dernière partie ${players.length > 1 ? 'sont déjà inscrits' : 'est déjà inscrit'} :\n👥 ${listOf(players)}\n\n` +
      `🎲 Les cartes sont redistribuées : d’autres loups cette fois !\n` +
      `▶️ Départ dans *${REVANCHE_LOBBY_SECONDS} s*, ou *${P}loup go* (lanceur)\n🚪 Absent ? *${P}loup quitter* • ➕ Un nouveau ? *${P}loup join*${warn}`,
  })
}

// « /loup quitter » : sort de la salle d’attente (le lanceur passe la main au joueur suivant)
const leave = async ({ chat, g, me }) => {
  if (!g || g.phase !== 'lobby') return say(chat, 'On ne peut quitter que pendant l’attente des joueurs.')
  const p = findPlayer(g, me.ids)
  if (!p) return say(chat, 'Tu n’es pas dans la partie 😉')
  g.players = g.players.filter((x) => x !== p)
  if (!g.players.length) {
    await abort(g)
    return say(chat, `🚪 ${tag(me.jid)} quitte la partie. Plus personne : salle fermée.`, [me.jid])
  }
  const handover = g.starter === p
  if (handover) g.starter = g.players[0]
  return say(chat, `🚪 ${tag(me.jid)} quitte la partie (${g.players.length}/${MAX_PLAYERS}).${handover ? `\n▶️ ${tag(g.starter.jid)} devient le lanceur.` : ''}`, [me.jid, ...(handover ? [g.starter.jid] : [])])
}

const join = async ({ chat, g, me }) => {
  if (!g) return say(chat, `Aucune partie ouverte. Lance-en une avec *${P}loup*.`)
  if (g.phase !== 'lobby') return say(chat, 'La partie a déjà commencé, rendez-vous à la prochaine ! 😉')
  if (findPlayer(g, me.ids)) return say(chat, 'Tu es déjà dans la partie 😉')
  if (g.players.length >= MAX_PLAYERS) return say(chat, `La partie est complète (${MAX_PLAYERS} joueurs max).`)
  g.players.push(toPlayer(me))
  const missing = MIN_PLAYERS - g.players.length
  await say(
    chat,
    `✅ ${tag(me.jid)} rejoint la partie ! (${g.players.length}/${MAX_PLAYERS})\n👥 ${listOf(g.players)}\n` +
      (missing > 0 ? `⏳ Il manque encore *${missing}* joueur(s) pour démarrer.` : `✅ Assez de joueurs ! Le lanceur peut taper *${P}loup go*.`),
    jidsOf(g.players)
  )
  if (g.players.length >= MAX_PLAYERS) {
    await say(chat, '🚪 Salle complète : on démarre tout de suite !')
    beginGame(chat).catch(logError)
  }
}

const go = async ({ chat, g, isStarter }) => {
  if (!g || g.phase !== 'lobby') return say(chat, 'Aucune partie en attente de lancement.')
  if (!isStarter) return say(chat, 'Seul le lanceur peut démarrer la partie 😉')
  beginGame(chat, true).catch(logError)
}

const stop = async ({ chat, g, isStarter }) => {
  if (!g) return say(chat, 'Aucune partie en cours.')
  if (!isStarter) return say(chat, 'Seul le lanceur peut annuler la partie 😉')
  await abort(g)
  return say(chat, '🛑 Partie annulée par le lanceur.' + (g.phase !== 'lobby' ? ' Le groupe est rouvert.' : ''))
}

export const lobbyCommands = [
  { names: ['join', 'rejoindre'], groupOnly: true, run: join },
  { names: ['go', 'start', 'lancer'], groupOnly: true, run: go },
  { names: ['stop', 'fin'], groupOnly: true, run: stop },
  { names: ['revanche', 'rejouer'], groupOnly: true, run: revanche },
  { names: ['quitter', 'leave'], groupOnly: true, run: leave },
]
