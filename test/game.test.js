import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fastTimers, realWait, makeSock, groupMsg, dmMsg } from './helpers.js'

// Composition fixe pour ce test : Garde, Voyante, Loups et Sorcière sont TOUS présents à la nuit 1, donc l'ordre est toujours vérifié
// (la composition aléatoire a ses propres tests dans roles.test.js).
process.env.COMPOSITION_RANDOM = 'false'

// Partie COMPLÈTE de bout en bout, pilotée par de faux joueurs à travers les vrais gestionnaires de messages.
const real = fastTimers(200)
const { setSock } = await import('../src/whatsapp/socket.js')
const { onMessage } = await import('../src/handlers/messages.js')
const { loadNameAssets, loadEmoji } = await import('../src/cards/assets.js')
const { games } = await import('../src/state.js')
const { phrasesOf } = await import('../src/game/narrator.js')
const { getDb } = await import('../src/persistence/db.js')
loadNameAssets()
loadEmoji()

const N = 10
const GROUP = 'partie@g.us'
const WOLVES = 'loups@g.us'
const DEAD = 'morts@g.us'
const idx = (p) => Number(p.num.slice(-3))

test('une partie de 10 joueurs va jusqu’au bout, avec l’ordre de nuit classique', { timeout: 120000 }, async () => {
  const errors = []
  const origError = console.error
  console.error = (...a) => errors.push(a.join(' '))

  const members = new Set()
  const io = makeSock({
    async groupCreate(name, parts) {
      if (name.includes('Morts')) {
        parts.forEach((p) => members.add(p))
        return { id: DEAD }
      }
      return { id: WOLVES }
    },
    async groupMetadata(j) {
      return { participants: [{ id: '1@s.whatsapp.net', admin: 'admin' }, ...(j === DEAD ? [...members] : []).map((id) => ({ id }))] }
    },
    async groupParticipantsUpdate(j, parts, act) {
      if (j === DEAD) parts.forEach((p) => (act === 'add' ? members.add(p) : members.delete(p)))
      return []
    },
  })
  setSock(io.sock)

  await onMessage(groupMsg(GROUP, 1, '/loup'))
  for (let i = 2; i <= N; i++) await onMessage(groupMsg(GROUP, i, '/loup join')) // le 10ᵉ joueur ne démarre pas encore (max 20)
  await onMessage(groupMsg(GROUP, 1, '/loup go'))

  const t0 = Date.now()
  const voted = new Set()
  let roles = null
  let bet = false // un spectateur (le joueur n° 50, qui ne joue pas) parie dès l’ouverture des paris
  while (Date.now() - t0 < 100000) {
    const g = games.get(GROUP)
    if (!g) {
      if (Date.now() - t0 < 1500) { await realWait(real, 20); continue }
      break
    }
    if (!roles && g.players.every((p) => p.role)) roles = g.players.map((p) => p.role)
    if (!bet && g.bets && g.betsOpen) {
      bet = true
      await onMessage(groupMsg(GROUP, 50, '/loup parier', [g.players[0].jid]))
    }
    for (const [p, pr] of [...(g.prompts || [])]) await onMessage(dmMsg(idx(p), pr.kind === 'witch' ? 'rien' : '1'))
    if (g.hunterPick && !g.hunterPick.asked) {
      g.hunterPick.asked = true
      await onMessage(groupMsg(GROUP, idx(g.hunterPick.hunter), String(1 + Math.floor(Math.random() * g.hunterPick.targets.length))))
    }
    if (g.wolfVote) for (const w of g.wolfVote.wolves) await onMessage(groupMsg(WOLVES, idx(w), '1'))
    if (g.phase === 'day') await onMessage(groupMsg(GROUP, 1, '/loup passer'))
    if (g.phase === 'mayor' || g.phase === 'vote') {
      for (const p of g.players.filter((x) => x.alive)) {
        const k = `${g.phase}${g.nightNo}${p.num}`
        if (voted.has(k)) continue
        voted.add(k)
        const living = g.players.filter((x) => x.alive)
        await onMessage(groupMsg(GROUP, idx(p), g.phase === 'mayor' && idx(p) % 2 ? '/loup vote moi' : 'je vote', [living.find((x) => x !== p).jid]))
      }
    }
    await realWait(real, 20)
  }
  await realWait(real, 800)
  console.error = origError

  // ── la partie est terminée proprement
  assert.ok(roles && roles.length === N, 'les rôles ont été distribués')
  assert.ok(!games.has(GROUP), 'la partie est terminée')
  assert.deepEqual(errors, [], 'aucune erreur interne pendant la partie')
  const groupEvents = io.events.filter((e) => e.to === GROUP)
  assert.ok(groupEvents.some((e) => (e.text || e.caption || '').includes('FIN DE PARTIE')), 'récap de fin annoncé')
  assert.ok(groupEvents.some((e) => e.image && (e.caption || '').includes('FIN DE PARTIE')), 'récap de fin en image')
  assert.ok(groupEvents.some((e) => e.image && (e.caption || '').includes('Classement de la semaine')), 'podium de fin de partie = classement de la semaine')

  // ── vie sociale : paris des spectateurs ouverts puis réglés, composition gardée pour la revanche
  assert.ok(bet, 'les paris se sont ouverts')
  assert.ok(groupEvents.some((e) => (e.text || '').includes('*Spectateurs*')), 'ouverture des paris annoncée')
  assert.ok(groupEvents.some((e) => (e.text || '').includes('Paris des spectateurs')), 'résultat des paris annoncé')
  assert.equal(getDb().prepare('SELECT COUNT(*) c FROM spectator_bets').get().c, 1, 'le pari du spectateur est enregistré')
  assert.equal(getDb().prepare('SELECT COUNT(*) c FROM last_roster WHERE chat = ?').get(GROUP).c, 1, 'composition gardée pour /loup revanche')

  // ── persistance : statistiques, historique des rôles, plus de sauvegarde en cours
  const db = getDb()
  assert.equal(db.prepare('SELECT COUNT(*) c FROM game_history').get().c, 1)
  assert.equal(db.prepare('SELECT COUNT(*) c FROM role_history').get().c, N)
  assert.equal(db.prepare('SELECT COUNT(*) c FROM saved_games').get().c, 0)
  assert.equal(db.prepare('SELECT SUM(played) s FROM players').get().s, N)

  // ── journal des événements : une ligne par joueur, et les votes du village (au moins un jour a eu lieu)
  const gameId = db.prepare('SELECT id FROM game_history').get().id
  assert.equal(db.prepare('SELECT COUNT(*) c FROM player_games WHERE game_id = ?').get(gameId).c, N, 'une ligne par joueur')
  assert.equal(db.prepare('SELECT COUNT(DISTINCT num) c FROM player_games WHERE game_id = ?').get(gameId).c, N)
  assert.ok(db.prepare('SELECT COUNT(*) c FROM player_games WHERE game_id = ? AND won = 1').get(gameId).c >= 1, 'au moins un vainqueur')
  const votes = db.prepare('SELECT * FROM vote_log WHERE game_id = ?').all(gameId)
  assert.ok(votes.length >= 1, 'les votes du village sont enregistrés')
  assert.ok(votes.every((v) => v.voter !== v.target && v.voter_role && v.target_role), 'on ne vote jamais pour soi, rôles renseignés')
  assert.equal(new Set(votes.map((v) => `${v.night}:${v.voter}`)).size, votes.length, 'un seul vote par joueur et par nuit')

  // ── ORDRE DE LA NUIT : Garde → Voyante → Loups → Sorcière, identique chaque nuit
  const texts = groupEvents.filter((e) => e.text).map((e) => e.text)
  const order = ['garde', 'voyante', 'loups', 'sorciere']
  let nightsChecked = 0
  for (let n = 1; ; n++) {
    const from = texts.findIndex((t) => t.includes(`*NUIT ${n}*`))
    if (from < 0) break
    const to = texts.findIndex((t, i) => i > from && t.includes(`*JOUR ${n}*`))
    const slice = texts.slice(from, to < 0 ? undefined : to)
    const found = order.map((r) => slice.findIndex((t) => phrasesOf(`${r}.start`).includes(t))).filter((i) => i >= 0)
    // Nuit 1 : tous les rôles sont vivants. Ensuite, un rôle dont le détenteur est mort n'est plus annoncé : on vérifie l'ordre de ceux qui le sont.
    if (n === 1) assert.equal(found.length, 4, 'nuit 1 : les 4 réveils sont annoncés')
    assert.deepEqual(found, [...found].sort((a, b) => a - b), `nuit ${n} : ordre Garde → Voyante → Loups → Sorcière`)
    nightsChecked++
  }
  assert.ok(nightsChecked >= 1)
})
