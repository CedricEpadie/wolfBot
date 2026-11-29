import { float } from './random.js'

// 🧰 Petits utilitaires génériques (aucune dépendance au jeu)

const cooldowns = new Map()

export const num = (jid) => String(jid || '').split('@')[0].split(':')[0]
export const clean = (jid) => {
  const [user, server] = String(jid || '').split('@')
  return `${user.split(':')[0]}@${server}`
}
export const tag = (jid) => '@' + num(jid)
// Aléa : voir random.js (générateur cryptographique, tirages sans biais)
export { pick, shuffle } from './random.js'
export const rand = (a, b) => a + float() * (b - a)
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const progressBar = (done, total) => '▰'.repeat(done) + '▱'.repeat(total - done)
// Retourne true si `id` est encore en attente ; sinon démarre le délai et retourne false.
export const onCooldown = (id, seconds) => {
  const now = Date.now()
  if ((cooldowns.get(id) || 0) > now) return true
  if (cooldowns.size > 1000) for (const [k, until] of cooldowns) if (until <= now) cooldowns.delete(k) // purge des délais expirés
  cooldowns.set(id, now + seconds * 1000)
  return false
}
// Secondes restantes avant la fin du délai `id` (0 s’il n’y en a pas)
export const cooldownLeft = (id) => Math.max(0, Math.ceil(((cooldowns.get(id) || 0) - Date.now()) / 1000))
