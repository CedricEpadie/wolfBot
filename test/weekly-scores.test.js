import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkPlayer } from './helpers.js'

const { getDb } = await import('../src/persistence/db.js')
const S = await import('../src/persistence/stats.js')
const { weekWindow, previousWeek } = await import('../src/periods.js')

const G = 'sem@g.us'
const now = Date.parse('2026-11-26T12:00:00Z') // jeudi
const W = weekWindow(now)
const LAST = previousWeek(now)
const at = (w, k) => w.start + (k + 1) * 3_600_000 // k-ième heure de la semaine w
let nextId = 100
const P = (name) => ({ ...mkPlayer(++nextId), name })

// a, b, c, d : 4 joueurs persistants
const a = mkPlayer(1, 'loup'), b = mkPlayer(2, 'villageois'), c = mkPlayer(3, 'garde'), d = mkPlayer(4, 'villageois')
const as = (p, role, alive = true, extra = {}) => ({ ...p, role, alive, ...extra })

// Semaine précédente : d gagne 1 fois
S.recordGame({ key: G, nightNo: 2, players: [as(a, 'loup', false), as(b, 'villageois'), as(c, 'garde'), as(d, 'villageois')] }, 'village', { endedAt: at(LAST, 1) })
// Cette semaine : 3 parties
S.recordGame({ key: G, nightNo: 2, players: [as(a, 'loup'), as(b, 'villageois', false), as(c, 'garde', false), as(d, 'voyante')] }, 'loups', { endedAt: at(W, 1) })
S.recordGame({ key: G, nightNo: 3, players: [as(a, 'villageois', true, { wasMayor: true }), as(b, 'loup', false), as(c, 'garde'), as(d, 'voyante', false)] }, 'village', { endedAt: at(W, 5) })
S.recordGame({ key: G, nightNo: 2, players: [as(a, 'loup', false), as(b, 'villageois'), as(c, 'garde'), as(d, 'voyante')] }, 'village', { endedAt: at(W, 9) })

test('classement de la semaine : seules les parties de la fenêtre comptent', () => {
  const top = S.weeklyTop(G, W)
  const byJid = Object.fromEntries(top.map((e) => [e.jid, e]))
  assert.equal(top.length, 4)
  // a : loup gagne (1), village gagne (2), loup perd → 2/3 • b : 1 victoire (partie 3 perdue en loup, partie 1 perdue, partie 4 gagnée) • c, d
  assert.deepEqual([byJid[a.jid].wins, byJid[a.jid].played], [2, 3])
  assert.deepEqual([byJid[b.jid].wins, byJid[b.jid].played], [1, 3])
  assert.deepEqual([byJid[c.jid].wins, byJid[c.jid].played], [2, 3])
  assert.equal(top[0].wins, 2)
  assert.ok(top.every((e, i) => i === 0 || top[i - 1].wins >= e.wins), 'trié par victoires')
  // la semaine précédente est indépendante
  const last = S.weeklyTop(G, LAST)
  assert.equal(last.length, 4)
  assert.ok(last.every((e) => e.played === 1))
})

test('statistiques de la semaine vs totaux à vie', () => {
  const week = S.periodStatsOf(G, a.ids, W)
  assert.equal(week.played, 3)
  assert.equal(week.wins, 2)
  assert.equal(week.winsWolf, 1)
  assert.equal(week.winsVillage, 1)
  assert.equal(week.mayor, 1)
  assert.deepEqual(week.roles, { loup: 2, villageois: 1 })
  assert.equal(week.bestStreak, 2, 'victoires consécutives dans la semaine')
  assert.ok(week.xpWeek > 0)
  const life = S.statsOf(G, a.ids)
  assert.equal(life.played, 4, 'les totaux à vie incluent la semaine précédente')
  assert.equal(S.periodStatsOf(G, a.ids, { start: 0, end: 1 }), null, 'null sans partie dans la fenêtre')
})

test('rang hebdomadaire d’un joueur', () => {
  const r = S.weeklyRankOf(G, c.ids, W)
  assert.equal(r.total, 4)
  assert.ok(r.rank >= 1 && r.rank <= 2)
  assert.equal(S.weeklyRankOf(G, d.ids, { start: 0, end: 1 }), null)
})

test('MVP : meilleur de la semaine avec au moins 2 parties et 1 victoire', () => {
  const mvp = S.weeklyMvp(G, W)
  assert.ok(mvp && mvp.wins === 2 && mvp.played >= 2)
  assert.equal(S.weeklyMvp(G, { start: 0, end: 1 }), null)
  // un joueur ayant gagné sa seule partie ne peut pas être MVP
  const G2 = 'mvp2@g.us'
  const x = P('X'), y = P('Y')
  S.recordGame({ key: G2, nightNo: 1, players: [as(x, 'villageois'), as(y, 'loup', false)] }, 'village', { endedAt: at(W, 2) })
  assert.equal(S.weeklyMvp(G2, W), null, '1 partie < minimum')
  S.recordGame({ key: G2, nightNo: 1, players: [as(x, 'villageois'), as(y, 'loup', false)] }, 'village', { endedAt: at(W, 3) })
  assert.equal(S.weeklyMvp(G2, W).jid, x.jid)
})

