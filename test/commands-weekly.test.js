import './setup.js'
process.env.INFO_DELIVERY = 'text' // classements et stats en texte : les assertions portent sur le contenu, pas sur l’image
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer, jid } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { handleCommand } = await import('../src/commands/index.js')
const S = await import('../src/persistence/stats.js')
const { getDb } = await import('../src/persistence/db.js')

const DAY = 86_400_000
const old = Date.now() - 21 * DAY // il y a 3 semaines : hors de la semaine en cours
const who = (i) => ({ jid: jid(i), dm: jid(i), ids: new Set([jid(i).split('@')[0]]), name: `Joueur${i}` })
const say = async (chat, i, text, mentioned = []) => {
  const io = makeSock()
  setSock(io.sock)
  await handleCommand(chat, true, who(i), text, mentioned)
  return io.events.map((e) => e.text || e.caption || '').join('\n')
}
const as = (p, role, alive = true) => ({ ...p, role, alive })

test('/loup top : classement de la SEMAINE (les joueurs d’avant ne figurent pas), sans mention', async () => {
  const chat = 'topw@g.us'
  const a = mkPlayer(11), b = mkPlayer(12), ancien = mkPlayer(13)
  S.recordGame({ key: chat, nightNo: 2, players: [as(a, 'loup'), as(b, 'villageois', false)] }, 'loups')
  S.recordGame({ key: chat, nightNo: 2, players: [as(ancien, 'loup'), as(b, 'villageois', false)] }, 'loups', { endedAt: old })
  const io = makeSock()
  setSock(io.sock)
  await handleCommand(chat, true, who(11), '/loup top', [])
  const out = io.events.map((e) => e.text).join('\n')
  assert.match(out, /Classement de la semaine/)
  assert.match(out, /Joueur11/)
  assert.match(out, /Joueur12/)
  assert.doesNotMatch(out, /Joueur13/, 'absent cette semaine')
  assert.match(out, /top global/, 'rappel de la commande globale')
  assert.ok(io.events.every((e) => !e.mentions?.length), 'aucune mention')
})

test('/loup top global : depuis le début, tout le monde', async () => {
  const chat = 'topw@g.us'
  const out = await say(chat, 21, '/loup top global')
  assert.match(out, /Classement global/)
  assert.match(out, /Joueur13/, 'l’ancien joueur figure dans le global')
  assert.match(out, /Joueur11/)
})

test('/loup top loup et /loup top villageois : minimum de parties dans le camp', async () => {
  const chat = 'topcamp@g.us'
  const a = mkPlayer(31), b = mkPlayer(32)
  S.recordGame({ key: chat, nightNo: 2, players: [as(a, 'loup'), as(b, 'villageois', false)] }, 'loups')
  // une seule partie en loup : sous le minimum de la semaine (2)
  assert.match(await say(chat, 41, '/loup top loup'), /il faut au moins 2 parties/)
  S.recordGame({ key: chat, nightNo: 2, players: [as(a, 'loup', false), as(b, 'villageois')] }, 'village')
  const loups = await say(chat, 42, '/loup top loups')
  assert.match(loups, /Meilleurs loups/)
  assert.match(loups, /Joueur31 — 50 % \(1 victoire \/ 2\)/)
  // b a joué 2 parties en village (1 victoire) : il figure au classement des villageois ; a n’en a aucune
  const vil = await say(chat, 43, '/loup top villageois')
  assert.match(vil, /Meilleurs villageois/)
  assert.match(vil, /Joueur32 — 50 % \(1 victoire \/ 2\)/)
  assert.doesNotMatch(vil, /Joueur31/)
})

test('/loup stats : semaine par défaut, « stats global » depuis le début, niveau affiché', async () => {
  const chat = 'statsw@g.us'
  const a = mkPlayer(51), ancien = mkPlayer(52)
  S.recordGame({ key: chat, nightNo: 2, players: [as(a, 'villageois'), as(ancien, 'loup', false)] }, 'village')
  S.recordGame({ key: chat, nightNo: 2, players: [as(ancien, 'loup'), as(a, 'villageois', false)] }, 'loups', { endedAt: old })

  const week = await say(chat, 51, '/loup stats')
  assert.match(week, /semaine du/)
  assert.match(week, /Niveau \*2\* \(10 \/ 75 XP\) • \+50 XP cette semaine/, '70 XP cumulés dont 50 cette semaine')
  assert.match(week, /Parties : \*1\*/)
  assert.match(week, /stats global/)

  const total = await say(chat, 53, '/loup stats global', [])
  assert.match(total, /n’a pas encore terminé de partie/, 'joueur inconnu du groupe')

  const global = await say(chat, 51, '/loup stats global')
  assert.match(global, /depuis le début/)
  assert.match(global, /Parties : \*2\*/, 'les 2 parties comptent en global')

  // un joueur dont les parties sont toutes anciennes : « pas encore joué cette semaine » + son niveau
  const none = await say(chat, 99, '/loup stats @x', [ancien.jid])
  assert.doesNotMatch(none, /n’a pas encore joué cette semaine/, 'ancien a joué cette semaine (partie 1)')
  const solo = 'statsw2@g.us'
  const z = mkPlayer(61)
  S.recordGame({ key: solo, nightNo: 2, players: [as(z, 'loup'), as(mkPlayer(62), 'villageois', false)] }, 'loups', { endedAt: old })
  const idle = await say(solo, 61, '/loup stats')
  assert.match(idle, /n’a pas encore joué cette semaine/)
  assert.match(idle, /Niveau \*2\*/, 'une victoire en loup = 60 XP : niveau 2, même sans partie cette semaine')
})

test('délai : « top » et « top global » ont chacun leur délai, une même variante est limitée', async () => {
  const chat = 'cool@g.us'
  S.recordGame({ key: chat, nightNo: 2, players: [as(mkPlayer(71), 'loup'), as(mkPlayer(72), 'villageois', false)] }, 'loups')
  const doucement = /doucement/
  assert.doesNotMatch(await say(chat, 71, '/loup top'), doucement)
  assert.doesNotMatch(await say(chat, 71, '/loup top global'), doucement, 'autre variante : pas bloquée')
  assert.match(await say(chat, 71, '/loup top'), doucement, 'même variante : limitée')
  assert.match(await say(chat, 71, '/loup top global'), doucement)
})

test('/loup prestige : refusé avant le niveau 20, confirmation, puis étoile et niveau 1', async () => {
  const chat = 'prestige@g.us'
  const a = mkPlayer(81)
  S.recordGame({ key: chat, nightNo: 2, players: [as(a, 'villageois')] }, 'village')
  assert.match(await say(chat, 81, '/loup prestige'), /dès le niveau 20.*encore \*3655 XP\*/)

  getDb().prepare('UPDATE players SET xp = 3705 WHERE chat = ?').run(chat)
  const ask = await say(chat, 81, '/loup prestige')
  assert.match(ask, /prestige oui/)
  assert.equal(S.statsOf(chat, a.ids).prestige, 0, 'rien n’a changé sans confirmation')

  const done = await say(chat, 81, '/loup prestige oui')
  assert.match(done, /PRESTIGE 1/)
  const e = S.statsOf(chat, a.ids)
  assert.deepEqual([e.prestige, e.xp, e.wins], [1, 0, 2 - 1], 'prestige 1, XP à 0, victoires conservées')
  assert.match(await say(chat, 81, '/loup stats'), /Niveau \*1\*⭐/, 'l’étoile apparaît à côté du niveau')
  assert.match(await say(chat, 82, '/loup prestige'), /pas encore terminé de partie/)
})
