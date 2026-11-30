// ℹ️ Commandes d’information : role, roles, regles, aide, etat, vivants, top
import { P, INFO_DELIVERY, PRESTIGE_LEVEL, ROLE_TOP_MIN_GAMES_GLOBAL, ROLE_TOP_MIN_GAMES_WEEK } from '../config.js'
import { say, sendCard, sendInfoCard } from '../whatsapp/messaging.js'
import { norm, num, onCooldown, tag } from '../utils.js'
import { games } from '../state.js'
import { numOf, passPrestige, periodStatsOf, rankOf, roleTop, statsOf, topOf, weeklyRankOf, weeklyTop } from '../persistence/stats.js'
import { rivalsOf, styleInfoOf, titleStats } from '../persistence/insights.js'
import { titleProgress } from '../titles.js'
import { levelOf, prestigeMark, xpToReach } from '../progress.js'
import { weekLabel, weekWindow } from '../periods.js'
import { recentRoles } from '../persistence/roleHistory.js'
import { rulesCard, rolesCard, compositionCard } from '../cards/infoCards.js'
import { podiumCard } from '../cards/endCards.js'
import { statsCard } from '../cards/statsCard.js'
import { ROLES } from '../game/roles.js'
import { findPlayer, jidsOf, listOf, living } from '../game/players.js'
import { roleCardFor } from '../cards/roleCard.js'
import { RULES, ROLES_TEXT, HELP } from './texts.js'

const resendRole = async ({ chat, isGroup, me }) => {
  let game = null
  for (const g of games.values()) if (g.players.some((p) => p.role) && findPlayer(g, me.ids)) game = g
  if (!game) return say(chat, 'Je ne te trouve dans aucune partie en cours (ou les cartes ne sont pas encore distribuées).')
  if (onCooldown(`role:${num(me.jid)}`, 10)) return say(chat, '⏳ Patiente quelques secondes avant de redemander ta carte.')
  const p = findPlayer(game, me.ids)
  const c = roleCardFor(game, p)
  const r = await sendCard(p, c.render, c.text, c.caption)
  if (!isGroup) return r.ok ? undefined : say(chat, `Impossible de t’envoyer ta carte pour le moment.\n🔧 ${r.error}`)
  return say(
    chat,
    r.ok ? `📩 ${tag(me.jid)} : carte renvoyée en privé.` : `Impossible de t’écrire en privé : envoie-moi d’abord un message en privé, puis *${P}loup role*.\n🔧 ${r.error}`,
    [me.jid]
  )
}

// Rôles : une carte pour les pouvoirs, une pour la composition (ou un seul texte si les images sont désactivées)
const sendRoles = async ({ chat }) => {
  if (INFO_DELIVERY === 'text') return say(chat, ROLES_TEXT())
  const ok = await sendInfoCard(chat, rolesCard, ROLES_TEXT(), { caption: '🎭 *Les rôles du Loup-Garou*' })
  if (ok) await sendInfoCard(chat, () => compositionCard(), '', { caption: '📊 *Composition selon le nombre de joueurs*' })
}

// Nom lisible d’une entrée du classement (sans mention : /top ne doit notifier personne)
const displayName = (e) => (e.name || '').trim() || `Joueur ${num(e.jid).slice(-4)}`

// Arguments de /top et /stats : « global » (depuis le début) et, pour /top, « loup » ou « villageois » (classement par camp)
const parseScope = (args = []) => {
  const w = args.map((a) => norm(a)).filter(Boolean)
  const global = w.some((x) => ['global', 'globale', 'total', 'tout'].includes(x))
  const camp = w.some((x) => /^loups?$/.test(x)) ? 'loup' : w.some((x) => /^villag/.test(x)) ? 'village' : null
  return { global, camp }
}
const MEDALS = ['🥇', '🥈', '🥉']

