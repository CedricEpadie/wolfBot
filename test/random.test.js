import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as R from '../src/random.js'

// χ² : plus la valeur est grande, plus la répartition s'écarte de l'uniforme. Seuils à p = 0,001 (échec fortuit : 1 fois sur 1000).
const chi2 = (obs, expected) => obs.reduce((s, o) => s + (o - expected) ** 2 / expected, 0)

test('int(n) est uniforme', () => {
  const N = 200000
  const c = Array(10).fill(0)
  for (let i = 0; i < N; i++) c[R.int(10)]++
  assert.ok(chi2(c, N / 10) < 27.9, `χ²=${chi2(c, N / 10)}`)
})

test('float() reste dans [0, 1) et est uniforme', () => {
  const N = 200000
  const c = Array(10).fill(0)
  for (let i = 0; i < N; i++) {
    const f = R.float()
    assert.ok(f >= 0 && f < 1)
    c[Math.floor(f * 10)]++
  }
  assert.ok(chi2(c, N / 10) < 27.9)
})

test('shuffle : les 24 permutations de 4 éléments sont équiprobables', () => {
  const N = 240000
  const seen = new Map()
  for (let i = 0; i < N; i++) {
    const k = R.shuffle([0, 1, 2, 3]).join('')
    seen.set(k, (seen.get(k) || 0) + 1)
  }
  assert.equal(seen.size, 24)
  assert.ok(chi2([...seen.values()], N / 24) < 49.7)
})

test('shuffle : aucun siège favorisé (chaque valeur est uniforme sur chaque position)', () => {
  const N = 100000
  const pos = Array.from({ length: 20 }, () => Array(20).fill(0))
  for (let i = 0; i < N; i++) R.shuffle([...Array(20).keys()]).forEach((v, p) => pos[v][p]++)
  assert.ok(Math.max(...pos.map((row) => chi2(row, N / 20))) < 43.8)
})

test('shuffle ne modifie pas la liste d’origine', () => {
  const a = [1, 2, 3, 4, 5]
  R.shuffle(a)
  assert.deepEqual(a, [1, 2, 3, 4, 5])
})

test('weightedIndex respecte les poids et ignore les poids nuls', () => {
  const N = 200000
  const c = [0, 0, 0]
  for (let i = 0; i < N; i++) c[R.weightedIndex([1, 2, 1])]++
  assert.ok(Math.abs(c[0] / N - 0.25) < 0.006 && Math.abs(c[1] / N - 0.5) < 0.006)
  for (let i = 0; i < 2000; i++) assert.ok([1, 3].includes(R.weightedIndex([0, 3, 0, 1])))
})

test('chance(p) et between(a, b)', () => {
  const N = 100000
  let k = 0
  for (let i = 0; i < N; i++) if (R.chance(0.3)) k++
  assert.ok(Math.abs(k / N - 0.3) < 0.007)
  const seen = new Set()
  for (let i = 0; i < 2000; i++) seen.add(R.between(3, 5))
  assert.deepEqual([...seen].sort(), [3, 4, 5])
})

test('pick([]) ne plante pas', () => assert.equal(R.pick([]), undefined))

test('bagDraw : jamais deux fois la même phrase d’affilée, chaque cycle les contient toutes', () => {
  const list = ['a', 'b', 'c', 'd', 'e']
  const seq = Array.from({ length: 3000 }, () => R.bagDraw('test-cycle', list))
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1])
  for (let i = 0; i + 5 <= seq.length; i += 5) assert.equal(new Set(seq.slice(i, i + 5)).size, 5)
})

test('bagDraw : fréquences équilibrées même avec des tableaux neufs à chaque appel', () => {
  const c = {}
  for (let i = 0; i < 30000; i++) {
    const v = R.bagDraw('test-fresh', ['x', 'y', 'z'])
    c[v] = (c[v] || 0) + 1
  }
  assert.ok(Math.max(...Object.values(c)) - Math.min(...Object.values(c)) <= 1, JSON.stringify(c))
})

test('le code du jeu n’utilise jamais Math.random (tout passe par random.js)', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
  const offenders = walk(new URL('../src', import.meta.url).pathname)
    .filter((f) => f.endsWith('.js') && !f.endsWith('random.js'))
    .filter((f) => /Math\.random/.test(readFileSync(f, 'utf8')))
  assert.deepEqual(offenders, [])
})