test('classement par camp : taux de victoire, minimum de parties, semaine ET global', () => {
  const G3 = 'camp@g.us'
  const w1 = P('Loup1'), w2 = P('Loup2'), v1 = P('Vil1')
  // w1 : 2 parties en loup, 2 victoires • w2 : 2 parties en loup, 1 victoire • v1 : villageois
  S.recordGame({ key: G3, nightNo: 2, players: [as(w1, 'loup'), as(w2, 'loup', false), as(v1, 'villageois', false)] }, 'loups', { endedAt: at(W, 1) })
  S.recordGame({ key: G3, nightNo: 2, players: [as(w1, 'loup'), as(w2, 'loup', false), as(v1, 'villageois')] }, 'village', { endedAt: at(LAST, 1) })
  S.recordGame({ key: G3, nightNo: 2, players: [as(w1, 'loup'), as(w2, 'loup'), as(v1, 'villageois', false)] }, 'loups', { endedAt: at(W, 4) })
  const rows = (list) => list.map((e) => [e.jid, e.wins, e.played]).sort((x, y) => (x[0] < y[0] ? -1 : 1))
  const week = S.roleTop(G3, 'loup', { window: W, minGames: 2 })
  assert.deepEqual(rows(week), rows([{ jid: w1.jid, wins: 2, played: 2 }, { jid: w2.jid, wins: 2, played: 2 }]), 'cette semaine : 2 victoires / 2 parties chacun')
  const global = S.roleTop(G3, 'loup', { minGames: 3 })
  assert.deepEqual(rows(global), rows([{ jid: w1.jid, wins: 2, played: 3 }, { jid: w2.jid, wins: 2, played: 3 }]), 'global : 3 parties en loup chacun, dont celle de la semaine précédente')
  assert.deepEqual(S.roleTop(G3, 'loup', { minGames: 4 }), [], 'minimum non atteint')
  // tri par taux de victoire : un loup à 100 % passe devant un loup à 50 %
  const w3 = P('Loup3')
  S.recordGame({ key: G3, nightNo: 2, players: [as(w3, 'loup'), as(v1, 'villageois', false)] }, 'loups', { endedAt: at(W, 6) })
  S.recordGame({ key: G3, nightNo: 2, players: [as(w3, 'loup', false), as(v1, 'villageois')] }, 'village', { endedAt: at(W, 7) })
  const sorted = S.roleTop(G3, 'loup', { window: W, minGames: 2 })
  assert.equal(sorted.at(-1).jid, w3.jid, 'w3 : 1 victoire / 2 parties (50 %) en dernier')
  assert.ok(sorted.slice(0, 2).every((e) => e.wins === e.played), 'les 100 % en tête')
  // camp village : tous les rôles autres que loup
  const village = S.roleTop(G3, 'village', { minGames: 1 })
  assert.equal(village.length, 1)
  assert.deepEqual([village[0].jid, village[0].wins, village[0].played], [v1.jid, 2, 5], 'v1 : 5 parties en village, 2 victoires')
})

test('recordGame retourne la progression : gain d’XP, niveau avant/après, prestige débloqué', () => {
  const G4 = 'prog@g.us'
  const p = P('Prog')
  const [r1] = S.recordGame({ key: G4, nightNo: 2, players: [as(p, 'villageois')] }, 'village', { endedAt: at(W, 1) })
  assert.equal(r1.gain, 50)
  assert.deepEqual([r1.levelBefore, r1.level], [1, 1])
  const [r2] = S.recordGame({ key: G4, nightNo: 2, players: [as(p, 'villageois')] }, 'village', { endedAt: at(W, 2) })
  assert.deepEqual([r2.xp, r2.levelBefore, r2.level], [100, 1, 2], '100 XP ≥ 60 : niveau 2')
  assert.equal(r2.readyPrestige, false)
  // juste sous le niveau 20 : la prochaine partie débloque le prestige (une seule fois)
  getDb().prepare('UPDATE players SET xp = 3690 WHERE chat = ?').run(G4)
  const [r3] = S.recordGame({ key: G4, nightNo: 2, players: [as(p, 'villageois')] }, 'village', { endedAt: at(W, 3) })
  assert.equal(r3.readyPrestige, true)
  const [r4] = S.recordGame({ key: G4, nightNo: 2, players: [as(p, 'villageois')] }, 'village', { endedAt: at(W, 4) })
  assert.equal(r4.readyPrestige, false, 'annoncé une seule fois')
})

test('prestige : refusé sous le niveau 20, puis XP à zéro, étoile et journal', () => {
  const G5 = 'prest@g.us'
  const p = P('Presti')
  S.recordGame({ key: G5, nightNo: 2, players: [as(p, 'villageois')] }, 'village', { endedAt: at(W, 1) })
  assert.equal(S.passPrestige(G5, p.ids), null, 'niveau 1 : refusé')
  assert.equal(S.passPrestige(G5, new Set(['inconnu'])), null)
  getDb().prepare('UPDATE players SET xp = 3705 WHERE chat = ?').run(G5)
  const r = S.passPrestige(G5, p.ids, 1234)
  assert.deepEqual(r, { prestige: 1, at: 1234 })
  const e = S.statsOf(G5, p.ids)
  assert.deepEqual([e.xp, e.prestige, e.prestigeAt], [0, 1, 1234])
  assert.equal(e.wins, 1, 'victoires conservées')
  assert.equal(getDb().prepare('SELECT COUNT(*) c FROM prestige_log WHERE chat = ?').get(G5).c, 1)
  assert.equal(S.passPrestige(G5, p.ids), null, 'de nouveau niveau 1 : refusé')
})

test('annonces hebdomadaires : marquage par groupe et par semaine', () => {
  assert.equal(S.weekAnnounced(G, LAST.start), false)
  S.markWeekAnnounced(G, LAST.start)
  S.markWeekAnnounced(G, LAST.start)
  assert.equal(S.weekAnnounced(G, LAST.start), true)
  assert.equal(S.weekAnnounced('autre@g.us', LAST.start), false)
  assert.ok(S.chatsWithGames(W).includes(G))
})
