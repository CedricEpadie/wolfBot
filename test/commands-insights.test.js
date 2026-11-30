import './setup.js'
process.env.INFO_DELIVERY = 'text' // textes : les assertions portent sur le contenu
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer, jid } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { handleCommand } = await import('../src/commands/index.js')
const S = await import('../src/persistence/stats.js')
const I = await import('../src/persistence/insights.js')
const { getDb } = await import('../src/persistence/db.js')

const H = 3_600_000
let clock = Date.now() - 100 * H
const tick = () => (clock += H)
const P = (i, role, alive = true, extra = {}) => ({ ...mkPlayer(i), role, alive, ...extra })
const who = (i) => ({ jid: jid(i), dm: jid(i), ids: new Set([jid(i).split('@')[0]]), name: `Joueur${i}` })
const run = async (chat, i, text, mentioned = []) => {
  const io = makeSock()
  setSock(io.sock)
  await handleCommand(chat, true, who(i), text, mentioned)
  return io.events
}
const out = async (...a) => (await run(...a)).map((e) => e.text || e.caption || '').join('\n')
const game = (chat, players, winner, votes = [], nights = 3) => {
  const by = Object.fromEntries(players.map((p) => [p.jid, p]))
  return S.recordGame({ key: chat, nightNo: nights, players, voteLog: votes.map(([n, a, b]) => ({ night: n, voter: by[a.jid], target: by[b.jid] })) }, winner, { endedAt: tick() })
}

// Un groupe avec de l'historique : 1 = limier (démasque le loup 2 à chaque partie), 3 et 4 = villageois
const chat = 'ins@g.us'
for (let i = 0; i < 4; i++) {
  const a = P(1, 'villageois', i % 2 === 0, i % 2 ? { death: { kind: 'wolves', no: 2 } } : {})
  const l = P(2, 'loup', false, { death: { kind: 'vote', no: 1 } })
  const b = P(3, 'villageois'), c = P(4, 'garde')
  game(chat, [a, l, b, c], i % 2 ? 'village' : 'loups', [[1, a, l], [1, b, a], [2, a, l]])
}
I.refreshStyles(chat, [P(1).num])

test('/loup stats : surnom avec raison chiffrée, bête noire et victime sans mention', async () => {
  const events = await run(chat, 1, '/loup stats global')
  const t = events.map((e) => e.text).join('\n')
  assert.match(t, /Surnom : 🕵️ \*Le Fin Limier\* — 100 % de ses votes sur des loups \(8\/8\)/)
  assert.match(t, /Bête noire : Joueur3 — 4 votes contre toi, dont 4 à tort/, 'b a voté contre a à chaque partie')
  assert.match(t, /Ta cible favorite : Joueur2 — 8 votes/)
  assert.match(t, /Loup le plus démasqué : Joueur2/)
  assert.match(t, /Prochain titre/)
  assert.ok(events.every((e) => (e.mentions || []).every((m) => m === jid(1))), 'seul le joueur concerné est mentionné')
})

test('/loup stats : un joueur sans assez de parties voit le compte à rebours du surnom', async () => {
  const c2 = 'ins2@g.us'
  game(c2, [P(11, 'villageois'), P(12, 'loup', false)], 'village')
  const t = await out(c2, 11, '/loup stats global')
  assert.match(t, /Surnom : encore 3 partie\(s\) pour le découvrir \(1\/4\)/)
})

test('/loup versus : toi contre @x, avec face-à-face, accusations et compatibilité', async () => {
  const t = await out(chat, 1, '/loup versus @x global', [jid(3)])
  assert.match(t, /Duel\* — Joueur1 contre Joueur3 \(depuis le début\)/)
  assert.match(t, /Niveau : /)
  assert.match(t, /Parties : 4 . 4|Parties : 4 = 4/)
  assert.match(t, /4 parties jouées ensemble/)
  assert.match(t, /Accusations : Joueur1 → Joueur3 : 0 vote • Joueur3 → Joueur1 : 4\./)
})

test('/loup versus @x @y : deux autres joueurs ; sans mention : aide ; soi-même : refusé ; inconnu : message', async () => {
  assert.match(await out(chat, 9, '/loup versus @a @b', [jid(1), jid(3)]), /Joueur1 contre Joueur3/)
  assert.match(await out(chat, 8, '/loup versus'), /toi contre @x/)
  assert.match(await out(chat, 7, '/loup versus @moi', [jid(7)]), /contre soi-même/)
  assert.match(await out(chat, 4, '/loup versus @z', [jid(99)]), /Duel impossible : le second joueur n’a encore joué/)
  assert.match(await out(chat, 6, '/loup versus @z', [jid(99)]), /Duel impossible : aucun des deux joueurs n’a encore joué/)
  assert.match(await out(chat, 5, '/loup versus @a @a', [jid(1), jid(1)]), /Duel impossible|contre soi-même/, 'doublon de mention')
})

test('/loup versus semaine : fenêtre de la semaine en cours', async () => {
  const c3 = 'ins3@g.us'
  // une partie ancienne (hors semaine) et une partie récente
  S.recordGame({ key: c3, nightNo: 2, players: [P(21, 'villageois'), P(22, 'loup', false)] }, 'village', { endedAt: Date.now() - 30 * 86_400_000 })
  assert.match(await out(c3, 21, '/loup versus @x semaine', [jid(22)]), /Duel impossible : aucun des deux joueurs n’a encore joué cette semaine/)
  S.recordGame({ key: c3, nightNo: 2, players: [P(21, 'villageois'), P(22, 'loup', false)] }, 'village')
  const t = await out(c3, 23, '/loup versus @x @y semaine', [jid(21), jid(22)])
  assert.match(t, /semaine du/)
  assert.match(t, /XP de la semaine/)
})

test('/loup records : séries, bluff, hall des prestiges', async () => {
  assert.match(await out('vide2@g.us', 1, '/loup records'), /Aucun record/)
  const t = await out(chat, 1, '/loup records')
  assert.match(t, /Panthéon/)
  assert.match(t, /Plus grand bluff/)
  assert.match(t, /Plus longue partie\* : 3 nuits • 4 joueurs/)
  assert.match(t, /Personne n’a encore passé prestige/)
  getDb().prepare('UPDATE players SET xp = 3705 WHERE chat = ? AND jid = ?').run(chat, jid(1))
  S.passPrestige(chat, who(1).ids, 5_000)
  const t2 = await out(chat, 2, '/loup records')
  assert.match(t2, /Hall des prestiges\*\n.*Joueur1 — prestige 1/s)
})

test('/loup groupe : parties, taux des loups, jour favori, tendance', async () => {
  const t = await out(chat, 1, '/loup groupe')
  assert.match(t, /Portrait du groupe\* — 4 parties, 4 joueurs/)
  assert.match(t, /Victoires des loups : 50 %/)
  assert.match(t, /Vous jouez surtout : le \w+, vers \d+ h/)
  assert.match(t, /Style dominant : Le Fin Limier/)
  assert.match(t, /Tendance :/)
  assert.match(await out('vide3@g.us', 1, '/loup groupe'), /Pas encore de partie/)
})

test('les nouvelles commandes d’image ont leur délai anti-spam', async () => {
  const c4 = 'cool3@g.us'
  game(c4, [P(31, 'villageois'), P(32, 'loup', false)], 'village')
  assert.doesNotMatch(await out(c4, 31, '/loup groupe'), /doucement/)
  assert.match(await out(c4, 31, '/loup groupe'), /doucement/)
  assert.doesNotMatch(await out(c4, 31, '/loup records'), /doucement/, 'une autre commande a son propre délai')
})
