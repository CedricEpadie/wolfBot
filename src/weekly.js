// 🏅 Annonce hebdomadaire : le lundi (à WEEKLY_ANNOUNCE_HOUR), le bot annonce le MVP de la semaine écoulée dans chaque groupe où l’on a joué.
// Rien n’est remis à zéro en base : la nouvelle semaine commence simplement une nouvelle fenêtre de dates (voir periods.js).
// Chaque groupe n’est annoncé qu’une fois par semaine (table week_announced) ; une annonce manquée (bot éteint) est rattrapée
// à la reconnexion, mais seule la semaine la plus récente est annoncée.
import { P, WEEKLY_ANNOUNCE_HOUR } from './config.js'
import { games } from './state.js'
import { connected } from './whatsapp/socket.js'
import { sendInfoCard } from './whatsapp/messaging.js'
import { podiumCard } from './cards/endCards.js'
import { chatsWithGames, markWeekAnnounced, weekAnnounced, weeklyMvp, weeklyTop } from './persistence/stats.js'
import { previousWeek, weekLabel, weekStart } from './periods.js'
import { num, tag } from './utils.js'

const HOUR = 3_600_000
const displayName = (e) => (e.name || '').trim() || `Joueur ${num(e.jid).slice(-4)}`

const announce = async (chat, week, mvp) => {
  const label = weekLabel(week)
  // Le MVP est en tête du podium (il peut avoir moins de victoires qu’un joueur n’ayant fait qu’une partie)
  const top = weeklyTop(chat, week, 10)
  const entries = [mvp, ...top.filter((e) => e.num !== mvp.num)]
  const head = `🏅 *MVP de la semaine* (${label})\n👑 ${tag(mvp.jid)} — ${mvp.wins} victoire${mvp.wins > 1 ? 's' : ''} / ${mvp.played} partie${mvp.played > 1 ? 's' : ''} • +${mvp.xp} XP`
  const tail = `\n\n🔄 Nouvelle semaine : les scores repartent à zéro !\n🏆 *${P}loup top* : classement de la semaine • *${P}loup top global* : depuis le début`
  const list = entries
    .slice(0, 5)
    .map((e, i) => `${['🥇', '🥈', '🥉'][i] || '▫️'} ${displayName(e)} — ${e.wins} victoire${e.wins > 1 ? 's' : ''} / ${e.played}`)
    .join('\n')
  await sendInfoCard(chat, () => podiumCard({ entries, title: 'MVP DE LA SEMAINE', subtitle: label }), `${head}\n\n${list}${tail}`, {
    caption: head + tail,
    mentions: [mvp.jid], // seul le MVP est notifié
  })
}

// Annonce les semaines échues. Retourne le nombre d’annonces envoyées.
export const announceDueWeeks = async (now = Date.now()) => {
  const current = weekStart(now)
  if (now < current + WEEKLY_ANNOUNCE_HOUR * HOUR) return 0 // pas encore l’heure d’annoncer
  const week = previousWeek(now)
  let sent = 0
  for (const chat of chatsWithGames(week)) {
    if (weekAnnounced(chat, week.start)) continue
    if (games.has(chat)) continue // partie en cours : on n’interrompt pas, nouvel essai à la prochaine vérification
    markWeekAnnounced(chat, week.start) // au plus une annonce par groupe et par semaine, même si l’envoi échoue
    const mvp = weeklyMvp(chat, week)
    if (!mvp) continue
    await announce(chat, week, mvp)
    sent++
  }
  return sent
}

let timer = null
let running = false

export const startWeekly = () => {
  if (timer) return
  const tick = async () => {
    if (running || !connected) return
    running = true
    try {
      await announceDueWeeks()
    } catch (e) {
      console.warn('[loup-garou] annonce hebdomadaire impossible :', e.message)
    } finally {
      running = false
    }
  }
  tick()
  timer = setInterval(tick, 60_000)
  timer.unref?.()
}

export const stopWeekly = () => {
  if (timer) clearInterval(timer)
  timer = null
}
