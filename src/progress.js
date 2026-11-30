// ⭐ XP, niveaux et prestige. Fonctions pures (la base de données stocke seulement l’XP du cycle en cours et le nombre de prestiges).
import { XP, LEVEL_BASE_XP, LEVEL_STEP_GROWTH, PRESTIGE_LEVEL } from './config.js'

// XP d’une partie terminée
export const xpForGame = ({ won = false, role, survived = false, mayor = false }) =>
  XP.game + (won ? XP.win : 0) + (won && role === 'loup' ? XP.wolfWin : 0) + (survived ? XP.survive : 0) + (mayor ? XP.mayor : 0)

// XP nécessaire pour passer du niveau `level` au suivant
export const stepXp = (level) => LEVEL_BASE_XP + LEVEL_STEP_GROWTH * (level - 1)

// XP cumulée nécessaire pour atteindre `level` (niveau 1 = 0 XP)
export const xpToReach = (level) => (level <= 1 ? 0 : (level - 1) * LEVEL_BASE_XP + (LEVEL_STEP_GROWTH * (level - 1) * (level - 2)) / 2)

// { level, into (XP dans le niveau), need (XP pour le suivant), xp }
export const levelOf = (xp) => {
  const total = Math.max(0, Math.floor(xp || 0))
  let level = 1
  while (xpToReach(level + 1) <= total) level++
  return { level, into: total - xpToReach(level), need: stepXp(level), xp: total }
}

export const canPrestige = (xp) => levelOf(xp).level >= PRESTIGE_LEVEL

// Marque affichée à côté du niveau : « » · « ⭐ » · « ⭐2 »…
export const prestigeMark = (n) => (n > 0 ? (n === 1 ? '⭐' : `⭐${n}`) : '')
