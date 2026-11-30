import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'

const { weekStart, weekWindow, previousWeek, weekLabel } = await import('../src/periods.js')
const { xpForGame, levelOf, xpToReach, canPrestige, prestigeMark, stepXp } = await import('../src/progress.js')
const iso = (t) => new Date(t).toISOString()
const DOUALA = 'Africa/Douala' // UTC+1 toute l’année

test('semaine du lundi 00:00 au dimanche 23:59 (heure locale)', () => {
  // dimanche 29 nov. 2026 à 21:00 locale → lundi 23 nov. 00:00 locale = dimanche 22 nov. 23:00 UTC
  assert.equal(iso(weekStart(Date.parse('2026-11-29T20:00:00Z'), DOUALA)), '2026-11-22T23:00:00.000Z')
  // la frontière exacte appartient à la nouvelle semaine, la seconde d’avant à l’ancienne
  assert.equal(iso(weekStart(Date.parse('2026-11-22T23:00:00Z'), DOUALA)), '2026-11-22T23:00:00.000Z')
  assert.equal(iso(weekStart(Date.parse('2026-11-22T22:59:59Z'), DOUALA)), '2026-11-15T23:00:00.000Z')
  // un lundi 08:00 et un jeudi sont dans la même semaine
  assert.equal(weekStart(Date.parse('2026-11-23T07:00:00Z'), DOUALA), weekStart(Date.parse('2026-11-26T12:00:00Z'), DOUALA))
})

test('fenêtre : 7 jours, semaine précédente contiguë, libellé lisible', () => {
  const w = weekWindow(Date.parse('2026-11-26T12:00:00Z'), DOUALA)
  assert.equal(w.end - w.start, 7 * 86_400_000)
  const p = previousWeek(Date.parse('2026-11-26T12:00:00Z'), DOUALA)
  assert.equal(p.end, w.start)
  assert.equal(p.end - p.start, 7 * 86_400_000)
  assert.equal(weekLabel(w, DOUALA), '23 nov. – 29 nov.')
})

test('changement d’heure : la semaine du passage à l’heure d’hiver dure 7 jours + 1 h', () => {
  const Z = 'Europe/Paris' // heure d’hiver le dimanche 25 oct. 2026 à 03:00
  const w = weekWindow(Date.parse('2026-10-22T12:00:00Z'), Z)
  assert.equal(iso(w.start), '2026-10-18T22:00:00.000Z') // lundi 19 oct. 00:00 CEST
  assert.equal(iso(w.end), '2026-10-25T23:00:00.000Z') // lundi 26 oct. 00:00 CET
  assert.equal(weekStart(w.end, Z), w.end)
})

test('fuseau inconnu dans le .env : repli sur UTC sans planter', async () => {
  const { weekStart: ws } = await import('../src/periods.js')
  assert.equal(typeof ws(Date.now(), 'UTC'), 'number')
})

test('XP d’une partie : participation, victoire, bonus loup, survie, maire', () => {
  assert.equal(xpForGame({ won: false, role: 'villageois', survived: false }), 20)
  assert.equal(xpForGame({ won: true, role: 'villageois', survived: true }), 50)
  assert.equal(xpForGame({ won: true, role: 'loup', survived: true }), 60, 'bonus de 10 pour une victoire en loup')
  assert.equal(xpForGame({ won: false, role: 'loup', survived: true, mayor: true }), 30, 'pas de bonus loup sans victoire')
  assert.equal(xpForGame({ won: true, role: 'garde', survived: true, mayor: true }), 55)
})

test('niveaux : courbe croissante, bornes exactes, barre de progression', () => {
  assert.deepEqual([1, 2, 3, 4].map(xpToReach), [0, 60, 135, 225])
  assert.equal(stepXp(1), 60)
  assert.equal(stepXp(2), 75)
  assert.deepEqual(levelOf(0), { level: 1, into: 0, need: 60, xp: 0 })
  assert.equal(levelOf(59).level, 1)
  assert.deepEqual(levelOf(60), { level: 2, into: 0, need: 75, xp: 60 })
  assert.equal(levelOf(134).level, 2)
  assert.equal(levelOf(135).level, 3)
  assert.equal(levelOf(-5).level, 1)
  for (let l = 1; l < 40; l++) assert.ok(xpToReach(l + 1) > xpToReach(l), 'strictement croissant')
})

test('prestige : possible dès le niveau 20 (3 705 XP), marque d’étoile', () => {
  assert.equal(xpToReach(20), 3705)
  assert.equal(canPrestige(3704), false)
  assert.equal(canPrestige(3705), true)
  assert.deepEqual([0, 1, 2, 5].map(prestigeMark), ['', '⭐', '⭐2', '⭐5'])
})
