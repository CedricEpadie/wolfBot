// 🩺 Signal de vie pour Docker : un fichier horodaté est mis à jour toutes les 30 s tant que le bot est CONNECTÉ à WhatsApp.
// Le HEALTHCHECK de l'image (healthcheck.js) le lit : « healthy » = connecté, « unhealthy » = déconnecté ou en attente de liaison.
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './config.js'

export const HEARTBEAT_FILE = path.join(DATA_DIR, 'heartbeat')
const EVERY_MS = 30_000
let timer = null

const beat = () => {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(HEARTBEAT_FILE, String(Date.now()))
  } catch {}
}

export const startHeartbeat = () => {
  if (timer) return
  beat()
  timer = setInterval(beat, EVERY_MS)
  timer.unref?.() // ne retient jamais le processus à lui seul
}

export const stopHeartbeat = () => {
  if (timer) clearInterval(timer)
  timer = null
  try {
    fs.rmSync(HEARTBEAT_FILE, { force: true })
  } catch {}
}
