import './setup.js'
process.env.INFO_DELIVERY = 'text'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { finish } = await import('../src/game/lifecycle.js')
const { recordGame } = await import('../src/persistence/stats.js')
const { games } = await import('../src/state.js')

const CHAT = 'finst@g.us'
const mk = (i, role, alive = true, extra = {}) => ({ ...mkPlayer(i, role, alive), death: null, ...extra })

const quiet = async (fn) => {
  const w = console.warn
  console.warn = () => {}
  try {
    return await fn()
  } finally {
    console.warn = w
  }
}

test('fin de partie : le surnom est annoncé à la 4ᵉ partie, puis plus rien tant qu’il ne change pas', async () => {
  // 3 parties déjà jouées : le joueur 1 survit à chaque fois (« Le Survivant » à 100 %)
  for (let i = 0; i < 3; i++) {
    recordGame({ key: CHAT, nightNo: 2, players: [mk(1, 'villageois'), mk(2, 'loup', false), mk(3, 'garde', false)] }, 'village', { endedAt: Date.now() - (10 - i) * 1000 })
  }
  const play = async () => {
    const io = makeSock()
    setSock(io.sock)
    const g = { key: CHAT, players: [mk(1, 'villageois'), mk(2, 'loup', false), mk(3, 'garde', false)], nightNo: 2, phase: 'day', prompts: new Map(), ticks: [], timer: null }
    games.set(CHAT, g)
    await quiet(() => finish(g, 'village'))
    return io.events
  }
  const first = await play()
  const msg = first.find((e) => /reçoit le surnom/.test(e.text || ''))
  assert.ok(msg, 'annonce du surnom')
  assert.match(msg.text, /🛡️ \*Le Survivant\* — en vie à la fin 4 fois sur 4\. Il en a vu d’autres/)
  // les trois joueurs ont 4 parties : tous reçoivent un surnom, dans une seule annonce, et eux seuls sont mentionnés
  assert.deepEqual([...msg.mentions].sort(), [1, 2, 3].map((i) => mkPlayer(i).jid).sort())
  assert.equal((msg.text.match(/reçoit le surnom/g) || []).length, 3)
  assert.ok(first.some((e) => /FIN DE PARTIE/.test(e.text || '')), 'le récap est toujours envoyé')

  const second = await play()
  assert.ok(!second.some((e) => /surnom|devient/.test(e.text || '')), 'pas de nouvelle annonce si le style ne change pas')
})

test('fin de partie : une erreur dans les surnoms ne bloque jamais la fermeture des groupes', async () => {
  const chat = 'finst2@g.us'
  const io = makeSock()
  setSock(io.sock)
  let closed = 0
  const g = {
    key: chat,
    players: [mk(11, 'villageois'), mk(12, 'loup', false)],
    nightNo: 1,
    phase: 'day',
    prompts: new Map(),
    ticks: [],
    timer: null,
    // groupes annexes factices : finish() doit arriver jusqu'au bout (endWolfGroup / endDeadGroup lisent ces champs)
  }
  games.set(chat, g)
  // casse volontairement le journal des votes : refreshStyles ne doit pas faire échouer finish()
  g.voteLog = [{ night: 1, voter: null, target: null }]
  await quiet(() => finish(g, 'village').then(() => closed++).catch(() => {}))
  assert.equal(closed, 1, 'finish() est allé au bout')
})
