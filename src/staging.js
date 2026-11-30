// 🎬 Mise en scène : phrases d’humour pour les rivalités, acharnements, duos complices et retours de joueurs.
// Chaque phrase ne parle que de votes et de victoires passés : aucun rôle de la partie en cours n’est jamais révélé.
import { pick } from './random.js'

const RIVALRY = [
  '⚔️ {A} et {B} sont dans la partie… et ils se sont déjà accusés {n} fois. Place au spectacle !',
  '🍿 {A} contre {B} : {n} accusations croisées au compteur. Sortez le pop-corn !',
  '🔥 Attention : {A} et {B} ont une histoire ({n} votes l’un contre l’autre). Cette partie va chauffer.',
]
const OBSESSION = [
  '🎯 {A} a voté {n} fois contre {B}… {B} ferait bien de se méfier.',
  '👀 {A} ne lâche pas {B} : {n} votes contre lui jusqu’ici. Acharnement ou flair ?',
  '🕵️ {A} a {B} dans le viseur depuis {n} votes. Cette fois, {B} s’en sortira-t-il ?',
]
const DUO = [
  '🤝 {A} et {B} ont gagné {w} parties sur {t} ensemble. Complices… ou trop complices ? 👀',
  '👯 Duo en vue : {A} et {B} ont déjà triomphé {w} fois côte à côte.',
  '✨ {A} et {B} : {w} victoires communes en {t} parties. Les autres feraient bien de les surveiller.',
]

const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (_, k) => vars[k])

// item : résultat de stagingFor() • tag : jid → texte de mention • rnd : tirage (injectable pour les tests)
export const stageLine = (item, tag, rnd = pick) => {
  const A = tag(item.a)
  const B = tag(item.b)
  if (item.kind === 'rivalry') return fill(rnd(RIVALRY), { A, B, n: item.ab + item.ba })
  if (item.kind === 'obsession') return fill(rnd(OBSESSION), { A, B, n: item.n })
  return fill(rnd(DUO), { A, B, w: item.both, t: item.together })
}

// Accueil des joueurs de retour (returningPlayers) : une ligne par joueur, 4 au plus
export const returnLines = (returning, tag) => {
  const shown = returning.slice(0, 4).map((r) => `👋 Content de te revoir ${tag(r.jid)} ! Ça faisait ${r.days} jours. Ta série de semaines repart ici${r.best >= 2 ? ` (ton record : ${r.best} semaines d’affilée)` : ''}.`)
  if (returning.length > shown.length) shown.push(`…et ${returning.length - shown.length} autre(s) retour(s) : bon retour à tous !`)
  return shown
}
