// 🏁 Fin de partie : victoire, statistiques, annulation
import { P } from '../config.js'
import { say, sendInfoCard } from '../whatsapp/messaging.js'
import { lockGroup } from '../whatsapp/group.js'
import { tag } from '../utils.js'
import { alive, jidsOf, listOf, living } from './players.js'
import { stopTimers } from './timers.js'
import { games } from '../state.js'
import { ROLES, didWin } from './roles.js'
import { endWolfGroup } from './wolfGroup.js'
import { endDeadGroup } from './deadGroup.js'
import { recordGame, weeklyTop } from '../persistence/stats.js'
import { refreshStyles } from '../persistence/insights.js'
import { closingExtras } from './social.js'
import { STYLE_BY_ID } from '../style.js'
import { weekLabel, weekWindow } from '../periods.js'
import { recapCard, podiumCard } from '../cards/endCards.js'
import { clearSave } from '../persistence/saves.js'
import { tell } from './narrator.js'

// ───────── Fin de partie ─────────
export const winnerOf = (g) => {
  const alivePl = living(g)
  if (!alivePl.length) return 'egalite'
  const wolves = alivePl.filter((p) => p.role === 'loup').length
  if (wolves === 0) return 'village'
  if (wolves >= alivePl.length - wolves) return 'loups'
  return null
}

export const finish = async (g, winner) => {
  if (!alive(g)) return
  g.over = true
  stopTimers(g)
  games.delete(g.key)
  clearSave(g.key)
  if (g.locked) await lockGroup(g, false)

  const progress = recordGame(g, winner) // statistiques persistantes (base SQLite) + XP gagnée par chacun

  const winners = g.players.filter((p) => didWin(p.role, winner))
  const title = tell(winner === 'village' ? 'winVillage' : winner === 'loups' ? 'winWolves' : 'winDraw')
  const outro = `🏆 *${P}loup top* : classement • 📈 *${P}loup stats* : tes statistiques • Rejouer : *${P}loup* • 🔁 Même équipe : *${P}loup revanche*`

  // Texte de repli (INFO_DELIVERY=text ou image impossible) : le récap des rôles en liste
  const recap = g.players
    .map((p) => `${ROLES[p.role].emoji} ${tag(p.jid)} — ${ROLES[p.role].label}${p.alive ? '' : ' 💀'}${p.wasMayor ? ' 👑' : ''}`)
    .join('\n')
  const fallback = `🏁 *FIN DE PARTIE*\n\n${title}\n\n🎭 *Les rôles*\n${recap}\n\n${outro}`
  const caption = `🏁 *FIN DE PARTIE*\n\n${title}\n\n${winners.length ? `🏆 Vainqueur(s) : ${listOf(winners)}` : '💀 Aucun vainqueur'}\n\n${outro}`

  await sendInfoCard(g.key, () => recapCard(g, winner), fallback, { caption, mentions: jidsOf(g.players) })

  // Podium de la semaine (classement à jour, « +1 » pour les gagnants de cette partie)
  const week = weekWindow()
  const top = weeklyTop(g.key, week, 10)
  if (top.length) {
    await sendInfoCard(g.key, () => podiumCard({ entries: top, gained: new Set(winners.map((p) => p.jid)), title: 'CLASSEMENT DE LA SEMAINE', subtitle: weekLabel(week) }), '', {
      caption: `🏆 *Classement de la semaine* (${weekLabel(week)})`,
    })
  }

  // Progression : seuls ceux qui passent un niveau (ou débloquent le prestige) sont mentionnés
  const ups = progress.filter((x) => x.level > x.levelBefore)
  const ready = progress.filter((x) => x.readyPrestige)
  if (ups.length || ready.length) {
    const lines = [
      ...ups.map((x) => `⬆️ ${tag(x.jid)} passe *niveau ${x.level}* (+${x.gain} XP)`),
      ...ready.map((x) => `⭐ ${tag(x.jid)} peut passer *prestige* : *${P}loup prestige*`),
    ]
    await say(g.key, lines.join('\n'), [...new Set([...ups, ...ready].map((x) => x.jid))])
  }

  // Surnoms : annonce les nouveaux surnoms et les changements de style, avec la raison chiffrée (au plus 4 lignes, seuls ces joueurs sont mentionnés).
  // Protégé : une erreur ici ne doit jamais empêcher la fermeture des groupes de la partie.
  try {
    const changes = refreshStyles(g.key, progress.map((x) => x.num))
    if (changes.length) {
      const shown = changes.slice(0, 4)
      const lines = shown.map((c) => {
        const to = STYLE_BY_ID[c.to]
        return c.first
          ? `🏷️ ${tag(c.jid)} reçoit le surnom ${to.emoji} *${to.label}* — ${c.reason}. ${to.joke}`
          : `🔄 ${tag(c.jid)} : « ${STYLE_BY_ID[c.from]?.label || 'son ancien style'} » devient ${to.emoji} *${to.label}* — ${c.reason}. ${to.joke}`
      })
      if (changes.length > shown.length) lines.push(`…et ${changes.length - shown.length} autre(s) surnom(s) : *${P}loup stats* pour découvrir le tien.`)
      await say(g.key, lines.join('\n'), shown.map((c) => c.jid))
    }
  } catch (e) {
    console.warn('[loup-garou] surnoms non mis à jour :', e.message)
  }
  await closingExtras(g) // résultat des paris des spectateurs, composition gardée pour /loup revanche
  await Promise.all([endWolfGroup(g), endDeadGroup(g)])
}

export const abort = async (g) => {
  g.aborted = true
  stopTimers(g)
  games.delete(g.key)
  clearSave(g.key)
  g.finishStep?.()
  if (g.locked) await lockGroup(g, false)
  await Promise.all([endWolfGroup(g, { quick: true }), endDeadGroup(g, { quick: true })])
}
