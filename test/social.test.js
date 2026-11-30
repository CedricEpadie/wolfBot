import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkPlayer } from './helpers.js'

const S = await import('../src/persistence/stats.js')
const SO = await import('../src/persistence/social.js')
const { getDb } = await import('../src/persistence/db.js')
const { weekWindow } = await import('../src/periods.js')
const { stageLine, returnLines } = await import('../src/staging.js')
const { assignRolesAvoiding } = await import('../src/game/assignment.js')
const { composition } = await import('../src/game/roles.js')

const DAY = 86_400_000
const H = 3_600_000
let clock = Date.now() - 400 * H
const tick = () => (clock += H)
const P = (i, role = 'villageois', alive = true, extra = {}) => ({ ...mkPlayer(i), role, alive, ...extra })
const game = (chat, players, winner, votes = [], at = tick()) => {
  const by = Object.fromEntries(players.map((p) => [p.jid, p]))
  return S.recordGame({ key: chat, nightNo: 2, players, voteLog: votes.map(([n, a, b]) => ({ night: n, voter: by[a.jid], target: by[b.jid] })) }, winner, { endedAt: at })
}

test('paris : un pari est juste si le joueur désigné est un loup ; enregistré avec la partie', () => {
  const chat = 'bet1@g.us'
  const players = [P(1), P(2, 'loup', false), P(3, 'garde')]
  const g = { key: chat, nightNo: 2, players, bets: [
    { num: '237600000090', jid: mkPlayer(90).jid, name: 'Spec90', target: players[1].num }, // désigne le loup : juste
    { num: '237600000091', jid: mkPlayer(91).jid, name: 'Spec91', target: players[2].num }, // désigne le garde : faux
    { num: '237600000092', jid: mkPlayer(92).jid, name: 'Spec92', target: 'inconnu' }, // joueur introuvable : ignoré
  ] }
  S.recordGame(g, 'village', { endedAt: Date.now() })
  assert.ok(g.gameId, 'recordGame donne l’identifiant de la partie')
  const res = SO.settleBets(g)
  assert.deepEqual(res.map((r) => [r.name, r.correct]), [['Spec90', true], ['Spec91', false]])
  const rows = getDb().prepare('SELECT * FROM spectator_bets WHERE chat = ? ORDER BY id').all(chat)
  assert.deepEqual(rows.map((r) => [r.target_role, r.correct, r.game_id]), [['loup', 1, g.gameId], ['garde', 0, g.gameId]])
  assert.deepEqual(SO.settleBets({ ...g, bets: [] }), [], 'aucun pari : rien')
})

test('classement des voyants : bons paris, puis taux, puis moins de paris ; semaine ou global', () => {
  const chat = 'bet2@g.us'
  const W = weekWindow()
  const old = Date.now() - 30 * DAY
  const spec = (i) => ({ num: String(i), jid: mkPlayer(i).jid, name: `Voyant${i}` })
  const play = (bets, at) => {
    const players = [P(1), P(2, 'loup', false), P(3)]
    const g = { key: chat, nightNo: 2, players, bets: bets.map(([i, t]) => ({ ...spec(i), target: players[t].num })) }
    S.recordGame(g, 'village', { endedAt: at })
    SO.settleBets(g, { endedAt: at })
  }
  // t = 1 : le loup (juste) ; t = 2 : un villageois (faux)
  play([[91, 1], [92, 1], [93, 2]], Date.now() - 1000)
  play([[91, 1], [92, 2], [93, 2]], Date.now() - 500)
  play([[94, 1]], old) // une partie ancienne : hors de la semaine, mais comptée « depuis le début »
  const week = SO.voyantsTop(chat, W)
  assert.deepEqual(week.map((e) => [e.name, e.wins, e.played]), [['Voyant91', 2, 2], ['Voyant92', 1, 2], ['Voyant93', 0, 2]])
  const global = SO.voyantsTop(chat, null)
  assert.deepEqual(global.map((e) => [e.name, e.wins, e.played]), [['Voyant91', 2, 2], ['Voyant94', 1, 1], ['Voyant92', 1, 2], ['Voyant93', 0, 2]], 'à bons paris égaux : meilleur taux d’abord')
  assert.deepEqual(SO.voyantsTop('vide@g.us', null), [])
})

