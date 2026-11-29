import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkPlayer } from './helpers.js'

const { getDb } = await import('../src/persistence/db.js')
const { recordGame } = await import('../src/persistence/stats.js')
const { saveGame, loadSaves } = await import('../src/persistence/saves.js')

const G = 'events@g.us'

test('recordGame : une ligne par joueur (rôle, victoire, survie, mort, maire) liée à la partie', () => {
  const a = mkPlayer(21, 'loup', true)
  const b = mkPlayer(22, 'villageois', false, { death: { kind: 'vote', no: 1 } })
  const c = mkPlayer(23, 'garde', false, { death: { kind: 'wolves', no: 2 }, wasMayor: true })
  recordGame({ key: G, nightNo: 2, players: [a, b, c], voteLog: [] }, 'loups')

  const d = getDb()
  const game = d.prepare('SELECT * FROM game_history WHERE chat = ?').get(G)
  const rows = d.prepare('SELECT * FROM player_games WHERE chat = ? ORDER BY num').all(G)
  assert.equal(rows.length, 3)
  assert.ok(rows.every((r) => r.game_id === game.id && r.players === 3 && r.nights === 2 && r.ended_at === game.ended_at))
  const [ra, rb, rc] = rows
  assert.deepEqual([ra.role, ra.won, ra.survived, ra.death_kind], ['loup', 1, 1, null])
  assert.deepEqual([rb.role, rb.won, rb.survived, rb.death_kind, rb.death_night], ['villageois', 0, 0, 'vote', 1])
  assert.deepEqual([rc.role, rc.mayor, rc.death_kind, rc.death_night], ['garde', 1, 'wolves', 2])
})

test('recordGame : journal des votes avec les rôles du votant et de la cible', () => {
  const a = mkPlayer(31, 'loup')
  const b = mkPlayer(32, 'villageois')
  const c = mkPlayer(33, 'voyante')
  const g = 'votes@g.us'
  recordGame(
    {
      key: g,
      nightNo: 2,
      players: [a, b, c],
      voteLog: [
        { night: 1, voter: b, target: a },
        { night: 1, voter: c, target: a },
        { night: 2, voter: a, target: c },
      ],
    },
    'village'
  )
  const votes = getDb().prepare('SELECT * FROM vote_log WHERE chat = ? ORDER BY id').all(g)
  assert.equal(votes.length, 3)
  assert.deepEqual([votes[0].night, votes[0].voter, votes[0].target, votes[0].voter_role, votes[0].target_role], [1, b.num, a.num, 'villageois', 'loup'])
  assert.equal(votes[2].target_role, 'voyante')
  const gameId = getDb().prepare('SELECT id FROM game_history WHERE chat = ?').get(g).id
  assert.ok(votes.every((v) => v.game_id === gameId))
})

test('égalité : personne ne gagne, et une période se lit par fenêtre de dates', () => {
  const g = 'egalite@g.us'
  recordGame({ key: g, nightNo: 1, players: [mkPlayer(41, 'loup', false), mkPlayer(42, 'villageois', false)] }, 'egalite')
  const d = getDb()
  assert.equal(d.prepare('SELECT SUM(won) AS w FROM player_games WHERE chat = ?').get(g).w, 0)
  const since = Date.now() - 7 * 24 * 3600 * 1000
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM player_games WHERE chat = ? AND ended_at >= ?').get(g, since).n, 2)
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM player_games WHERE chat = ? AND ended_at >= ?').get(g, Date.now() + 1000).n, 0)
})

test('sauvegarde : le journal des votes est conservé (reprise après redémarrage)', () => {
  const a = mkPlayer(51, 'loup')
  const b = mkPlayer(52, 'villageois')
  saveGame({ key: 'save@g.us', starter: a, nightNo: 2, witch: { life: true, death: true }, players: [a, b], voteLog: [{ night: 1, voter: b, target: a }] }, 'day')
  const saved = loadSaves().find((s) => s.key === 'save@g.us')
  assert.deepEqual(saved.voteLog, [{ night: 1, voter: b.num, target: a.num }])
})
