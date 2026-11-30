// 📅 Semaines : du lundi 00:00 au dimanche 23:59, dans le fuseau TIMEZONE (changements d’heure gérés).
// Une « semaine » n’est qu’une fenêtre [start, end[ en millisecondes sur le journal des parties : aucune remise à zéro en base.
import { TIMEZONE } from './config.js'

const DAY = 86_400_000
const formats = new Map()

// Fuseau invalide dans le .env : on retombe sur UTC plutôt que de planter
const validZone = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    console.warn(`[loup-garou] fuseau horaire inconnu « ${tz} » : UTC utilisé (corrige TIMEZONE dans .env).`)
    return 'UTC'
  }
}
const ZONE = validZone(TIMEZONE)

// Date locale (année, mois, jour, heure…) d’un instant dans le fuseau tz
const parts = (ts, tz) => {
  let fmt = formats.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    formats.set(tz, fmt)
  }
  const o = {}
  for (const p of fmt.formatToParts(new Date(ts))) if (p.type !== 'literal') o[p.type] = Number(p.value)
  return o
}

// Décalage (ms) du fuseau tz par rapport à UTC à l’instant ts
const offsetAt = (ts, tz) => {
  const p = parts(ts, tz)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000
}

// Début (lundi 00:00 local) de la semaine qui contient ts
export const weekStart = (ts = Date.now(), tz = ZONE) => {
  const p = parts(ts, tz)
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() // 0 = dimanche
  const localMidnight = Date.UTC(p.year, p.month - 1, p.day - ((dow + 6) % 7))
  const guess = localMidnight - offsetAt(ts, tz)
  return localMidnight - offsetAt(guess, tz) // 2ᵉ passage : correct si un changement d’heure tombe dans la semaine
}

// Fenêtre { start, end } de la semaine qui contient ts (end exclu = lundi suivant 00:00 local)
export const weekWindow = (ts = Date.now(), tz = ZONE) => {
  const start = weekStart(ts, tz)
  return { start, end: weekStart(start + 7.5 * DAY, tz) }
}

// Semaine précédente
export const previousWeek = (ts = Date.now(), tz = ZONE) => weekWindow(weekStart(ts, tz) - 1, tz)

// « 23 nov. – 29 nov. »
export const weekLabel = (w, tz = ZONE) => {
  const f = new Intl.DateTimeFormat('fr-FR', { timeZone: tz, day: 'numeric', month: 'short' })
  return `${f.format(w.start)} – ${f.format(w.end - 1)}`
}

// Heure locale (0-23) d’un instant
export const hourOf = (ts, tz = ZONE) => parts(ts, tz).hour

// Jour de la semaine local (1 = lundi … 7 = dimanche) et heure locale (0-23) d’un instant
export const dayHourOf = (ts, tz = ZONE) => {
  const p = parts(ts, tz)
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()
  return { dow: dow === 0 ? 7 : dow, hour: p.hour }
}

// Minuit local du jour (y, m, d) en millisecondes (m = 1…12 ; d peut déborder : 1er du mois suivant = d 1 de m + 1)
const localMidnight = (y, m, d, tz) => {
  const naive = Date.UTC(y, m - 1, d)
  const guess = naive - offsetAt(naive, tz)
  return naive - offsetAt(guess, tz)
}

// Fenêtre { start, end } du mois qui contient ts (1er 00:00 local → 1er du mois suivant 00:00 local)
export const monthWindow = (ts = Date.now(), tz = ZONE) => {
  const p = parts(ts, tz)
  return { start: localMidnight(p.year, p.month, 1, tz), end: localMidnight(p.year, p.month + 1, 1, tz) }
}

// Mois précédent
export const previousMonth = (ts = Date.now(), tz = ZONE) => monthWindow(monthWindow(ts, tz).start - 1, tz)

// « novembre 2026 »
export const monthLabel = (w, tz = ZONE) => new Intl.DateTimeFormat('fr-FR', { timeZone: tz, month: 'long', year: 'numeric' }).format(w.start + 3_600_000 * 12)

// « 3 nov. »
export const dayLabel = (ts, tz = ZONE) => new Intl.DateTimeFormat('fr-FR', { timeZone: tz, day: 'numeric', month: 'short' }).format(ts)
