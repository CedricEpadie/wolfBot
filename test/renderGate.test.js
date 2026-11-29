import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'

const { createRenderGate, RenderUnavailable } = await import('../src/cards/renderGate.js')

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
const tick = () => new Promise((r) => setImmediate(r))
const boom = () => Promise.reject(new Error('boom'))

test('file d’attente : jamais plus de 2 rendus en même temps, tous aboutissent dans l’ordre', async () => {
  const gate = createRenderGate({ concurrency: 2 })
  let running = 0
  let max = 0
  const gates = Array.from({ length: 6 }, deferred)
  const jobs = gates.map((d, i) =>
    gate.submit(async () => {
      running++
      max = Math.max(max, running)
      await d.promise
      running--
      return i
    })
  )
  await tick()
  assert.equal(running, 2, 'deux rendus démarrent, les autres attendent')
  assert.equal(gate.state().pending, 4)
  for (const d of gates) {
    d.resolve()
    await tick()
  }
  assert.deepEqual(await Promise.all(jobs), [0, 1, 2, 3, 4, 5])
  assert.equal(max, 2)
})

test('3 échecs d’affilée : mode dégradé, une seule alerte, les demandes suivantes sont refusées tout de suite', async () => {
  const events = []
  const gate = createRenderGate({ failLimit: 3, onChange: (e) => events.push(e) })
  for (let i = 0; i < 3; i++) await assert.rejects(gate.submit(boom), /boom/)
  assert.equal(gate.state().degraded, true)
  assert.equal(events.length, 1)
  assert.equal(events[0].degraded, true)
  let called = false
  await assert.rejects(
    gate.submit(async () => {
      called = true
    }),
    RenderUnavailable
  )
  assert.equal(called, false, 'le rendu n’est même pas tenté')
  assert.equal(events.length, 1, 'pas d’alerte en double')
})

test('un succès remet le compteur d’échecs à zéro', async () => {
  const gate = createRenderGate({ failLimit: 3 })
  await assert.rejects(gate.submit(boom))
  await assert.rejects(gate.submit(boom))
  await gate.submit(async () => 'ok')
  await assert.rejects(gate.submit(boom))
  await assert.rejects(gate.submit(boom))
  assert.equal(gate.state().degraded, false)
})

test('reprise : un rendu d’essai après le délai ; s’il réussit, retour au mode normal', async () => {
  let t = 0
  const events = []
  const gate = createRenderGate({ failLimit: 1, recoverMs: 1000, now: () => t, onChange: (e) => events.push(e) })
  await assert.rejects(gate.submit(boom))
  assert.equal(gate.state().degraded, true)
  t = 500
  await assert.rejects(gate.submit(async () => 'trop tôt'), RenderUnavailable)
  t = 1000
  assert.equal(await gate.submit(async () => 'essai'), 'essai')
  assert.equal(gate.state().degraded, false)
  assert.deepEqual(events.map((e) => e.degraded), [true, false])
  assert.equal(events[1].downMs, 1000)
  assert.equal(await gate.submit(async () => 'normal'), 'normal')
})

test('reprise : un essai raté repousse le prochain essai, et un seul essai à la fois', async () => {
  let t = 0
  const gate = createRenderGate({ failLimit: 1, recoverMs: 1000, now: () => t })
  await assert.rejects(gate.submit(boom))
  t = 1000
  const slow = deferred()
  const probe = gate.submit(() => slow.promise)
  await assert.rejects(gate.submit(async () => 'second'), RenderUnavailable, 'un seul essai à la fois')
  slow.reject(new Error('toujours en panne'))
  await assert.rejects(probe, /toujours en panne/)
  assert.equal(gate.state().degraded, true)
  await assert.rejects(gate.submit(async () => 'x'), RenderUnavailable, 'prochain essai repoussé')
  t = 2000
  assert.equal(await gate.submit(async () => 'ok'), 'ok')
  assert.equal(gate.state().degraded, false)
})

test('file saturée : passage en dégradé, les rendus déjà en attente aboutissent quand même', async () => {
  const events = []
  const gate = createRenderGate({ concurrency: 1, maxPending: 2, onChange: (e) => events.push(e) })
  const hold = deferred()
  const first = gate.submit(() => hold.promise)
  const q1 = gate.submit(async () => 'q1')
  const q2 = gate.submit(async () => 'q2')
  await tick()
  await assert.rejects(gate.submit(async () => 'q3'), RenderUnavailable)
  assert.equal(gate.state().degraded, true)
  assert.match(events[0].reason, /saturée/)
  hold.resolve('first')
  assert.deepEqual(await Promise.all([first, q1, q2]), ['first', 'q1', 'q2'])
})

test('rendu trop long : échec « trop long » compté comme un échec', async () => {
  const gate = createRenderGate({ timeoutMs: 30, failLimit: 1 })
  // Le minuteur du délai ne retient pas le processus (dans le bot, la connexion WhatsApp garde la boucle active) : on la garde active ici
  const keepAlive = setInterval(() => {}, 1000)
  try {
    await assert.rejects(gate.submit(() => new Promise(() => {})), /trop long/)
    assert.equal(gate.state().degraded, true)
  } finally {
    clearInterval(keepAlive)
  }
})
