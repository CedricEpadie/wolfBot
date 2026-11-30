import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkPlayer } from './helpers.js'

const S = await import('../src/persistence/stats.js')
const I = await import('../src/persistence/insights.js')
const { getDb } = await import('../src/persistence/db.js')
const { titleProgress } = await import('../src/titles.js')
const { STYLE_BY_ID, STYLES, compatLine } = await import('../src/style.js')
const { weekStart, monthWindow, previousMonth } = await import('../src/periods.js')

const H = 3_600_000
let clock = Date.now() - 200 * H
const tick = () => (clock += H)
// joueur de partie : rôle, vivant ou non, extras (death, wasMayor, msgs…)
const P = (i, role, alive = true, extra = {}) => ({ ...mkPlayer(i, role), role, alive, ...extra })
const game = (chat, players, winner, { votes = [], nights = 3, at = tick() } = {}) => {
  const byIdx = Object.fromEntries(players.map((p) => [p.jid, p]))
  const voteLog = votes.map(([night, voter, target]) => ({ night, voter: byIdx[voter.jid], target: byIdx[target.jid] }))
  return S.recordGame({ key: chat, nightNo: nights, players, voteLog }, winner, { endedAt: at })
}

test('catalogue : au moins 12 styles, identifiants uniques, chaque style a ses textes', () => {
  assert.ok(STYLES.length >= 12)
  assert.equal(new Set(STYLES.map((s) => s.id)).size, STYLES.length)
  for (const st of [...STYLES, STYLE_BY_ID.regulier]) {
    assert.ok(st.emoji && st.label && st.joke && typeof st.score === 'function')
    assert.equal(typeof st.figure({ games: 4, winRate: 0.5, msgPerGame: 3, accuracy: 0.5, survivalRate: 1, earlyRate: 0, mayorRate: 0, wolfWins: 1, wolfGames: 2, distinctRoles: 5, receivedPerGame: 1 }, {}), 'string')
  }
})

test('surnom : rien avant 4 parties, puis « Le Fin Limier » pour qui démasque les loups', () => {
  const chat = 'style1@g.us'
  const X = (alive, death) => P(1, 'villageois', alive, death ? { death } : {})
  const L = P(2, 'loup', false, { death: { kind: 'vote', no: 1 } })
  const V1 = P(3, 'villageois'), V2 = P(4, 'garde')
  const play = (i) => {
    const x = X(i % 2 === 0, i % 2 === 0 ? null : { kind: 'wolves', no: 2 })
    const l = { ...L }
    game(chat, [x, l, { ...V1 }, { ...V2 }], i % 2 ? 'village' : 'loups', { votes: [[1, x, l], [1, V1, V2], [2, x, l]] })
    return S.recordGame ? [x.num, V1.num] : []
  }
  const nums = []
  for (let i = 0; i < 3; i++) nums.push(...play(i))
  assert.deepEqual(I.refreshStyles(chat, [P(1).num]), [], 'seulement 3 parties : pas encore de surnom')
  assert.equal(I.styleInfoOf(chat, P(1).num).id, null)
  assert.equal(I.styleInfoOf(chat, P(1).num).games, 3)
  play(3)
  const ch = I.refreshStyles(chat, [P(1).num])
  assert.equal(ch.length, 1)
  assert.deepEqual([ch[0].first, ch[0].from, ch[0].to], [true, null, 'limier'])
  assert.match(ch[0].reason, /100 % de ses votes sur des loups \(8\/8\)/)
  assert.equal(I.styleInfoOf(chat, P(1).num).id, 'limier')
  assert.deepEqual(I.refreshStyles(chat, [P(1).num]), [], 'inchangé : aucune annonce')
})

test('surnom : changement quand l’ancien ne s’applique plus ; hystérésis sinon', () => {
  const chat = 'style2@g.us'
  const Z = (i) => P(11, 'villageois', i !== 1, i === 1 ? { death: { kind: 'wolves', no: 2 } } : {}) // survit 3 fois sur 4 → 75 %
  for (let i = 0; i < 4; i++) game(chat, [Z(i), P(12, 'loup', false), P(13, 'villageois'), P(14, 'garde')], 'village')
  const z = P(11).num
  const db = getDb()
  // « Le Survivant » : 0,75 / 0,65 = 1,15 → juste au-dessus du seuil
  assert.equal(I.refreshStyles(chat, [z])[0].to, 'survivant')
  // un style qui ne s’applique pas du tout (Le Bavard, sans messages) est remplacé
  db.prepare('UPDATE players SET style = ? WHERE chat = ? AND num = ?').run('bavard', chat, z)
  const ch = I.refreshStyles(chat, [z])
  assert.deepEqual([ch[0].from, ch[0].to, ch[0].first], ['bavard', 'survivant', false])
  // hystérésis : « Régulier » (score 1) ne cède pas à un style à 1,15 (< 1,25 × 1)
  db.prepare('UPDATE players SET style = ? WHERE chat = ? AND num = ?').run('regulier', chat, z)
  assert.deepEqual(I.refreshStyles(chat, [z]), [], 'on garde le surnom actuel')
  assert.equal(db.prepare('SELECT style FROM players WHERE chat = ? AND num = ?').get(chat, z).style, 'regulier')
})

