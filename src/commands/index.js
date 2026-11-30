// 🕹️ Aiguillage des commandes « /loup … » via un registre.
//
// Pour AJOUTER une commande : l’écrire dans info.js / lobby.js / play.js / admin.js (ou un nouveau fichier)
// sous la forme { names: ['mot', 'alias'], groupOnly: true|false, run: async (ctx) => … }
// puis l’ajouter à la liste COMMANDS ci-dessous.
//
// ctx = { chat, isGroup, me, mentioned, g (partie du groupe ou undefined), args (mots après la commande), isStarter }
import { CMD_COOLDOWNS, COMMAND_WORDS, P } from '../config.js'
import { say } from '../whatsapp/messaging.js'
import { cooldownLeft, norm, num, onCooldown, tag } from '../utils.js'
import { games } from '../state.js'
import { hasId } from '../game/players.js'
import { infoCommands } from './info.js'
import { lobbyCommands, openGame } from './lobby.js'
import { playCommands } from './play.js'
import { adminCommands } from './admin.js'
import { insightCommands } from './insights.js'
import { socialCommands } from './social.js'

const COMMANDS = [...infoCommands, ...insightCommands, ...socialCommands, ...lobbyCommands, ...playCommands, ...adminCommands]

const BY_NAME = new Map()
for (const cmd of COMMANDS) for (const name of cmd.names) BY_NAME.set(name, cmd)

// Anti-spam : certaines commandes (images) ont un délai par joueur et par groupe (CMD_COOLDOWNS).
// Retourne true si la commande est refusée. Le message d’attente n’est envoyé qu’une fois par délai (pas de spam de réponses).
const throttled = async (cmd, ctx) => {
  const { chat, me } = ctx
  const seconds = CMD_COOLDOWNS[cmd.names[0]]
  if (!seconds) return false
  // Chaque variante (« top », « top global », « top loup »…) a son propre délai : on peut enchaîner deux classements différents
  const key = `cmd:${cmd.names[0]}:${chat}:${num(me.jid)}:${cmd.scope?.(ctx) ?? ''}`
  if (!onCooldown(key, seconds)) return false
  if (!onCooldown(`${key}:notice`, seconds)) {
    await say(chat, `⏳ ${tag(me.jid)} : doucement ! Patiente encore *${cooldownLeft(key)} s* avant de refaire *${P}loup ${cmd.names[0]}*.`, [me.jid])
  }
  return true
}

export const handleCommand = async (chat, isGroup, me, text, mentioned) => {
  const [cmdRaw, ...args] = text.slice(P.length).trim().split(/\s+/)
  if (!COMMAND_WORDS.has((cmdRaw || '').toLowerCase())) return
  const word = norm(args[0] || '')

  const cmd = word ? BY_NAME.get(word) : openGame // « /loup » seul = ouvrir une partie
  const g = games.get(chat)
  const ctx = { chat, isGroup, me, mentioned, g, args: args.slice(1), isStarter: !!g && hasId(g.starter, me.ids) }

  if (cmd && !cmd.groupOnly) return (await throttled(cmd, ctx)) ? undefined : cmd.run(ctx) // utilisable aussi en privé
  if (!isGroup) return say(chat, `🐺 Ce jeu se joue dans un groupe. Ici, tape *${P}loup role* pour retrouver ta carte, ou *${P}loup aide*.`)
  if (!cmd) return say(chat, `Commande inconnue. Tape *${P}loup aide* pour la liste des commandes.`)
  return (await throttled(cmd, ctx)) ? undefined : cmd.run(ctx)
}
