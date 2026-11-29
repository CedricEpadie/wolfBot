import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fastTimers, makeSock, mkPlayer } from './helpers.js'

process.env.ADMIN_NUMBERS = '237600000900, +237 600 000 901'
fastTimers(1000) // les minuteries d’auto-destruction des cartes ne retiennent pas le test

const { setSock } = await import('../src/whatsapp/socket.js')
const { sendCard } = await import('../src/whatsapp/messaging.js')
const { notifyAdmins } = await import('../src/whatsapp/admins.js')
const { RenderUnavailable } = await import('../src/cards/renderGate.js')
const { ADMIN_NUMBERS } = await import('../src/config.js')

test('carte privée : si le moteur d’images est indisponible, la carte part en texte au lieu d’échouer', async () => {
  const io = makeSock()
  setSock(io.sock)
  const p = mkPlayer(1, 'loup')
  const r = await sendCard(p, () => Promise.reject(new RenderUnavailable('en panne')), '🐺 TEXTE DE LA CARTE', 'légende')
  assert.equal(r.ok, true)
  assert.equal(io.events[0].text, '🐺 TEXTE DE LA CARTE')
  assert.equal(io.events[0].image, false)
})

test('carte privée : toute autre erreur de rendu bascule aussi en texte ; sans texte de repli, l’échec est signalé', async () => {
  const io = makeSock()
  setSock(io.sock)
  const p = mkPlayer(2, 'garde')
  const quiet = console.error
  console.error = () => {}
  try {
    const r = await sendCard(p, () => Promise.reject(new Error('sharp a planté')), 'TEXTE', 'légende')
    assert.equal(r.ok, true)
    assert.equal(io.events[0].text, 'TEXTE')
    const r2 = await sendCard(p, () => Promise.reject(new Error('sharp a planté')), '', 'légende')
    assert.equal(r2.ok, false)
  } finally {
    console.error = quiet
  }
})

test('carte privée : quand le moteur fonctionne, l’image est envoyée', async () => {
  const io = makeSock()
  setSock(io.sock)
  const r = await sendCard(mkPlayer(3, 'sorciere'), async () => Buffer.from('jpeg'), 'TEXTE', 'légende')
  assert.equal(r.ok, true)
  assert.equal(io.events[0].image, true)
})

test('alertes admins : ADMIN_NUMBERS nettoyés, chaque admin prévenu, une même alerte pas plus d’une fois par délai', async () => {
  assert.deepEqual(ADMIN_NUMBERS, ['237600000900', '237600000901'])
  const io = makeSock()
  setSock(io.sock)
  const quiet = console.warn
  console.warn = () => {}
  try {
    assert.equal(await notifyAdmins('moteur en panne', { key: 'k1' }), true)
    assert.deepEqual(io.events.map((e) => e.to), ['237600000900@s.whatsapp.net', '237600000901@s.whatsapp.net'])
    assert.equal(await notifyAdmins('moteur en panne', { key: 'k1' }), false, 'doublon dans le délai : ignoré')
    assert.equal(io.events.length, 2)
    assert.equal(await notifyAdmins('moteur rétabli', { key: 'k2' }), true, 'une autre alerte passe')
  } finally {
    console.warn = quiet
  }
})
