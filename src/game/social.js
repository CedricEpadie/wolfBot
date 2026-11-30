// 🎉 Vie sociale d’une partie : ouverture (rivalités, duos, retours, paris) et clôture (résultat des paris, dernière composition).
// Tout est protégé : une erreur ici ne doit jamais empêcher une partie de démarrer ni de se terminer.
import { P, RETURN_DAYS } from '../config.js'
import { say } from '../whatsapp/messaging.js'
import { tag } from '../utils.js'
import { markStaged, returningPlayers, saveLastRoster, settleBets, stagingFor } from '../persistence/social.js'
import { returnLines, stageLine } from '../staging.js'

// Après la distribution des cartes : met en scène les rivalités et duos présents, accueille les joueurs de retour, ouvre les paris.
export const openingExtras = async (g) => {
  const lines = []
  const mentions = new Set()
  try {
    const items = stagingFor(g.key, g.players)
    for (const it of items) {
      lines.push(stageLine(it, tag))
      mentions.add(it.a).add(it.b)
    }
    markStaged(g.key, items)
    const back = returningPlayers(g.key, g.players, RETURN_DAYS)
    lines.push(...returnLines(back, tag))
    for (const r of back.slice(0, 4)) mentions.add(r.jid)
  } catch (e) {
    console.warn('[loup-garou] mise en scène impossible :', e.message)
  }
  // Paris des spectateurs : ouverts jusqu’à la fin du premier vote du village (voir day.js)
  g.bets = g.bets || []
  g.betsOpen = true
  lines.push(`🔮 *Spectateurs*, pariez sur un loup : *${P}loup parier @joueur* (je vous confirme en privé). Les paris ferment à la fin du premier vote • 🏅 *${P}loup voyants*`)
  await say(g.key, lines.join('\n\n'), [...mentions])
}

// En fin de partie : résultat des paris (annoncé) puis enregistrement de la composition (pour /loup revanche)
export const closingExtras = async (g) => {
  try {
    const results = settleBets(g)
    if (results.length) {
      const hits = results.filter((r) => r.correct)
      const shown = hits.slice(0, 5)
      const who = hits.length ? `${hits.length > 1 ? `${hits.length} ont` : '1 a'} deviné un loup : ${shown.map((h) => tag(h.jid)).join(', ')}${hits.length > shown.length ? '…' : ''}` : 'personne n’a deviné un loup !'
      await say(g.key, `🔮 *Paris des spectateurs* — ${results.length} pari${results.length > 1 ? 's' : ''} : ${who}\n🏅 *${P}loup voyants* : le classement des voyants`, shown.map((h) => h.jid))
    }
  } catch (e) {
    console.warn('[loup-garou] paris non enregistrés :', e.message)
  }
  try {
    saveLastRoster(g)
  } catch (e) {
    console.warn('[loup-garou] composition non enregistrée :', e.message)
  }
}