test('dernière composition : joueurs, identifiants et loups conservés', () => {
  const chat = 'roster@g.us'
  const players = [P(1, 'loup'), P(2, 'villageois'), P(3, 'loup', false)]
  SO.saveLastRoster({ key: chat, players, starter: players[0] }, 1234)
  const r = SO.lastRosterOf(chat)
  assert.equal(r.at, 1234)
  assert.deepEqual(r.players.map((p) => p.jid), players.map((p) => p.jid))
  assert.ok(r.players[0].ids instanceof Set && r.players[0].ids.has(players[0].num))
  assert.deepEqual([...r.wolves].sort(), [players[0].num, players[2].num].sort())
  SO.saveLastRoster({ key: chat, players: players.slice(0, 2), starter: players[1] }, 5678)
  assert.equal(SO.lastRosterOf(chat).at, 5678, 'la plus récente remplace la précédente')
  assert.equal(SO.lastRosterOf('autre@g.us'), null)
})

test('revanche : jamais exactement les mêmes loups (ni plus de tirages que nécessaire)', () => {
  const players = Array.from({ length: 8 }, (_, i) => P(i + 1))
  const roles = composition(8)
  const wolvesIn = (m) => [...m].filter(([, r]) => r === 'loup').map(([p]) => p.num)
  const nb = wolvesIn(new Map(players.map((p, i) => [p, roles[i]]))).length
  assert.ok(nb >= 1)
  // loups précédents : les nb premiers joueurs
  const avoid = new Set(players.slice(0, nb).map((p) => p.num))
  for (let k = 0; k < 300; k++) {
    const m = assignRolesAvoiding(players, roles, new Map(), avoid)
    const w = wolvesIn(m)
    assert.ok(!(w.length === avoid.size && w.every((n) => avoid.has(n))), 'mêmes loups interdits')
  }
  assert.equal(assignRolesAvoiding(players, roles, new Map(), null).size, 8, 'sans contrainte : tirage normal')
})

test('retours : absent depuis plus de 14 jours ; joueurs inconnus ignorés ; record de semaines d’affilée', () => {
  const chat = 'retour@g.us'
  const now = Date.now()
  const week = (n) => now - n * 7 * DAY
  // le joueur 1 a joué 3 semaines d’affilée (il y a 9, 8 et 7 semaines) puis a disparu ; le joueur 2 a joué hier
  for (const n of [9, 8, 7]) game(chat, [P(1), P(2, 'loup', false)], 'village', [], week(n))
  game(chat, [P(2), P(3, 'loup', false)], 'village', [], now - DAY)
  const back = SO.returningPlayers(chat, [P(1), P(2), P(3), P(99)], 14, now)
  assert.equal(back.length, 1)
  assert.deepEqual([back[0].jid, back[0].best], [P(1).jid, 3])
  assert.ok(back[0].days >= 49)
  assert.deepEqual(SO.returningPlayers(chat, [P(2)], 14, now), [], 'a joué hier')
  assert.deepEqual(SO.returningPlayers(chat, [P(99)], 14, now), [], 'jamais vu : on ne sait pas depuis quand')
  assert.equal(SO.weekStreaks(chat, P(1).num).best, 3)
  assert.equal(SO.weekStreaks(chat, P(1).num).weeks, 3)
  // les semaines non consécutives ne s’additionnent pas
  game(chat, [P(1), P(2, 'loup', false)], 'village', [], week(4))
  assert.equal(SO.weekStreaks(chat, P(1).num).best, 3)
  assert.equal(SO.weekStreaks(chat, P(1).num).weeks, 4)
})

