import './setup.js'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkPlayer } from './helpers.js'

// Anciens fichiers JSON (v2) posés AVANT la première ouverture de la base : ils doivent être importés
const DATA = process.env.DATA_DIR
fs.mkdirSync(DATA, { recursive: true })
fs.writeFileSync(path.join(DATA, 'stats.json'), JSON.stringify({ 'g@g.us': { 237600000001: { jid: '237600000001@s.whatsapp.net', ids: ['237600000001'], name: 'Ancien', played: 4, wins: 3, winsWolf: 1, winsVillage: 2, survived: 2, mayor: 1, streak: 2, bestStreak: 3, roles: { loup: 1, garde: 3 } } } }))
fs.writeFileSync(path.join(DATA, 'games.json'), JSON.stringify({ 'g@g.us': { v: 1, key: 'g@g.us', resumeAt: 'night', savedAt: Date.now(), nightNo: 2, players: [] } }))
fs.writeFileSync(path.join(DATA, 'wolf-groups.json'), JSON.stringify(['loups-orphelins@g.us']))

const { getDb } = await import('../src/persistence/db.js')
const { recordGame, topOf, statsOf, rankOf } = await import('../src/persistence/stats.js')
const { recordRoles, recentRoles } = await import('../src/persistence/roleHistory.js')
const { saveGame, loadSaves, clearSave } = await import('../src/persistence/saves.js')

const GROUP = 'g@g.us'

test('les anciens fichiers JSON sont importés puis renommés', () => {
  getDb()
  assert.equal(statsOf(GROUP, new Set(['237600000001'])).wins, 3)
  assert.equal(loadSaves().find((s) => s.key === GROUP).nightNo, 2)
  assert.equal(getDb().prepare('SELECT jid FROM wolf_groups').get().jid, 'loups-orphelins@g.us')
  for (const f of ['stats', 'games', 'wolf-groups']) {
    assert.ok(!fs.existsSync(path.join(DATA, `${f}.json`)) && fs.existsSync(path.join(DATA, `${f}.json.imported`)))
  }
  assert.equal(getDb().prepare('PRAGMA user_version').get().user_version, 3)
})

test('statistiques : cumul, rôles, série, maire, survie', () => {
  const a = mkPlayer(11, 'loup')
  const b = mkPlayer(12, 'villageois', true, { wasMayor: true })
  const c = mkPlayer(13, 'garde', false)
  recordGame({ key: GROUP, nightNo: 3, players: [a, b, c] }, 'loups')
  recordGame({ key: GROUP, nightNo: 3, players: [a, b, c] }, 'village')
  const ea = statsOf(GROUP, a.ids)
  assert.equal(ea.played, 2)
  assert.equal(ea.wins, 1)
  assert.equal(ea.winsWolf, 1)
  assert.equal(ea.streak, 0)
  assert.equal(ea.roles.loup, 2)
  assert.equal(statsOf(GROUP, b.ids).mayor, 2)
  assert.equal(statsOf(GROUP, c.ids).survived, 0)
})

test('un joueur importé de l’ancien JSON cumule avec ses nouvelles parties', () => {
  const ancien = mkPlayer(1, 'garde') // même numéro que « Ancien » (4 parties, 3 victoires déjà importées)
  recordGame({ key: GROUP, nightNo: 2, players: [ancien] }, 'village')
  const e = statsOf(GROUP, ancien.ids)
  assert.equal(e.played, 5)
  assert.equal(e.wins, 4)
  assert.equal(e.roles.garde, 4)
})

test('un joueur est retrouvé par un autre de ses identifiants (LID)', () => {
  const lid = { ...mkPlayer(1, 'loup'), jid: '999@lid', ids: new Set(['999', '237600000001']) }
  assert.equal(statsOf(GROUP, new Set(['999'])), null, 'inconnu tant qu’aucune partie ne l’a relié')
  recordGame({ key: GROUP, nightNo: 1, players: [lid] }, 'loups')
  assert.ok(statsOf(GROUP, new Set(['999'])).played >= 6)
})

test('classement : trié, joueurs sans victoire en option, rang cohérent', () => {
  const top = topOf(GROUP, 10)
  assert.ok(top.every((e) => e.wins > 0))
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].wins >= top[i].wins)
  const all = topOf(GROUP, 10, { includeZero: true })
  assert.ok(all.length >= top.length)
  const r = rankOf(GROUP, new Set(['237600000001']))
  assert.ok(r.rank >= 1 && r.rank <= r.total)
})

test('historique des rôles : récent d’abord, cloisonné par groupe, élagué à 20', () => {
  const p = mkPlayer(7, 'loup')
  recordRoles({ key: 'h@g.us', players: [p] })
  recordRoles({ key: 'h@g.us', players: [{ ...p, role: 'garde' }] })
  assert.deepEqual(recentRoles('h@g.us', [p]).get(p), ['garde', 'loup'])
  assert.deepEqual(recentRoles('autre@g.us', [p]).get(p), [])
  for (let i = 0; i < 30; i++) recordRoles({ key: 'h@g.us', players: [{ ...p, role: 'chasseur' }] })
  assert.equal(getDb().prepare("SELECT COUNT(*) c FROM role_history WHERE chat = 'h@g.us'").get().c, 20)
})

test('sauvegarde des parties : écriture, écrasement, suppression', () => {
  const p = mkPlayer(1, 'loup')
  saveGame({ key: 's@g.us', nightNo: 1, witch: { life: true, death: true }, players: [p], deadGroup: null }, 'night')
  saveGame({ key: 's@g.us', nightNo: 2, witch: { life: true, death: true }, players: [p] }, 'day')
  const s = loadSaves().find((x) => x.key === 's@g.us')
  assert.equal(s.nightNo, 2)
  assert.equal(s.resumeAt, 'day')
  clearSave('s@g.us')
  assert.ok(!loadSaves().some((x) => x.key === 's@g.us'))
})

test('recordGame est atomique : une erreur en cours de route n’écrit rien', () => {
  const before = getDb().prepare('SELECT SUM(played) s FROM players').get().s
  assert.throws(() => recordGame({ key: GROUP, nightNo: 1, players: [mkPlayer(1, 'loup'), { ...mkPlayer(2, 'garde'), ids: null }] }, 'loups'))
  assert.equal(getDb().prepare('SELECT SUM(played) s FROM players').get().s, before)
})
