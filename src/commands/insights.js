// 🔎 Commandes d’analyse : /loup versus (duel), /loup records (panthéon), /loup groupe (portrait du groupe).
import { P } from '../config.js'
import { say, sendInfoCard } from '../whatsapp/messaging.js'
import { norm, num } from '../utils.js'
import { ROLES } from '../game/roles.js'
import { numOf, periodStatsOf, statsOf } from '../persistence/stats.js'
import { groupSummary, recordsOf, styleInfoOf, versusOf, chatProfile } from '../persistence/insights.js'
import { compatLine, STYLE_BY_ID } from '../style.js'
import { levelOf, prestigeMark } from '../progress.js'
import { dayLabel, monthLabel, previousMonth, monthWindow, weekLabel, weekWindow } from '../periods.js'
import { plainName, textName } from '../cards/names.js'
import { versusCard, recordsCard, groupCard } from '../cards/insightCards.js'

const DAYS = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']
// Nom pour un message texte ou une légende (WhatsApp affiche tous les alphabets et les emojis)
const short = (e) => textName({ name: e.name, num: num(e.jid) }).slice(0, 20)
// Nom pour du texte DESSINÉ sur une carte (la police ne couvre pas tous les caractères : plainName les écarte)
const onCard = (e) => plainName({ name: e.name, num: num(e.jid) }).slice(0, 14)
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`

// ───────── /loup versus ─────────
// « versus @x » : toi contre @x • « versus @x @y » : @x contre @y • ajouter « semaine » : la semaine en cours (sinon depuis le début)
const showVersus = async ({ chat, me, mentioned, args }) => {
  const m = [...new Set(mentioned)]
  const weekly = args.map((a) => norm(a)).some((w) => ['semaine', 'hebdo', 'week'].includes(w))
  if (!m.length) {
    return say(chat, `⚔️ *Duel* : compare deux joueurs.\n*${P}loup versus @x* : toi contre @x\n*${P}loup versus @x @y* : @x contre @y\nAjoute *semaine* pour comparer la semaine en cours (sinon : depuis le début).`)
  }
  const [aJid, bJid] = m.length >= 2 ? m : [me.jid, m[0]]
  const idsOf = (j) => (j === me.jid ? me.ids : new Set([num(j)]))
  if (num(aJid) === num(bJid)) return say(chat, '⚔️ On ne peut pas se battre contre soi-même… Mentionne quelqu’un d’autre ! 😄')

  const win = weekly ? weekWindow() : null
  const A = idsOf(aJid)
  const B = idsOf(bJid)
  const sa = win ? periodStatsOf(chat, A, win) : statsOf(chat, A)
  const sb = win ? periodStatsOf(chat, B, win) : statsOf(chat, B)
  if (!sa || !sb) {
    const who2 = !sa && !sb ? 'aucun des deux joueurs n’a' : `${!sa ? 'le premier joueur n’a' : 'le second joueur n’a'}`
    return say(chat, `⚔️ Duel impossible : ${who2} encore joué${weekly ? ' cette semaine' : ''}.${weekly ? `\n📜 Sans *semaine*, le duel compare tout l’historique.` : ''}`)
  }
  const totalA = statsOf(chat, A)
  const totalB = statsOf(chat, B)
  const nA = numOf(chat, A)
  const nB = numOf(chat, B)
  const styleA = styleInfoOf(chat, nA)
  const styleB = styleInfoOf(chat, nB)
  const baselines = chatProfile(chat).baselines
  const compat = compatLine(styleA.id && { id: styleA.id, m: styleA.m }, styleB.id && { id: styleB.id, m: styleB.m }, baselines)
  const h = versusOf(chat, nA, nB, win)

  const lvA = levelOf(totalA.xp).level
  const lvB = levelOf(totalB.xp).level
  const rateOf = (e) => (e.played ? Math.round((100 * e.wins) / e.played) : 0)
  const cmp = (x, y) => (x > y ? 'a' : y > x ? 'b' : null)
  const rows = [
    { label: 'Niveau', a: `${lvA}${prestigeMark(totalA.prestige) ? ' ★' : ''}`, b: `${lvB}${prestigeMark(totalB.prestige) ? ' ★' : ''}`, better: cmp(totalA.prestige * 1000 + lvA, totalB.prestige * 1000 + lvB) },
    { label: 'Parties', a: `${sa.played}`, b: `${sb.played}`, better: cmp(sa.played, sb.played) },
    { label: 'Victoires', a: `${sa.wins}`, b: `${sb.wins}`, better: cmp(sa.wins, sb.wins) },
    { label: 'Taux de victoire', a: `${rateOf(sa)} %`, b: `${rateOf(sb)} %`, better: cmp(rateOf(sa), rateOf(sb)) },
    { label: 'Victoires en loup', a: `${sa.winsWolf}`, b: `${sb.winsWolf}`, better: cmp(sa.winsWolf, sb.winsWolf) },
    { label: 'Victoires en village', a: `${sa.winsVillage}`, b: `${sb.winsVillage}`, better: cmp(sa.winsVillage, sb.winsVillage) },
    { label: weekly ? 'Meilleure série' : 'Record de série', a: `${sa.bestStreak}`, b: `${sb.bestStreak}`, better: cmp(sa.bestStreak, sb.bestStreak) },
  ]
  if (weekly) rows.push({ label: 'XP de la semaine', a: `${sa.xpWeek}`, b: `${sb.xpWeek}`, better: cmp(sa.xpWeek, sb.xpWeek) })

  // Lignes du face-à-face ; nameOf = façon d’écrire les noms (texte brut pour WhatsApp, version sûre pour le dessin d’une carte)
  const togetherLines = (nameOf) => {
    const na = nameOf(sa)
    const nb = nameOf(sb)
    const lines = []
    if (!h.together) lines.push('Vous n’avez encore jamais joué ensemble.')
    else {
      lines.push(`${plural(h.together, 'partie')} jouée${h.together > 1 ? 's' : ''} ensemble.`)
      lines.push(`${na} gagne quand ${nb} perd : ${h.aOnly} fois • ${nb} : ${h.bOnly} fois • victoires communes : ${h.both}.`)
    }
    if (h.votesAB || h.votesBA) lines.push(`Accusations : ${na} → ${nb} : ${h.votesAB} vote${h.votesAB > 1 ? 's' : ''} • ${nb} → ${na} : ${h.votesBA}.`)
    return lines
  }
  const na = short(sa)
  const nb = short(sb)
  const together = togetherLines(short)

  const label = weekly ? `semaine du ${weekLabel(win)}` : 'depuis le début'
  const head = `⚔️ *Duel* — ${na} contre ${nb} (${label})`
  const text = `${head}\n\n${rows.map((r) => `${r.label} : ${r.a} ${r.better === 'a' ? '✅' : r.better === 'b' ? '▫️' : '='} ${r.b}${r.better === 'b' ? ' ✅' : ''}`).join('\n')}\n\n${together.join('\n')}${compat ? `\n\n${compat}` : ''}`
  const card = (e, t, st) => ({ name: e.name, jid: e.jid, level: levelOf(t.xp).level, prestige: t.prestige, style: st.style ? { emoji: st.style.emoji, label: st.style.label } : null })
  return sendInfoCard(chat, () => versusCard({ a: card(sa, totalA, styleA), b: card(sb, totalB, styleB), rows, together: togetherLines(onCard), compat, subtitle: label }), text, { caption: head })
}

// ───────── /loup records ─────────
const showRecords = async ({ chat }) => {
  const r = recordsOf(chat)
  const rows = [
    { icon: '🔥', title: 'Plus longue série de victoires', holder: r.streak, value: r.streak ? `${r.streak.value} d’affilée` : '', detail: '' },
    { icon: '🏅', title: 'Plus gros score (une semaine)', holder: r.week, value: r.week ? plural(r.week.wins, 'victoire') : '', detail: r.week ? `semaine du ${dayLabel(r.week.at)}` : '' },
    { icon: '🎭', title: 'Plus grand bluff (loup gagnant)', holder: r.bluff, value: r.bluff ? plural(r.bluff.value, 'vote') : '', detail: r.bluff ? `contre lui, le ${dayLabel(r.bluff.at)}` : '' },
    { icon: '👑', title: 'Plus haut niveau', holder: r.topLevel, value: r.topLevel ? `Niv. ${r.topLevel.level}${r.topLevel.prestige ? ` ★${r.topLevel.prestige > 1 ? r.topLevel.prestige : ''}` : ''}` : '', detail: '' },
    { icon: '⏳', title: 'Plus longue partie', holder: null, plain: r.longest ? `${plural(r.longest.nights, 'nuit')} • ${plural(r.longest.players, 'joueur')}` : '', detail: r.longest ? dayLabel(r.longest.at) : '' },
    { icon: '👥', title: 'Plus grosse partie', holder: null, plain: r.biggest ? plural(r.biggest.players, 'joueur') : '', detail: r.biggest ? dayLabel(r.biggest.at) : '' },
  ]
  if (!r.streak && !r.week && !r.bluff && !r.topLevel && !r.longest) return say(chat, 'Aucun record pour l’instant : lancez quelques parties ! 🐺')
  const hall = r.hall.map((h) => ({ name: h.name, jid: h.jid, prestige: h.prestige, date: dayLabel(h.at) }))
  const lines = rows
    .filter((x) => x.holder || x.plain)
    .map((x) => `${x.icon} *${x.title}* : ${x.holder ? `${short(x.holder)} — ${x.value}${x.detail ? ` (${x.detail})` : ''}` : `${x.plain}${x.detail ? ` (${x.detail})` : ''}`}`)
  const hallText = hall.length ? `\n\n⭐ *Hall des prestiges*\n${hall.map((h) => `${short(h)} — prestige ${h.prestige} (${h.date})`).join('\n')}` : '\n\n⭐ Personne n’a encore passé prestige.'
  const head = '🏛️ *Panthéon du groupe*'
  return sendInfoCard(chat, () => recordsCard({ records: rows, hall, subtitle: 'Les records à vie du groupe' }), `${head}\n\n${lines.join('\n')}${hallText}`, { caption: head })
}

// ───────── /loup groupe ─────────
const arrow = (now, before, unit = '') => {
  if (before == null || now == null) return ''
  const d = now - before
  return d === 0 ? ' (stable)' : ` (${d > 0 ? '▲ +' : '▼ −'}${Math.abs(d)}${unit})`
}

const showGroup = async ({ chat }) => {
  const s = groupSummary(chat)
  if (!s.total) return say(chat, 'Pas encore de partie dans ce groupe : lancez-en une avec *' + P + 'loup* ! 🐺')
  const style = s.style ? STYLE_BY_ID[s.style.id] : null
  const rows = [
    { icon: '📅', label: 'Vous jouez surtout', value: s.favDow ? `le ${DAYS[s.favDow]}, vers ${s.favHour} h` : 'pas encore assez de parties' },
    { icon: '👥', label: 'Joueurs par partie (moyenne)', value: `${s.avgPlayers}` },
    { icon: '🏆', label: 'Rôle le plus gagnant (10 parties minimum)', value: s.bestRole ? `${ROLES[s.bestRole.role].label} — ${s.bestRole.rate} % (${s.bestRole.games} parties)` : 'pas encore assez de parties' },
    { icon: style?.emoji || '🏷️', label: 'Style dominant', value: style ? style.label : 'pas encore de surnoms' },
  ]
  const wolf = s.wolfRate == null ? '–' : `${s.wolfRate} %`
  const tiles = [
    { value: s.total, label: s.total > 1 ? 'parties' : 'partie', color: '#7fb2ff' },
    { value: s.players, label: s.players > 1 ? 'joueurs' : 'joueur', color: '#3ddc84' },
    { value: wolf, label: 'victoires des loups', color: ROLES.loup.color },
  ]
  const now = Date.now()
  const cur = monthLabel(monthWindow(now))
  const prev = monthLabel(previousMonth(now))
  let trend = null
  if (s.month.games || s.prevMonth.games) {
    trend = {
      title: `Tendance : ${cur} / ${prev}`,
      lines: [
        `Parties : ${s.month.games}${s.prevMonth.games ? arrow(s.month.games, s.prevMonth.games) : ' (mois précédent : aucune)'}`,
        `Victoires des loups : ${s.month.wolfRate == null ? '–' : `${s.month.wolfRate} %`}${s.month.wolfRate != null && s.prevMonth.wolfRate != null ? arrow(s.month.wolfRate, s.prevMonth.wolfRate, ' pts') : ''}`,
      ],
    }
  }
  const head = `🐺 *Portrait du groupe* — ${plural(s.total, 'partie')}, ${plural(s.players, 'joueur')}`
  const text = `${head}\n\n🐺 Victoires des loups : ${wolf} • 🏡 village : ${s.villageRate ?? '–'} %\n${rows.map((r) => `${r.icon} ${r.label} : ${r.value}`).join('\n')}${trend ? `\n\n📈 *${trend.title}*\n${trend.lines.join('\n')}` : ''}`
  return sendInfoCard(chat, () => groupCard({ subtitle: 'Portrait du groupe', tiles, rows, trend }), text, { caption: head })
}

export const insightCommands = [
  { names: ['versus', 'vs', 'duel'], groupOnly: true, run: showVersus, scope: ({ args }) => (args.map((a) => norm(a)).some((w) => ['semaine', 'hebdo', 'week'].includes(w)) ? 'w' : 'g') },
  { names: ['records', 'record', 'pantheon'], groupOnly: true, run: showRecords },
  { names: ['groupe', 'group', 'portrait'], groupOnly: true, run: showGroup },
]
