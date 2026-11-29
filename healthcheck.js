// 🩺 Utilisé par le HEALTHCHECK Docker : sort avec le code 0 si le bot est connecté à WhatsApp, 1 sinon.
// Le bot écrit data/heartbeat toutes les 30 s tant qu'il est connecté (voir src/health.js). Aucune dépendance.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data')
try {
  const age = Date.now() - Number(fs.readFileSync(path.join(dir, 'heartbeat'), 'utf8'))
  process.exit(age < 90_000 ? 0 : 1)
} catch {
  process.exit(1)
}
