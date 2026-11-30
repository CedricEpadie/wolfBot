import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { groupMsg, makeSock, mkPlayer, fastTimers } from './helpers.js'

fastTimers(1000)
const { setSock } = await import('../src/whatsapp/socket.js')
const { onMessage } = await import('../src/handlers/messages.js')
const { games } = await import('../src/state.js')
const { recordGame } = await import('../src/persistence/stats.js')
const { getDb } = await import('../src/persistence/db.js')
const { saveGame, loadSaves } = await import('../src/persistence/saves.js')

const CHAT = 'compte@g.us'
const quiet = async (fn) => {
  const w = console.warn
  console.warn = () => {}
  try {
    return await fn()
  } finally {
    console.warn = w
  }
}

test('les messages du débat sont comptés pour les joueurs en vie (ni commandes, ni nuit, ni inconnus)', async () => {
  const io = makeSock()
  setSock(io.sock)
  const [a, b] = [mkPlayer(1, 'villageois'), mkPlayer(2, 'loup')]
  const dead = mkPlayer(3, 'garde', false)
  const g = { key: CHAT, phase: 'day', players: [a, b, dead], starter: a, nightNo: 2, prompts: new Map() }
  games.set(CHAT, g)

  await quiet(async () => {
    await onMessage(groupMsg(CHAT, 1, 'bonjour tout le monde'))
    await onMessage(groupMsg(CHAT, 1, 'je pense que c’est lui'))
    await onMessage(groupMsg(CHAT, 2, 'moi aussi'))
    assert.deepEqual([a.msgs, b.msgs], [2, 1], 'compteur par joueur')

    await onMessage(groupMsg(CHAT, 1, '/loup etat'))
    assert.equal(a.msgs, 2, 'une commande n’est pas un message de débat')

    await onMessage(groupMsg(CHAT, 9, 'je ne joue pas'))
    assert.equal(g.players.length, 3, 'un spectateur n’est pas compté et ne fait pas planter')

    await onMessage(groupMsg(CHAT, 3, 'je suis mort mais je parle'))
    assert.equal(dead.msgs ?? 0, 0, 'un mort ne parle plus')

    g.phase = 'night'
    await onMessage(groupMsg(CHAT, 1, 'chut, c’est la nuit'))
    assert.equal(a.msgs, 2, 'pas de comptage hors des phases de discussion')

    g.phase = 'vote'
    await onMessage(groupMsg(CHAT, 1, 'je vote pour lui'))
    assert.equal(a.msgs, 3, 'le vote compte aussi comme un message du débat')
  })
  games.delete(CHAT)
})

test('le compteur est enregistré avec la partie, et survit à une sauvegarde', () => {
  const chat = 'compte2@g.us'
  const a = mkPlayer(11, 'villageois', true, { msgs: 17 })
  const b = mkPlayer(12, 'loup', false) // n’a rien écrit
  recordGame({ key: chat, nightNo: 2, players: [a, b] }, 'village')
  const rows = getDb().prepare('SELECT num, messages FROM player_games WHERE chat = ? ORDER BY num').all(chat)
  assert.deepEqual(rows.map((r) => r.messages), [17, 0], 'zéro message écrit ≠ donnée inconnue (NULL)')
  saveGame({ key: 'compte3@g.us', starter: a, nightNo: 2, witch: { life: true, death: true }, players: [a, b] }, 'day')
  const saved = loadSaves().find((s) => s.key === 'compte3@g.us')
  assert.equal(saved.players.find((p) => p.num === a.num).msgs, 17)
})