test('surnoms de parole : Bavard / Silencieux relatifs au groupe, messages inconnus ignorés', () => {
  const chat = 'talk@g.us'
  const talk = { 21: 30, 22: 10, 23: 10, 24: 10, 25: 2 } // Bavard, trois moyens, Silencieux
  for (let g = 0; g < 4; g++) {
    game(chat, Object.entries(talk).map(([i, msgs]) => P(Number(i), Number(i) === 22 ? 'loup' : 'villageois', true, { msgs })), 'village')
  }
  const { metrics, baselines } = I.chatProfile(chat)
  assert.equal(baselines.msgMedian, 10)
  assert.equal(I.styleInfoOf(chat, P(21).num).m.msgPerGame, 30)
  const bav = I.refreshStyles(chat, [P(21).num, P(25).num, P(23).num])
  const byNum = Object.fromEntries(bav.map((c) => [c.num, c.to]))
  assert.equal(byNum[P(21).num], 'bavard')
  assert.equal(byNum[P(25).num], 'silencieux')
  assert.ok(!(P(23).num in byNum) || byNum[P(23).num] !== 'bavard')
  assert.match(bav.find((c) => c.to === 'bavard').reason, /30 messages par partie \(médiane du groupe : 10\)/)
  // parties d’avant le comptage (messages NULL) : donnée inconnue, jamais « 0 message »
  getDb().prepare('UPDATE player_games SET messages = NULL WHERE chat = ? AND num = ?').run(chat, P(25).num)
  assert.equal(I.styleInfoOf(chat, P(25).num).m.msgGames, 0)
  assert.equal(STYLE_BY_ID.silencieux.score(I.styleInfoOf(chat, P(25).num).m, baselines), 0)
})

test('titres : progression, loups démasqués (le vote doit avoir éliminé le loup)', () => {
  const chat = 'titres@g.us'
  const t0 = I.titleStats(chat, P(31).num)
  assert.equal(t0.played, 0)
  const x = P(31, 'villageois'), l = P(32, 'loup', false, { death: { kind: 'vote', no: 1 } }), v = P(33, 'garde')
  game(chat, [x, l, v], 'village', { votes: [[1, x, l], [2, x, v]] }) // x démasque l (éliminé au vote de la nuit 1)
  const l2 = P(32, 'loup', false, { death: { kind: 'wolves', no: 1 } }) // ce loup meurt autrement : voter contre lui ne compte pas
  game(chat, [P(31, 'villageois'), l2, P(33, 'garde')], 'loups', { votes: [[1, x, l2]] })
  const t = I.titleStats(chat, x.num)
  assert.equal(t.unmasked, 1)
  assert.equal(t.played, 2)
  const p = titleProgress({ winsWolf: 5, unmasked: 3, survived: 0, mayor: 0, bestStreak: 0, played: 0, prestige: 0 })
  assert.deepEqual(p.earned.map((e) => e.id), ['menteur'])
  assert.deepEqual(p.next, { label: 'Détective', what: 'loups démasqués', have: 3, need: 5 })
  assert.equal(titleProgress({ winsWolf: 9, unmasked: 9, survived: 99, mayor: 9, bestStreak: 9, played: 99, prestige: 1 }).next, null)
})

test('rivaux : bête noire, cible favorite, loup démasqué (minimum 2 votes)', () => {
  const chat = 'rivaux@g.us'
  const mk = () => [P(41, 'villageois'), P(42, 'loup', false, { death: { kind: 'vote', no: 1 } }), P(43, 'villageois'), P(44, 'garde')]
  for (let i = 0; i < 3; i++) {
    const [a, l, b, c] = mk()
    game(chat, [a, l, b, c], 'village', { votes: [[1, a, l], [1, b, a], [1, c, a], [2, b, c]] })
  }
  const r = I.rivalsOf(chat, P(41).num)
  assert.deepEqual([r.nemesis.name, r.nemesis.n, r.nemesis.wrong], ['Joueur43', 3, 3], 'b vote contre a à chaque partie (à tort : a est innocent)')
  assert.deepEqual([r.target.name, r.target.n], ['Joueur42', 3])
  assert.deepEqual([r.unmasked.name, r.unmasked.n], ['Joueur42', 3])
  assert.equal(I.rivalsOf(chat, P(42).num).unmasked, null, 'un loup ne « démasque » personne')
  assert.equal(I.rivalsOf(chat, P(44).num, 5).nemesis, null, 'minimum non atteint')
})

