import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { voteOutlook, voteSeconds, visionMarks } from '../src/game/mentalist.js'
import { VOTE_SECONDS, MENTALIST_EXTRA_SECONDS } from '../src/config.js'

const wolf = { role: 'loup', alive: true }
const a = { role: 'villageois', alive: true }
const b = { role: 'garde', alive: true }
const game = (pairs, mayor = null) => ({ players: [wolf, a, b], mayor, votes: new Map(pairs) })

test('tendance du vote : floue tant qu’il y a trop peu de votes', () => {
  assert.equal(voteOutlook(game([])), 'unclear')
  assert.equal(voteOutlook(game([[a, wolf]])), 'unclear')
})

test('tendance du vote : « good » si le suspect en tête est un loup', () => {
  assert.equal(voteOutlook(game([[a, wolf], [b, wolf], [wolf, a]])), 'good')
})

test('tendance du vote : « bad » si le suspect en tête est un innocent', () => {
  assert.equal(voteOutlook(game([[a, b], [wolf, b], [b, wolf]])), 'bad')
})

test('tendance du vote : floue en cas d’égalité en tête', () => {
  assert.equal(voteOutlook(game([[a, wolf], [b, a]])), 'unclear')
})

test('la voix double du maire est prise en compte', () => {
  assert.equal(voteOutlook(game([[a, wolf], [b, a]], a)), 'good') // loup = 2 voix (maire), a = 1
})

test('le vote est plus long dès qu’un Mentaliste est dans la partie (même mort)', () => {
  assert.equal(voteSeconds({ players: [{ role: 'loup' }] }), VOTE_SECONDS)
  assert.equal(voteSeconds({ players: [{ role: 'mentaliste', alive: false }] }), VOTE_SECONDS + MENTALIST_EXTRA_SECONDS)
})

test('deux prémonitions : à mi-vote puis vers la fin', () => {
  const [first, second] = visionMarks(90)
  assert.equal(first, 45)
  assert.ok(second < first && second > 0)
})