// /loup top : classement de la SEMAINE • top global : depuis le début • top loup / top villageois : meilleurs par camp (taux de victoire)
const showTop = async ({ chat, args }) => {
  const { global, camp } = parseScope(args)
  const win = global ? null : weekWindow()
  const label = global ? 'depuis le début' : weekLabel(win)
  const globalHint = global ? '' : `\n\n📜 *${P}loup top global* : classement depuis le début`

  if (camp) {
    const minGames = global ? ROLE_TOP_MIN_GAMES_GLOBAL : ROLE_TOP_MIN_GAMES_WEEK
    const entries = roleTop(chat, camp, { window: win, minGames })
    const name = camp === 'loup' ? 'loups' : 'villageois'
    if (!entries.length) return say(chat, `Pas encore de classement des ${name}${global ? '' : ' cette semaine'} : il faut au moins ${minGames} parties dans ce camp.${globalHint}`)
    const icon = camp === 'loup' ? '🐺' : '🏡'
    const lines = entries.map((e, i) => `${MEDALS[i] || '▫️'} ${displayName(e)} — ${Math.round((100 * e.wins) / e.played)} % (${e.wins} victoire${e.wins > 1 ? 's' : ''} / ${e.played})`)
    const head = `${icon} *Meilleurs ${name}* (${label}) — taux de victoire, minimum ${minGames} parties`
    return sendInfoCard(chat, () => podiumCard({ entries, title: camp === 'loup' ? 'MEILLEURS LOUPS' : 'MEILLEURS VILLAGEOIS', subtitle: `${label} • min. ${minGames} parties` }), `${head}\n\n${lines.join('\n')}${globalHint}`, { caption: head })
  }

  const sorted = global ? topOf(chat, 10, { includeZero: true }) : weeklyTop(chat, win, 10)
  if (!sorted.length) {
    return say(chat, global ? 'Aucune partie jouée pour l’instant. Lancez-en une ! 🐺' : `Personne n’a encore joué cette semaine (${label}). Lancez une partie avec *${P}loup* ! 🐺${globalHint}`)
  }
  const head = global ? '🏆 *Classement global du Loup-Garou* (depuis le début)' : `🏆 *Classement de la semaine* (${label})`
  const text = `${head}\n\n${sorted.map((e, i) => `${MEDALS[i] || '▫️'} ${displayName(e)} — ${e.wins} victoire(s) / ${e.played} partie(s)`).join('\n')}\n\n📈 *${P}loup stats* : tes statistiques${globalHint}`
  // Aucune mention : l’image et le texte de repli n’alertent pas tout le groupe
  await sendInfoCard(chat, () => podiumCard({ entries: sorted, title: global ? 'CLASSEMENT GLOBAL' : 'CLASSEMENT DE LA SEMAINE', subtitle: global ? 'Depuis le début' : label }), text, { caption: head })
}

