import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer, jid } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { handleCommand } = await import('../src/commands/index.js')
const { recordGame } = await import('../src/persistence/stats.js')
const { loadNameAssets, loadEmoji } = await import('../src/cards/assets.js')
loadNameAssets()
loadEmoji()

const who = (i) => ({ jid: jid(i), dm: jid(i), ids: new Set([jid(i).split('@')[0]]), name: `Joueur${i}` })
const run = (chat, i, text) => handleCommand(chat, true, who(i), text, [])
const isNotice = (e) => /doucement/.test(e.text || '')

test('/top : délai par joueur — réponse, puis un seul avertissement, puis silence', async () => {
  const chat = 'top@g.us'
  recordGame({ key: chat, nightNo: 2, players: [mkPlayer(61, 'loup'), mkPlayer(62, 'villageois'), mkPlayer(63, 'garde')] }, 'loups')
  const io = makeSock()
  setSock(io.sock)

  await run(chat, 61, '/loup top')
  const first = io.events.length
  assert.ok(first >= 1, 'la première demande est servie')
  assert.ok(!io.events.some(isNotice))

  await run(chat, 61, '/loup top')
  assert.equal(io.events.length, first + 1, 'la 2ᵉ demande reçoit un avertissement')
  assert.ok(isNotice(io.events.at(-1)))

  await run(chat, 61, '/loup top')
  await run(chat, 61, '/loup top')
  assert.equal(io.events.length, first + 1, 'ensuite : silence (pas de spam de réponses)')

  await run(chat, 62, '/loup top')
  assert.ok(io.events.length > first + 1, 'un autre joueur n’est pas bloqué par le délai du premier')
})

test('/top ne mentionne personne (ni l’image, ni le texte de repli)', async () => {
  const chat = 'topmentions@g.us'
  recordGame({ key: chat, nightNo: 2, players: [mkPlayer(71, 'loup'), mkPlayer(72, 'villageois'), mkPlayer(73, 'garde')] }, 'village')
  const io = makeSock()
  setSock(io.sock)
  await run(chat, 71, '/loup top')
  assert.ok(io.events.length >= 1)
  for (const e of io.events) {
    assert.ok(!e.mentions?.length, 'aucune mention')
    if (e.text) assert.ok(!/@2376/.test(e.text), 'pas de @numéro brut dans le texte de repli')
  }
  if (io.events.some((e) => e.text)) assert.match(io.events.find((e) => e.text).text, /Joueur7[123]/, 'noms lisibles')
})

test('/etat et /stats ont leur propre délai, indépendant de /top', async () => {
  const chat = 'etat@g.us'
  const io = makeSock()
  setSock(io.sock)
  await run(chat, 81, '/loup etat')
  const n = io.events.length
  await run(chat, 81, '/loup etat')
  assert.ok(isNotice(io.events.at(-1)), '/etat limité')
  await run(chat, 81, '/loup stats')
  assert.ok(!isNotice(io.events.at(-1)), '/stats n’est pas bloqué par /etat')
  assert.ok(io.events.length > n + 1)
  await run(chat, 81, '/loup stats')
  assert.ok(isNotice(io.events.at(-1)), '/stats limité à son tour')
})

test('les commandes sans délai (vivants, aide) ne sont jamais limitées', async () => {
  const chat = 'libre@g.us'
  const io = makeSock()
  setSock(io.sock)
  for (let k = 0; k < 3; k++) await run(chat, 91, '/loup aide')
  assert.equal(io.events.length, 3)
  assert.ok(!io.events.some(isNotice))
})
