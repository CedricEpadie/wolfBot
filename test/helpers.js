// Outils communs : faux WhatsApp, joueurs factices, messages entrants, minuteries accélérées.
export const jid = (i) => `237600000${String(i).padStart(3, '0')}@s.whatsapp.net`

export const mkPlayer = (i, role = 'villageois', alive = true, extra = {}) => {
  const num = jid(i).split('@')[0]
  return { num, jid: jid(i), dm: jid(i), ids: new Set([num]), name: `Joueur${i}`, role, alive, ...extra }
}

// Faux socket WhatsApp : enregistre tout ce que le bot envoie dans `events`.
export const makeSock = (overrides = {}) => {
  const events = []
  const sock = {
    user: { id: '1:1@s.whatsapp.net' },
    async sendMessage(to, c) {
      events.push({ to, text: c.text, image: !!c.image, caption: c.caption, del: !!c.delete, mentions: c.mentions })
      return { key: { id: `m${events.length}`, remoteJid: to }, messageTimestamp: 1 }
    },
    async groupMetadata() {
      return { participants: [] }
    },
    async groupSettingUpdate() {},
    async groupCreate() {
      return { id: 'groupe-cree@g.us' }
    },
    async groupInviteCode() {
      return 'CODE'
    },
    async groupParticipantsUpdate() {
      return []
    },
    async groupLeave() {},
    async chatModify() {},
    ...overrides,
  }
  return { sock, events }
}

// Messages entrants (format Baileys minimal)
export const groupMsg = (group, i, text, mentions) => ({
  key: { remoteJid: group, participant: jid(i), fromMe: false },
  pushName: `Joueur${i}`,
  message: mentions ? { extendedTextMessage: { text, contextInfo: { mentionedJid: mentions } } } : { conversation: text },
})
export const dmMsg = (i, text) => ({ key: { remoteJid: jid(i), fromMe: false }, pushName: `Joueur${i}`, message: { conversation: text } })

// Accélère toutes les attentes du jeu (k fois). Retourne le vrai setTimeout pour les attentes des tests.
export const fastTimers = (k = 200) => {
  const real = globalThis.setTimeout
  globalThis.setTimeout = (f, ms, ...a) => real(f, (ms || 0) / k, ...a)
  return real
}
export const realWait = (real, ms) => new Promise((r) => real(r, ms))
