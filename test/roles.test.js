import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { composition, countRoles, compoText, ROLE_ORDER, didWin } from '../src/game/roles.js'
import { assignRoles, roleWeight } from '../src/game/assignment.js'

const SPECIAL = ['sorciere', 'chasseur', 'voyante', 'garde', 'necromancien', 'mentaliste']

test('composition aléatoire : garde-fous respectés pour 6 à 20 joueurs', () => {
  for (let n = 6; n <= 20; n++) {
    for (let i = 0; i < 3000; i++) {
      const list = composition(n, { random: true })
      const c = countRoles(list)
      assert.equal(list.length, n, `effectif exact (n=${n})`)
      assert.ok(c.loup >= 1 && c.loup * 2 < n, `loups=${c.loup} pour n=${n}`)
      assert.ok(SPECIAL.every((r) => (c[r] || 0) <= 1), 'rôles spéciaux uniques')
      assert.ok(SPECIAL.filter((r) => c[r]).length >= 3, 'au moins 3 rôles spéciaux')
      assert.ok(list.every((r) => ROLE_ORDER.includes(r)), 'rôles connus')
    }
  }
})

test('composition « type » : fixe, identique à chaque appel', () => {
  for (const n of [6, 9, 12, 20]) {
    const a = JSON.stringify(composition(n, { random: false }).sort())
    for (let i = 0; i < 50; i++) assert.equal(JSON.stringify(composition(n, { random: false }).sort()), a)
  }
})

test('à 6 joueurs la composition reste classique', () => {
  const seen = new Set(Array.from({ length: 1000 }, () => JSON.stringify(composition(6, { random: true }).sort())))
  assert.equal(seen.size, 1)
})

test('la composition varie réellement à 12 joueurs (nombre de loups 3, 4 et 5)', () => {
  const wolves = new Set(Array.from({ length: 3000 }, () => countRoles(composition(12, { random: true })).loup))
  assert.deepEqual([...wolves].sort(), [3, 4, 5])
})

test('seuils habituels : Nécromancien dès 8 joueurs, Mentaliste dès 10 (composition type)', () => {
  assert.ok(!countRoles(composition(7, { random: false })).necromancien)
  assert.equal(countRoles(composition(8, { random: false })).necromancien, 1)
  assert.ok(!countRoles(composition(9, { random: false })).mentaliste)
  assert.equal(countRoles(composition(10, { random: false })).mentaliste, 1)
})

test('compoText accepte une liste de rôles ou un nombre de joueurs', () => {
  assert.match(compoText(['loup', 'loup', 'villageois']), /2 🐺 LOUP-GAROU • 1 🧑‍🌾 SIMPLE VILLAGEOIS/)
  assert.match(compoText(8), /LOUP-GAROU/)
})

test('didWin', () => {
  assert.ok(didWin('loup', 'loups') && !didWin('loup', 'village'))
  assert.ok(didWin('garde', 'village') && !didWin('garde', 'loups'))
  assert.ok(!didWin('loup', 'egalite') && !didWin('villageois', 'egalite'))
})

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: i }))

test('assignRoles : chaque carte est donnée exactement une fois', () => {
  const ps = players(10)
  const roles = composition(10, { random: false })
  for (let i = 0; i < 200; i++) {
    const a = assignRoles(ps, roles, new Map(), 0.8)
    assert.equal(a.size, 10)
    assert.deepEqual([...a.values()].sort(), [...roles].sort())
  }
})

test('roleWeight : plus un rôle est récent, moins il est probable ; jamais nul', () => {
  const w = (h) => roleWeight(h, 'loup', 0.8)
  assert.equal(w([]), 1)
  assert.ok(w(['loup']) < 1 && w(['loup']) > 0)
  assert.ok(w(['loup']) < w(['garde', 'loup']), 'la dernière partie compte plus que l’avant-dernière')
  assert.ok(w(['loup', 'loup', 'loup', 'loup']) > 0)
  assert.equal(roleWeight(['loup'], 'loup', 0), 1, 'rotation 0 = hasard pur')
})

// Parties consécutives avec les mêmes joueurs : mesure du taux de « même rôle que la partie précédente »
const repeatRate = (rotation, n = 10, games = 3000) => {
  const ps = players(n)
  const hist = new Map(ps.map((p) => [p, []]))
  const last = new Map()
  let repeats = 0
  let slots = 0
  for (let g = 0; g < games; g++) {
    const a = assignRoles(ps, composition(n, { random: false }), hist, rotation)
    for (const p of ps) {
      const r = a.get(p)
      if (last.has(p)) {
        slots++
        if (last.get(p) === r) repeats++
      }
      last.set(p, r)
      hist.get(p).unshift(r)
      hist.get(p).length = Math.min(hist.get(p).length, 4)
    }
  }
  return repeats / slots
}

test('la rotation des rôles réduit nettement les répétitions (≥ 30 % de moins)', () => {
  const pure = repeatRate(0)
  const rotated = repeatRate(0.8)
  assert.ok(rotated < pure * 0.7, `pur=${(pure * 100).toFixed(1)} % rotation=${(rotated * 100).toFixed(1)} %`)
})

test('la rotation ne favorise personne : fréquence de loup équivalente pour tous les joueurs', () => {
  const n = 10
  const ps = players(n)
  const hist = new Map(ps.map((p) => [p, []]))
  const wolf = Array(n).fill(0)
  const games = 6000
  for (let g = 0; g < games; g++) {
    const a = assignRoles(ps, composition(n, { random: false }), hist, 0.8)
    for (const p of ps) {
      const r = a.get(p)
      if (r === 'loup') wolf[p.id]++
      hist.get(p).unshift(r)
      hist.get(p).length = Math.min(hist.get(p).length, 4)
    }
  }
  for (const k of wolf) assert.ok(Math.abs(k / games - 0.3) < 0.025, `fréquence de loup = ${(k / games).toFixed(3)}`)
})