// Statistiques d’un joueur : le sien ou celui qu’on mentionne (« /loup stats @x »), de la SEMAINE par défaut, « stats global » depuis le début
const showStats = async ({ chat, me, mentioned, args }) => {
  const { global } = parseScope(args)
  const target = mentioned[0]
  const ids = target ? new Set([num(target)]) : me.ids
  const total = statsOf(chat, ids)
  const who = target || me.jid
  if (!total) return say(chat, `📈 ${tag(who)} n’a pas encore terminé de partie ici. Lancez-en une avec *${P}loup* !`, [who])
  const lv = levelOf(total.xp)
  const win = weekWindow()
  const label = global ? 'Depuis le début' : weekLabel(win)
  const e = global ? total : periodStatsOf(chat, ids, win)
  if (!e) {
    return say(chat, `📈 ${tag(who)} n’a pas encore joué cette semaine (${label}).\n⭐ Niveau *${lv.level}*${prestigeMark(total.prestige)}\n📜 *${P}loup stats global* : statistiques depuis le début`, [who])
  }
  const rank = global ? rankOf(chat, ids) : weeklyRankOf(chat, ids, win)
  const rate = Math.round((e.wins / e.played) * 100)
  const roles = Object.entries(e.roles)
    .sort((a, b) => b[1] - a[1])
    .map(([r, k]) => `${ROLES[r]?.emoji || '❔'} ×${k}`)
    .join('  ')
  const text =
    `📈 *Statistiques de ${tag(who)}* — ${global ? 'depuis le début' : `semaine du ${label}`}\n\n` +
    `⭐ Niveau *${lv.level}*${prestigeMark(total.prestige)} (${lv.into} / ${lv.need} XP)${global ? '' : ` • +${e.xpWeek} XP cette semaine`}\n` +
    (rank ? `🏅 Classement ${global ? 'du groupe' : 'de la semaine'} : n° ${rank.rank} sur ${rank.total}\n` : '') +
    `🎮 Parties : *${e.played}* • 🏆 Victoires : *${e.wins}* (${rate} %)\n` +
    `🐺 Victoires en loup : ${e.winsWolf} • 🏡 en village : ${e.winsVillage}\n` +
    `🔥 Série en cours : ${e.streak} (${global ? 'record' : 'meilleure de la semaine'} : ${e.bestStreak})\n` +
    `🫀 Survivant : ${e.survived} fois • 👑 Maire : ${e.mayor} fois\n` +
    `🎭 Rôles joués : ${roles}` +
    (global ? '' : `\n\n📜 *${P}loup stats global* : depuis le début`)
  const probe = { ids, num: [...ids][0] }
  const recent = recentRoles(chat, [probe], 6).get(probe) || []

  // Surnom, titres, bête noire et victime (calculés à partir du journal des parties et des votes)
  const pn = numOf(chat, ids)
  const si = styleInfoOf(chat, pn)
  const titles = titleProgress(titleStats(chat, pn))
  const rivals = rivalsOf(chat, pn)
  const identity = { style: si.style ? { emoji: si.style.emoji, label: si.style.label, reason: si.reason } : null, pending: si.style ? null : { games: si.games, need: si.need }, titles }
  const extra = [
    si.style ? `🏷️ Surnom : ${si.style.emoji} *${si.style.label}* — ${si.reason}` : `🏷️ Surnom : encore ${Math.max(1, si.need - si.games)} partie(s) pour le découvrir (${si.games}/${si.need})`,
    titles.earned.length ? `🎖️ Titres : ${titles.earned.map((t) => t.label).join(', ')}` : '',
    titles.next ? `🎯 Prochain titre : ${titles.next.label} (${titles.next.have}/${titles.next.need} ${titles.next.what})` : '',
  ]
  const rivalLines = [
    rivals.nemesis ? `😈 Bête noire : ${displayName(rivals.nemesis)} — ${rivals.nemesis.n} votes contre toi${rivals.nemesis.wrong ? `, dont ${rivals.nemesis.wrong} à tort` : ''}` : '',
    rivals.target ? `🎯 Ta cible favorite : ${displayName(rivals.target)} — ${rivals.target.n} votes` : '',
    rivals.unmasked ? `🕵️ Loup le plus démasqué : ${displayName(rivals.unmasked)} — ${rivals.unmasked.n} fois` : '',
  ]
  const more = [...extra, ...rivalLines].filter(Boolean).join('\n')
  // Les noms de la bête noire et de la victime sont écrits sans mention : personne n’est notifié
  const caption = `📈 *Statistiques de ${tag(who)}*${rivalLines.some(Boolean) ? `\n\n${rivalLines.filter(Boolean).join('\n')}` : ''}`
  return sendInfoCard(chat, () => statsCard({ entry: e, rank, recent, level: lv, prestige: total.prestige, period: global ? 'global' : 'week', periodLabel: label, identity }), `${text}\n\n${more}`, { caption, mentions: [who] })
}