test('duel : parties communes, qui gagne quand l’autre perd, qui accuse qui', () => {
  const chat = 'duel@g.us'
  const [a, b] = [P(51, 'villageois'), P(52, 'loup')]
  game(chat, [a, b, P(53, 'garde')], 'village', { votes: [[1, a, b], [1, a, b]] }) // a gagne, b perd
  game(chat, [P(51, 'loup'), P(52, 'villageois'), P(53, 'garde')], 'loups') // a gagne, b perd
  game(chat, [P(51, 'villageois'), P(52, 'garde'), P(53, 'garde')], 'village', { votes: [[1, P(52), P(51)]] }) // les deux gagnent
  const v = I.versusOf(chat, a.num, b.num)
  assert.deepEqual([v.together, v.aOnly, v.bOnly, v.both], [3, 2, 0, 1])
  assert.deepEqual([v.votesAB, v.votesBA], [2, 1], 'a a voté 2 fois contre b, b une fois contre a')
  const w = I.versusOf(chat, a.num, b.num, { start: 0, end: 1 })
  assert.deepEqual([w.together, w.votesAB], [0, 0], 'fenêtre vide')
})

test('records du groupe : série, semaine, bluff, plus longue partie, niveau, hall des prestiges', () => {
  const chat = 'records@g.us'
  const at0 = Date.now() - 2 * H
  const l = (alive = true) => P(62, 'loup', alive)
  game(chat, [P(61, 'villageois', false), l(), P(63, 'garde', false)], 'loups', { votes: [[1, P(61), P(62)], [2, P(63), P(62)], [3, P(61), P(62)]], nights: 4, at: at0 })
  game(chat, [P(61, 'villageois', false), l(), P(63, 'garde')], 'loups', { votes: [[1, P(61), P(62)]], nights: 2, at: at0 + 1 })
  const r = I.recordsOf(chat)
  assert.deepEqual([r.streak.name, r.streak.value], ['Joueur62', 2], 'le loup a gagné 2 fois de suite')
  assert.deepEqual([r.week.name, r.week.wins, r.week.at], ['Joueur62', 2, weekStart(at0)])
  assert.deepEqual([r.bluff.name, r.bluff.value], ['Joueur62', 3], 'loup qui a reçu 3 votes dans une partie gagnée par les loups')
  assert.deepEqual([r.longest.nights, r.biggest.players], [4, 3])
  assert.equal(r.topLevel.level >= 2, true)
  assert.deepEqual(r.hall, [])
  getDb().prepare('UPDATE players SET xp = 3705 WHERE chat = ? AND jid = ?').run(chat, P(62).jid)
  S.passPrestige(chat, P(62).ids, 777)
  const r2 = I.recordsOf(chat)
  assert.deepEqual(r2.hall.map((h) => [h.name, h.prestige, h.at]), [['Joueur62', 1, 777]])
  assert.equal(r2.topLevel.prestige, 1)
  assert.equal(I.recordsOf('vide@g.us').streak, null)
  assert.equal(I.recordsOf('vide@g.us').bluff, null)
})

test('portrait du groupe : totaux, taux des loups, jour et heure favoris, tendance mensuelle', () => {
  const chat = 'groupe@g.us'
  const now = Date.parse('2026-11-30T12:00:00Z')
  const thisMonth = monthWindow(now)
  const lastMonth = previousMonth(now)
  // samedi 28 nov. 2026 à 20 h locale (UTC+1) = 19:00 UTC ; trois parties ce mois-ci, deux le mois dernier
  const sat = (d) => Date.parse(`2026-11-${String(d).padStart(2, '0')}T19:00:00Z`)
  const mk = (k) => [P(71, 'loup'), P(72, 'villageois', false), P(73 + k, 'garde')]
  game(chat, mk(0), 'loups', { at: sat(7) }) // samedi 7 nov.
  game(chat, mk(0), 'village', { at: sat(14) })
  game(chat, mk(0), 'loups', { at: sat(21) })
  game(chat, mk(1), 'loups', { at: Date.parse('2026-10-24T19:00:00Z') })
  game(chat, mk(1), 'village', { at: Date.parse('2026-10-10T19:00:00Z') })
  const g = I.groupSummary(chat, now)
  assert.equal(g.total, 5)
  assert.equal(g.players, 4)
  assert.equal(g.wolfRate, 60)
  assert.equal(g.favDow, 6, 'samedi')
  assert.equal(g.favHour, 20)
  assert.deepEqual(g.month, { games: 3, wolfRate: 67 })
  assert.deepEqual(g.prevMonth, { games: 2, wolfRate: 50 })
  assert.ok(thisMonth.start > lastMonth.start)
  assert.equal(I.groupSummary('vide@g.us', now).total, 0)
})

test('duel : ligne de compatibilité des styles avec les chiffres', () => {
  const b = { msgMedian: 14, receivedMean: 1 }
  const a = { id: 'bavard', m: { msgPerGame: 19 } }
  const s = { id: 'silencieux', m: { msgPerGame: 3 } }
  assert.equal(compatLine(a, s, b), '🗣️ Le Bavard (19 msg/partie) contre 🤐 Le Silencieux (3 msg/partie) : le choc des méthodes')
  assert.match(compatLine(a, { ...a }, b), /jumeaux de style/)
  assert.match(compatLine(a, { id: 'survivant', m: { survivalRate: 0.7 } }, b), /deux styles, un seul gagnant/)
  assert.equal(compatLine(a, null, b), null, 'un joueur sans surnom : pas de ligne')
})
