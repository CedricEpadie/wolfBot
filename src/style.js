// 🏷️ Surnoms : le style de jeu de chaque joueur, calculé sur ses dernières parties.
//
// Chaque style a une règle chiffrée : score(m, b) renvoie 0 s’il ne s’applique pas, sinon un nombre ≥ 1 d’autant plus grand que
// le style est marqué (ce qui permet de comparer deux styles entre eux). Le joueur reçoit le style au score le plus fort ; si aucun
// ne s’applique, il est « Le Joueur Régulier ». Pour éviter qu’un surnom oscille d’une partie à l’autre, on ne change de surnom que
// si l’ancien ne s’applique plus ou si le nouveau est nettement plus marqué (voir persistence/insights.js → refreshStyles).
//
//   m (métriques du joueur, voir insights.js) : games, wins, winRate, wolfGames, wolfWins, villageGames, survived, survivalRate,
//       early (éliminé dès le 1ᵉʳ jour), earlyRate, mayor, mayorRate, votes, votesRight, accuracy, received (votes reçus en étant
//       innocent), receivedPerGame, msgGames, msgPerGame, distinctRoles
//   b (références du groupe) : msgMedian (messages par partie, médiane), receivedMean (votes reçus par partie, moyenne)
//
// Pour ajouter un style : une entrée dans STYLES (id unique, emoji, label, kind, joke, score, figure, reason).
import { STYLE_MIN_GAMES } from './config.js'

const pct = (x) => Math.round(x * 100)
const num1 = (x) => String(Math.round(x * 10) / 10).replace('.', ',')
const cap = (x, hi = 3) => Math.min(hi, x)
const s = (n) => (n > 1 ? 's' : '')