test('rivalités : accusations croisées, acharnement à sens unique, duo complice ; délai avant de recommencer', () => {
  const chat = 'stage@g.us'
  const a = P(1), b = P(2), c = P(3), d = P(4), e = P(5)
  // a ↔ b : 3 votes chacun (rivalité) ; c → d : 5 votes contre 0 (acharnement) ; a et e : duo (4 parties, 3 victoires communes)
  for (let i = 0; i < 3; i++) game(chat, [P(1), P(2), P(3), P(4)], 'village', [[1, a, b], [1, b, a]])
  // d est loup dans ces parties (il perd quand le village gagne) : c et d ne forment pas un duo complice
  for (let i = 0; i < 2; i++) game(chat, [P(3), P(4, 'loup', false)], 'village', [[1, c, d], [2, c, d]])
  game(chat, [P(3), P(4, 'loup', false)], 'village', [[1, c, d]])
  for (const w of ['village', 'village', 'village', 'loups']) game(chat, [P(1, 'villageois'), P(5, w === 'village' ? 'garde' : 'loup', false)], w, [])
  const now = Date.now()
  const roster = [P(1), P(2), P(3), P(4), P(5)]
  const out = SO.stagingFor(chat, roster, now)
  const kinds = out.map((o) => o.kind)
  assert.ok(kinds.includes('rivalry'), 'la rivalité (mutuelle) passe avant l’acharnement')
  assert.ok(!kinds.includes('obsession'), 'une seule mise en scène de tension à la fois')
  assert.equal(out.find((o) => o.kind === 'rivalry').ab, 3)
  const duo = out.find((o) => o.kind === 'duo')
  assert.ok(duo && duo.both >= 3 && [duo.a, duo.b].sort().join() === [a.jid, e.jid].sort().join())
  // une fois mises en scène : plus rien pendant le délai, puis l’acharnement prend le relais
  SO.markStaged(chat, out, now)
  const next = SO.stagingFor(chat, roster, now + DAY)
  assert.deepEqual(next.map((o) => o.kind), ['obsession'], 'rivalité et duo en pause, l’acharnement devient visible')
  assert.deepEqual([next[0].a, next[0].b, next[0].n], [c.jid, d.jid, 5])
  // après le délai de 3 jours : la rivalité et le duo reviennent (l'acharnement n'a pas été marqué mais la rivalité passe avant)
  assert.deepEqual(SO.stagingFor(chat, roster, now + 5 * DAY).map((o) => o.kind), ['rivalry', 'duo'])
  // seuls les joueurs présents comptent
  assert.deepEqual(SO.stagingFor(chat, [P(1), P(3)], now + 10 * DAY), [])
  assert.deepEqual(SO.stagingFor(chat, [P(1)], now), [])
})

test('phrases : noms et chiffres, jamais de rôle', () => {
  const tag = (j) => `@${j.slice(-3)}`
  const first = (list) => list[0]
  assert.match(stageLine({ kind: 'rivalry', a: 'x001', b: 'y002', ab: 3, ba: 4 }, tag, first), /@001 et @002 .*7 fois/)
  assert.match(stageLine({ kind: 'obsession', a: 'x001', b: 'y002', n: 6 }, tag, first), /@001 a voté 6 fois contre @002/)
  assert.match(stageLine({ kind: 'duo', a: 'x001', b: 'y002', together: 5, both: 4 }, tag, first), /gagné 4 parties sur 5/)
  for (const kind of ['rivalry', 'obsession', 'duo']) for (let i = 0; i < 20; i++) assert.doesNotMatch(stageLine({ kind, a: 'a111', b: 'b222', ab: 3, ba: 3, n: 5, both: 3, together: 4 }, tag), /loup|villageois|sorci|voyante|garde|chasseur/i)
  const lines = returnLines([1, 2, 3, 4, 5, 6].map((i) => ({ jid: `x00${i}`, days: 20 + i, best: i % 2 ? 1 : 4 })), tag)
  assert.equal(lines.length, 5, '4 retours + une ligne de résumé')
  assert.match(lines[0], /Content de te revoir @001 ! Ça faisait 21 jours\. Ta série de semaines repart ici\./)
  assert.match(lines[1], /ton record : 4 semaines d’affilée/)
  assert.match(lines[4], /2 autre\(s\) retour\(s\)/)
})
