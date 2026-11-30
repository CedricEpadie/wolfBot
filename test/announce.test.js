import './setup.js'
process.env.INFO_DELIVERY = 'text'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { announceDueWeeks } = await import('../src/weekly.js')
const { recordGame } = await import('../src/persistence/stats.js')
const { previousWeek } = await import('../src/periods.js')
const { games } = await import('../src/state.js')

// Lundi 30 nov. 2026 : 09:30 à Douala (après 8 h) / 06:30 (avant 8 h)
const AFTER = Date.parse('2026-11-30T08:30:00Z')
const BEFORE = Date.parse('2026-11-30T05:30:00Z')
const LAST = previousWeek(AFTER)
const at = (k) => LAST.start + (k + 1) * 3_600_000
const as = (p, role, alive = true) => ({ ...p, role, alive })

const a = mkPlayer(1), b = mkPlayer(2), c = mkPlayer(3)
const play = (chat, winner, k) =>
  recordGame({ key: chat, nightNo: 2, players: [as(a, 'loup'), as(b, 'villageois', false), as(c, 'garde')] }, winner, { endedAt: at(k) })

test('lundi après l’heure : le MVP de la semaine écoulée est annoncé, seul lui est mentionné', async () => {
  const chat = 'ann1@g.us'
  play(chat, 'loups', 1)
  play(chat, 'loups', 2) // a (loup) gagne 2 / 2
  const io = makeSock()
  setSock(io.sock)
  assert.equal(await announceDueWeeks(AFTER), 1)
  assert.equal(io.events.length, 1)
  const [e] = io.events
  assert.equal(e.to, chat)
  assert.match(e.text, /MVP de la semaine/)
  assert.match(e.text, /23 nov\. – 29 nov\./)
  assert.match(e.text, /2 victoires \/ 2 parties/)
  assert.match(e.text, /repartent à zéro/)
  assert.deepEqual(e.mentions, [a.jid], 'seul le MVP est notifié')
})

test('une seule annonce par groupe et par semaine', async () => {
  const io = makeSock()
  setSock(io.sock)
  assert.equal(await announceDueWeeks(AFTER), 0)
  assert.equal(await announceDueWeeks(AFTER + 3 * 86_400_000), 0, 'même semaine écoulée, plus tard : pas de doublon')
  assert.equal(io.events.length, 0)
})

test('avant l’heure d’annonce : rien', async () => {
  const chat = 'ann2@g.us'
  play(chat, 'loups', 1)
  play(chat, 'loups', 2)
  const io = makeSock()
  setSock(io.sock)
  assert.equal(await announceDueWeeks(BEFORE), 0)
  assert.equal(io.events.length, 0)
  assert.equal(await announceDueWeeks(AFTER), 1, 'à l’heure : annoncée')
})

test('partie en cours dans le groupe : on attend la fin, sans perdre l’annonce', async () => {
  const chat = 'ann3@g.us'
  play(chat, 'loups', 1)
  play(chat, 'loups', 2)
  games.set(chat, { key: chat })
  const io = makeSock()
  setSock(io.sock)
  assert.equal(await announceDueWeeks(AFTER), 0)
  assert.equal(io.events.length, 0)
  games.delete(chat)
  assert.equal(await announceDueWeeks(AFTER), 1, 'annoncée dès que la partie est finie')
})

test('pas de MVP (aucun joueur avec 2 parties et une victoire) : pas d’annonce, et pas de nouvel essai', async () => {
  const chat = 'ann4@g.us'
  play(chat, 'loups', 1) // une seule partie : sous le minimum
  const io = makeSock()
  setSock(io.sock)
  assert.equal(await announceDueWeeks(AFTER), 0)
  play(chat, 'loups', 3)
  assert.equal(await announceDueWeeks(AFTER), 0, 'la semaine est déjà traitée')
  assert.equal(io.events.length, 0)
})
