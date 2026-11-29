import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fastTimers, makeSock, mkPlayer } from './helpers.js'

fastTimers(200)
const { setSock } = await import('../src/whatsapp/socket.js')
const { games } = await import('../src/state.js')
const { syncDeadGroup, necroVisit } = await import('../src/game/deadGroup.js')

const GROUP = 'main@g.us'
let io, calls, members, behaviour
const setup = (necro = false) => {
  calls = []
  members = new Set()
  behaviour = { create: () => ({ id: 'morts@g.us' }) }
  io = makeSock({
    async groupCreate(name, parts) {
      calls.push(['create', parts.length])
      const r = behaviour.create(parts)
      parts.forEach((p) => members.add(p.split('@')[0]))
      return r
    },
    async groupMetadata() {
      if (behaviour.metaThrows) throw new Error('lecture impossible')
      return { participants: [...members].map((m) => ({ id: `${m}@s.whatsapp.net` })) }
    },
    async groupParticipantsUpdate(j, parts, act) {
      calls.push([act, parts.length])
      if (act === 'add' && !behaviour.addRefused) parts.forEach((p) => members.add(p.split('@')[0]))
      return behaviour.addRefused ? parts.map((p) => ({ status: '403', jid: p })) : []
    },
  })
  setSock(io.sock)
  const players = [mkPlayer(1, necro ? 'necromancien' : 'villageois'), mkPlayer(2, 'loup'), mkPlayer(3), mkPlayer(4, 'garde'), mkPlayer(5, 'voyante')]
  const g = { key: GROUP, players, prompts: new Map(), ticks: [], phase: 'day' }
  games.set(GROUP, g)
  return g
}
const mainTexts = () => io.events.filter((e) => e.to === GROUP && e.text).map((e) => e.text)
const dmTexts = () => io.events.filter((e) => e.to.endsWith('@s.whatsapp.net') && e.text).map((e) => e.text)
const creates = () => calls.filter((c) => c[0] === 'create').length

test('créé dès le PREMIER mort, même sans Nécromancien dans la partie', async () => {
  const g = setup(false)
  g.players[2].alive = false
  await syncDeadGroup(g)
  assert.equal(creates(), 1)
  assert.equal(g.deadGroup.jid, 'morts@g.us')
  assert.ok(mainTexts().some((t) => t.includes('groupe des morts vient d’être créé')))
})

test('chaque nouveau mort est ajouté, jamais de recréation', async () => {
  const g = setup(false)
  g.players[2].alive = false
  await syncDeadGroup(g)
  g.players[3].alive = false
  calls.length = 0
  await syncDeadGroup(g)
  assert.ok(calls.some((c) => c[0] === 'add') && creates() === 0)
  g.players[4].alive = false
  await syncDeadGroup(g)
  assert.equal(g.deadGroup.added.size, 3)
  calls.length = 0
  await syncDeadGroup(g)
  assert.equal(calls.length, 0, 'sans nouveau mort : aucune opération')
})

test('création refusée avec participants → repli sur un groupe vide, puis ajout des morts', async () => {
  const g = setup(true)
  behaviour.create = (parts) => {
    if (parts.length) throw new Error('bad-request')
    return { id: 'morts2@g.us' }
  }
  g.players[2].alive = false
  await syncDeadGroup(g)
  assert.equal(g.deadGroup?.jid, 'morts2@g.us')
  assert.ok(calls.some((c) => c[0] === 'add'))
})

test('création impossible : erreur VISIBLE une seule fois, nouvelle tentative à chaque mort', async () => {
  const g = setup(true)
  behaviour.create = () => {
    throw new Error('forbidden')
  }
  g.players[2].alive = false
  await syncDeadGroup(g)
  assert.ok(!g.deadGroup)
  assert.ok(mainTexts().some((t) => t.includes('Je n’ai pas pu créer le groupe des morts') && t.includes('forbidden')))
  const first = creates()
  io.events.length = 0
  g.players[3].alive = false
  await syncDeadGroup(g)
  assert.ok(creates() > first, 'nouvelle tentative')
  assert.ok(!mainTexts().some((t) => t.includes('Je n’ai pas pu créer')), 'alerte non répétée')
  behaviour.create = () => ({ id: 'morts3@g.us' })
  g.players[4].alive = false
  await syncDeadGroup(g)
  assert.equal(g.deadGroup.added.size, 3, 'tous les morts accumulés sont ajoutés quand WhatsApp accepte')
})

test('une erreur APRÈS la création ne fait jamais perdre le groupe (pas de doublon)', async () => {
  const g = setup(true)
  behaviour.metaThrows = true
  g.players[2].alive = false
  await syncDeadGroup(g)
  assert.equal(g.deadGroup?.jid, 'morts@g.us')
  g.players[3].alive = false
  calls.length = 0
  await syncDeadGroup(g)
  assert.equal(creates(), 0)
})

test('ajout refusé (confidentialité) → lien d’invitation envoyé en privé', async () => {
  const g = setup(false)
  behaviour.addRefused = true
  g.players[2].alive = false
  await syncDeadGroup(g)
  g.players[3].alive = false
  io.events.length = 0
  await syncDeadGroup(g)
  assert.ok(dmTexts().some((t) => t.includes('chat.whatsapp.com/CODE')))
})

test('Nécromancien : ajouté puis retiré, jamais laissé dans le groupe', async () => {
  const g = setup(true)
  g.players[2].alive = false
  calls.length = 0
  await necroVisit(g, 2)
  assert.deepEqual(calls.map((c) => c[0]).filter((c) => ['create', 'add', 'remove'].includes(c)), ['create', 'add', 'remove'])
  assert.equal(g.deadGroup.necroIn, false)
})

test('Nécromancien : messages exacts selon la situation', async () => {
  let g = setup(true)
  g.players[2].alive = false
  behaviour.create = () => {
    throw new Error('rate-overlimit')
  }
  await necroVisit(g, 2)
  assert.ok(dmTexts().some((t) => t.includes('n’a pas pu être créé')))
  assert.ok(!dmTexts().some((t) => t.includes('Personne n’est encore mort')))
  g = setup(true)
  await necroVisit(g, 2)
  assert.ok(dmTexts().some((t) => t.includes('Personne n’est encore mort')), 'nuit 1 sans mort')
})

test('Nécromancien mort : aucune visite, il rejoint les morts comme un autre', async () => {
  const g = setup(true)
  g.players[0].alive = false
  await necroVisit(g, 2)
  await syncDeadGroup(g)
  assert.ok(g.deadGroup.added.has(g.players[0]))
  assert.ok(!calls.some((c) => c[0] === 'remove'))
})
