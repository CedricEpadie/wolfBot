// 🛎️ Alertes aux administrateurs du bot (ADMIN_NUMBERS dans .env) : message privé + trace dans les logs
import { sock } from './socket.js'
import { ADMIN_NUMBERS } from '../config.js'
import { onCooldown } from '../utils.js'

const ALERT_COOLDOWN_SECONDS = 300 // une même alerte au plus toutes les 5 minutes (évite le spam si le moteur oscille)

// Retourne true si au moins un administrateur a reçu le message.
export const notifyAdmins = async (text, { key = text } = {}) => {
  console.warn(`[loup-garou] ALERTE : ${text}`)
  if (!ADMIN_NUMBERS.length || !sock) return false
  if (onCooldown(`admin-alert:${key}`, ALERT_COOLDOWN_SECONDS)) return false
  let sent = false
  for (const n of ADMIN_NUMBERS) {
    try {
      await sock.sendMessage(`${n}@s.whatsapp.net`, { text })
      sent = true
    } catch (e) {
      console.warn(`[loup-garou] alerte non envoyée à ${n} :`, e.message)
    }
  }
  return sent
}
