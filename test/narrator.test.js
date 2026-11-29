import './setup.js'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { narratorKeys, phrasesOf, tell, epitaph } from '../src/game/narrator.js'

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const src = walk(path.resolve(import.meta.dirname, '../src')).filter((f) => f.endsWith('.js'))

test('chaque événement du narrateur utilisé dans le code existe (pas de faute de frappe)', () => {
  const keys = new Set(narratorKeys())
  const used = new Set()
  for (const f of src) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\btell\(\s*'([\w.]+)'/g)) used.add(m[1])
  for (const k of ['win' + 'Village', 'winWolves', 'winDraw', 'death.night', 'death.vote', 'death.hunter']) used.add(k) // clés composées dynamiquement
  for (const k of ['good', 'bad', 'unclear']) used.add(`vision.${k}`)
  const missing = [...used].filter((k) => !keys.has(k))
  assert.deepEqual(missing, [])
})

test('chaque phrase a au moins une variante et toutes les {variables} sont remplaçables', () => {
  const vars = { player: '@a', hunter: '@h', from: '@f', mayor: '@m', what: 'x', s: 30 }
  for (const k of narratorKeys()) {
    assert.ok(phrasesOf(k).length >= 1, k)
    for (let i = 0; i < phrasesOf(k).length * 2; i++) assert.doesNotMatch(tell(k, vars), /\{\w+\}/, k)
  }
})

test('les annonces de mort de NUIT sont neutres (ne révèlent pas la cause)', () => {
  for (const p of phrasesOf('death.night')) assert.doesNotMatch(p, /dévor|empoison|mord|crocs|potion/i, p)
})

test('une phrase ne revient qu’après avoir vu toutes les autres', () => {
  const n = phrasesOf('dawn').length
  const seq = Array.from({ length: n * 20 }, () => tell('dawn'))
  for (let c = 0; c + n <= seq.length; c += n) assert.equal(new Set(seq.slice(c, c + n)).size, n)
})

test('épitaphe : forme attendue', () => assert.match(epitaph({ role: 'loup' }), /^🪦 _« .+ »_$/))