export const STYLES = [
  {
    id: 'bavard', emoji: '🗣️', label: 'Le Bavard', kind: 'talk', joke: 'Impossible de lui reprendre la parole.',
    score: (m, b) => {
      if (m.msgGames < STYLE_MIN_GAMES || !(b.msgMedian > 0) || m.msgPerGame < 10) return 0
      const r = m.msgPerGame / b.msgMedian
      return r >= 1.6 ? r / 1.6 : 0
    },
    figure: (m) => `${num1(m.msgPerGame)} msg/partie`,
    reason: (m, b) => `${num1(m.msgPerGame)} messages par partie (médiane du groupe : ${num1(b.msgMedian)})`,
  },
  {
    id: 'silencieux', emoji: '🤐', label: 'Le Silencieux', kind: 'talk', joke: 'On ne l’entend plus, on le soupçonne déjà.',
    score: (m, b) => {
      if (m.msgGames < STYLE_MIN_GAMES || !(b.msgMedian >= 10)) return 0
      const r = m.msgPerGame / b.msgMedian
      return r <= 0.4 ? cap(0.4 / Math.max(r, 0.05)) : 0
    },
    figure: (m) => `${num1(m.msgPerGame)} msg/partie`,
    reason: (m, b) => `${num1(m.msgPerGame)} messages par partie (médiane du groupe : ${num1(b.msgMedian)})`,
  },
  {
    id: 'limier', emoji: '🕵️', label: 'Le Fin Limier', kind: 'vote', joke: 'Les loups feraient bien de se méfier.',
    score: (m) => (m.votes >= 5 && m.accuracy >= 0.6 ? m.accuracy / 0.6 : 0),
    figure: (m) => `${pct(m.accuracy)} % de bons votes`,
    reason: (m) => `${pct(m.accuracy)} % de ses votes sur des loups (${m.votesRight}/${m.votes})`,
  },
  {
    id: 'naif', emoji: '🙈', label: 'Le Naïf', kind: 'vote', joke: 'Il vote avec le cœur, rarement avec la tête.',
    score: (m) => (m.votes >= 6 && m.accuracy <= 0.15 ? cap(0.15 / Math.max(m.accuracy, 0.05)) : 0),
    figure: (m) => `${pct(m.accuracy)} % de bons votes`,
    reason: (m) => `seulement ${m.votesRight} bon${s(m.votesRight)} vote${s(m.votesRight)} sur ${m.votes}`,
  },
  {
    id: 'comedien', emoji: '🎭', label: 'Le Comédien', kind: 'wolf', joke: 'Le village lui confierait ses enfants.',
    score: (m) => (m.wolfGames >= 3 && m.wolfWins / m.wolfGames >= 0.67 ? m.wolfWins / m.wolfGames / 0.67 : 0),
    figure: (m) => `${m.wolfWins}/${m.wolfGames} en loup`,
    reason: (m) => `${m.wolfWins} victoire${s(m.wolfWins)} sur ${m.wolfGames} parties en loup`,
  },
  {
    id: 'maladroit', emoji: '🐺', label: 'Le Loup Maladroit', kind: 'wolf', joke: 'Les moutons commencent à lui faire pitié.',
    score: (m) => (m.wolfGames >= 3 && m.wolfWins / m.wolfGames <= 0.2 ? cap(0.2 / Math.max(m.wolfWins / m.wolfGames, 0.05)) : 0),
    figure: (m) => `${m.wolfWins}/${m.wolfGames} en loup`,
    reason: (m) => `${m.wolfWins} victoire${s(m.wolfWins)} seulement sur ${m.wolfGames} parties en loup`,
  },
  {
    id: 'survivant', emoji: '🛡️', label: 'Le Survivant', kind: 'fate', joke: 'Il en a vu d’autres, et il est toujours là.',
    score: (m) => (m.games >= STYLE_MIN_GAMES && m.survivalRate >= 0.65 ? m.survivalRate / 0.65 : 0),
    figure: (m) => `${pct(m.survivalRate)} % de survie`,
    reason: (m) => `en vie à la fin ${m.survived} fois sur ${m.games}`,
  },
  {
    id: 'martyr', emoji: '💀', label: 'Le Martyr', kind: 'fate', joke: 'Il se sacrifie pour le suspense.',
    score: (m) => (m.games >= STYLE_MIN_GAMES && m.earlyRate >= 0.4 ? m.earlyRate / 0.4 : 0),
    figure: (m) => `${pct(m.earlyRate)} % de morts précoces`,
    reason: (m) => `éliminé dès le premier jour ${m.early} fois sur ${m.games}`,
  },
  {
    id: 'politicien', emoji: '👑', label: 'Le Politicien', kind: 'role', joke: 'Il fait campagne même en dormant.',
    score: (m) => (m.games >= STYLE_MIN_GAMES && m.mayorRate >= 0.25 ? m.mayorRate / 0.25 : 0),
    figure: (m) => `maire ${pct(m.mayorRate)} % du temps`,
    reason: (m) => `maire ${m.mayor} fois sur ${m.games}`,
  },
  {
    id: 'tete', emoji: '🐑', label: 'La Tête de Turc', kind: 'fate', joke: 'Dès qu’il y a un vote, il y a son nom dedans.',
    score: (m, b) => {
      if (m.villageGames < 3 || !(b.receivedMean > 0) || m.receivedPerGame < 1.5) return 0
      const r = m.receivedPerGame / (1.6 * b.receivedMean)
      return r >= 1 ? r : 0
    },
    figure: (m) => `${num1(m.receivedPerGame)} votes reçus/partie`,
    reason: (m, b) => `${num1(m.receivedPerGame)} votes contre lui par partie, en étant innocent (le groupe : ${num1(b.receivedMean)})`,
  },
  {
    id: 'invincible', emoji: '🏆', label: 'L’Invincible', kind: 'glory', joke: 'À ce rythme, il faudra lui faire un monument.',
    score: (m) => (m.games >= 6 && m.winRate >= 0.65 ? m.winRate / 0.65 : 0),
    figure: (m) => `${pct(m.winRate)} % de victoires`,
    reason: (m) => `${m.wins} victoires sur ${m.games} parties (${pct(m.winRate)} %)`,
  },
  {
    id: 'poissard', emoji: '🌀', label: 'Le Poissard', kind: 'glory', joke: 'Les dés ne l’aiment pas, mais lui s’accroche.',
    score: (m) => (m.games >= 6 && m.winRate <= 0.2 ? cap(0.2 / Math.max(m.winRate, 0.05)) : 0),
    figure: (m) => `${pct(m.winRate)} % de victoires`,
    reason: (m) => `${m.wins} victoire${s(m.wins)} seulement sur ${m.games} parties`,
  },
  {
    id: 'cameleon', emoji: '🦎', label: 'Le Caméléon', kind: 'role', joke: 'Il a déjà été tout le monde.',
    score: (m) => (m.games >= 8 && m.distinctRoles >= 5 ? m.distinctRoles / 5 : 0),
    figure: (m) => `${m.distinctRoles} rôles différents`,
    reason: (m) => `${m.distinctRoles} rôles différents sur ses ${m.games} dernières parties`,
  },
]

