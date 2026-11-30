import './setup.js'
process.env.INFO_DELIVERY = 'text'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { finish } = await import('../src/game/lifecycle.js')
const { recordGame, statsOf } = await import('../src/persistence/stats.js')
const { getDb } = await import('../src/persistence/db.js')
const { games } = await import('../src/state.js')

const CHAT = 'fin@g.us'
const mk = (i, role, alive = true) => ({ ...mkPlayer(i, role, alive), death: null })

test('fin de partie : niveaux gagnés et prestige débloqué annoncés, seuls ces joueurs sont mentionnés', async () => {
  const ps = [mk(1, 'villageois'), mk(2, 'villageois'), mk(3, 'loup', false), mk(4, 'garde', false)]
  // une première partie pour créer les joueurs, puis on règle leur XP : 1 passera niveau 2, 2 débloquera le prestige, les autres non
  recordGame({ key: CHAT, nightNo: 1, players: ps.map((p) => ({ ...p })) }, 'village', { endedAt: Date.now() - 1000 })
  const set = getDb().prepare('UPDATE players SET xp = ? WHERE chat = ? AND jid = ?')
  set.run(55, CHAT, ps[0].jid) // +50 → 105 : niveau 2
  set.run(3690, CHAT, ps[1].jid) // +50 → 3740 : niveau 20
  set.run(0, CHAT, ps[2].jid)
  set.run(0, CHAT, ps[3].jid)

  const io = makeSock()
  setSock(io.sock)
  const quiet = console.warn
  console.warn = () => {}
  try {
    const g = { key: CHAT, players: ps, nightNo: 2, phase: 'day', prompts: new Map(), ticks: [], timer: null }
    games.set(CHAT, g) // finish() ne s’applique qu’à une partie en cours
    await finish(g, 'village')
  } finally {
    console.warn = quiet
  }
  const msg = io.events.find((e) => /passe \*niveau/.test(e.text || ''))
  assert.ok(msg, 'message de progression envoyé')
  assert.match(msg.text, /passe \*niveau 2\* \(\+50 XP\)/)
  assert.match(msg.text, /peut passer \*prestige\*/)
  assert.deepEqual([...msg.mentions].sort(), [ps[0].jid, ps[1].jid].sort(), 'seuls les deux joueurs concernés sont mentionnés')
  assert.equal(statsOf(CHAT, ps[0].ids).xp, 105)
  assert.ok(io.events.some((e) => /FIN DE PARTIE/.test(e.text || '')), 'le récap de fin est toujours envoyé')
})

test('fin de partie : aucun message de progression si personne ne change de niveau', async () => {
  const chat = 'fin2@g.us'
  const ps = [mk(11, 'villageois'), mk(12, 'loup', false)]
  recordGame({ key: chat, nightNo: 1, players: ps.map((p) => ({ ...p })) }, 'egalite', { endedAt: Date.now() - 1000 })
  getDb().prepare('UPDATE players SET xp = 0 WHERE chat = ?').run(chat)
  const io = makeSock()
  setSock(io.sock)
  const quiet = console.warn
  console.warn = () => {}
  try {
    const g = { key: chat, players: ps, nightNo: 2, phase: 'day', prompts: new Map(), ticks: [], timer: null }
    games.set(chat, g)
    await finish(g, 'egalite')
  } finally {
    console.warn = quiet
  }
  assert.ok(!io.events.some((e) => /passe \*niveau|prestige/.test(e.text || '')))
})