// Prestige : à partir du niveau PRESTIGE_LEVEL, retour au niveau 1 avec une étoile de plus (victoires et statistiques conservées)
const showPrestige = async ({ chat, me, args }) => {
  const e = statsOf(chat, me.ids)
  if (!e) return say(chat, `⭐ Tu n’as pas encore terminé de partie ici : le prestige se débloque au niveau ${PRESTIGE_LEVEL}.`)
  const lv = levelOf(e.xp)
  if (lv.level < PRESTIGE_LEVEL) {
    return say(chat, `⭐ *Prestige* : dès le niveau ${PRESTIGE_LEVEL}. Tu es niveau *${lv.level}*${prestigeMark(e.prestige)} — encore *${xpToReach(PRESTIGE_LEVEL) - lv.xp} XP* à gagner.`)
  }
  const confirmed = args.map((a) => norm(a)).some((w) => ['oui', 'confirmer', 'confirme', 'ok'].includes(w))
  if (!confirmed) {
    return say(chat, `⭐ ${tag(me.jid)}, tu peux passer *prestige* ! Tu repars au niveau 1 avec une étoile de plus (${prestigeMark(e.prestige + 1)}). Tes victoires et tes statistiques sont conservées.\nPour confirmer : *${P}loup prestige oui*`, [me.jid])
  }
  const r = passPrestige(chat, me.ids)
  if (!r) return say(chat, 'Impossible de passer prestige pour le moment.')
  return say(chat, `🌟 ${tag(me.jid)} passe *PRESTIGE ${r.prestige}* ${prestigeMark(r.prestige)} ! Retour au niveau 1 : l’étoile reste à côté de ton nom. 👏`, [me.jid])
}

const showState = ({ chat, g }) => {
  if (!g) return say(chat, `Aucune partie en cours. Lance-en une avec *${P}loup*.`)
  const phaseLabel = { lobby: '🚪 Salle d’attente', roles: '🎴 Distribution des cartes', night: `🌙 Nuit ${g.nightNo}`, day: `☀️ Jour ${g.nightNo} — débat`, vote: `🗳️ Jour ${g.nightNo} — vote`, hunter: '🏹 Tir du chasseur', mayor: '👑 Élection du maire', tie: '⚖️ Égalité : le maire tranche', succession: '👑 Succession du maire' }[g.phase] || g.phase
  const left = g.deadline ? Math.max(0, Math.ceil((g.deadline - Date.now()) / 1000)) : null
  const dead = g.players.filter((p) => !p.alive)
  return say(
    chat,
    `📊 *État de la partie*\n\n🧭 ${phaseLabel}\n👥 En vie (${living(g).length}/${g.players.length}) : ${listOf(living(g))}\n` +
      (g.mayor ? `👑 Maire : ${tag(g.mayor.jid)}\n` : '') +
      (dead.length ? `💀 Morts : ${listOf(dead)}\n` : '') +
      (left !== null && g.phase !== 'night' ? `⏱️ Temps restant : *${left} s*\n` : ''),
    jidsOf(g.players)
  )
}

const showAlive = ({ chat, g }) => {
  if (!g) return say(chat, 'Aucune partie en cours.')
  const list = g.phase === 'lobby' ? g.players : living(g)
  return say(chat, `👥 *${g.phase === 'lobby' ? 'Inscrits' : 'Joueurs en vie'}* (${list.length})\n${list.map((p, i) => `${i + 1}. ${tag(p.jid)}${p === g.mayor ? ' 👑' : ''}`).join('\n')}`, jidsOf(list))
}

export const infoCommands = [
  { names: ['role', 'carte'], run: resendRole },
  { names: ['roles'], run: sendRoles },
  { names: ['regles', 'regle', 'rules'], run: ({ chat }) => sendInfoCard(chat, rulesCard, RULES(), { caption: '📖 *Règles du Loup-Garou*' }) },
  { names: ['aide', 'help'], run: ({ chat }) => say(chat, HELP()) },
  { names: ['top'], groupOnly: true, run: showTop, scope: ({ args }) => { const { global, camp } = parseScope(args); return `${global ? 'g' : 'w'}${camp || ''}` } },
  { names: ['stats', 'stat', 'profil'], groupOnly: true, run: showStats, scope: ({ args }) => (parseScope(args).global ? 'g' : 'w') },
  { names: ['prestige'], groupOnly: true, run: showPrestige },
  { names: ['etat', 'statut'], groupOnly: true, run: showState },
  { names: ['vivants', 'liste'], groupOnly: true, run: showAlive },
]