// Style par défaut : aucun trait marqué
export const DEFAULT_STYLE = {
  id: 'regulier', emoji: '🎲', label: 'Le Joueur Régulier', kind: 'neutral', joke: 'Discret, constant, impossible à cerner.',
  score: () => 1,
  figure: (m) => `${pct(m.winRate)} % de victoires`,
  reason: (m) => `aucun trait marqué sur ses ${m.games} dernières parties`,
}

export const STYLE_BY_ID = Object.fromEntries([...STYLES, DEFAULT_STYLE].map((x) => [x.id, x]))

// Score d’un style pour ces métriques (0 = ne s’applique pas ; le style par défaut vaut toujours 1)
export const scoreOf = (id, m, b) => STYLE_BY_ID[id]?.score(m, b) ?? 0

// Meilleur style : { id, score } ; null si le joueur n’a pas assez de parties
export const pickStyle = (m, b) => {
  if (!m || m.games < STYLE_MIN_GAMES) return null
  let best = { id: DEFAULT_STYLE.id, score: 1 }
  let bestScore = 0
  for (const st of STYLES) {
    const sc = st.score(m, b)
    if (sc >= 1 && sc > bestScore) {
      best = { id: st.id, score: sc }
      bestScore = sc
    }
  }
  return best
}

// ───────── Duel : compatibilité de deux styles ─────────
const PAIR_LINES = {
  'bavard|silencieux': 'le choc des méthodes',
  'limier|naif': 'le flair contre la confiance aveugle',
  'comedien|limier': 'le menteur face à son pire cauchemar',
  'invincible|poissard': 'David contre Goliath… dans le mauvais sens',
  'martyr|survivant': 'la vie contre la mort, dès le premier round',
  'politicien|tete': 'le maire contre le bouc émissaire',
  'comedien|naif': 'le loup rêve de croiser un tel village',
  'bavard|limier': 'trop de mots contre une seule oreille attentive',
  'cameleon|regulier': 'mille visages contre un seul',
}
const KIND_LINES = { same: 'même terrain, mêmes armes : que le meilleur gagne', other: 'deux styles, un seul gagnant' }

// « 🗣️ Le Bavard (19 msg/partie) contre 🤐 Le Silencieux (3 msg/partie) : le choc des méthodes »
// a et b : { id, m } (style et métriques) ou null ; baselines : références du groupe. Retourne null si un style manque.
export const compatLine = (a, b, baselines) => {
  if (!a?.id || !b?.id) return null
  const A = STYLE_BY_ID[a.id]
  const B = STYLE_BY_ID[b.id]
  const key = [a.id, b.id].sort().join('|')
  const line = a.id === b.id ? 'jumeaux de style : que le meilleur gagne' : PAIR_LINES[key] || (A.kind === B.kind ? KIND_LINES.same : KIND_LINES.other)
  return `${A.emoji} ${A.label} (${A.figure(a.m, baselines)}) contre ${B.emoji} ${B.label} (${B.figure(b.m, baselines)}) : ${line}`
}
