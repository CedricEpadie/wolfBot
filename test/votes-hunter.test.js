import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fastTimers, realWait, makeSock, mkPlayer, groupMsg as msg, jid } from './helpers.js'

const real = fastTimers(50)
const { setSock } = await import('../src/whatsapp/socket.js')
const { onMessage } = await import('../src/handlers/messages.js')
const { loadNameAssets, loadEmoji } = await import('../src/cards/assets.js')
const { games } = await import('../src/state.js')
const { resolveDeaths } = await import('../src/game/deaths.js')
loadNameAssets()
loadEmoji()

const GROUP = 'main@g.us'
let io
const fresh = (phase) => {
  io = makeSock()
  setSock(io.sock)
  const players = [mkPlayer(1, 'chasseur'), mkPlayer(2, 'loup'), mkPlayer(3, 'villageois'), mkPlayer(4, 'garde'), mkPlayer(5, 'voyante'), mkPlayer(6, 'villageois')]
  const g = { key: GROUP, phase, players, prompts: new Map(), ticks: [], timer: null, deadline: 0, nightNo: 2, votes: new Map(), starter: players[0] }
  games.set(GROUP, g)
  return g
}
const texts = () => io.events.filter((e) => e.to === GROUP && e.text).map((e) => e.text)
const waitFor = async (cond, ms = 4000) => {
  for (let t = 0; t < ms && !cond(); t += 20) await realWait(real, 20)
  assert.ok(cond(), 'condition non atteinte à temps')
}

// ───────── Votes : pour soi-même et par numéro ─────────
test('élection du maire : « /loup vote moi » = vote pour soi-même', async () => {
  const g = fresh('mayor')
  g.voteList = g.players.filter((p) => p.alive)
  await onMessage(msg(GROUP, 1, '/loup vote moi'))
  assert.equal(g.votes.get(g.players[0]), g.players[0])
})

test('élection du maire : « /loup moi », « /loup vote 3 » et la mention fonctionnent', async () => {
  const g = fresh('mayor')
  g.voteList = g.players.filter((p) => p.alive)
  await onMessage(msg(GROUP, 3, '/loup moi'))
  await onMessage(msg(GROUP, 2, '/loup vote 3'))
  await onMessage(msg(GROUP, 5, 'je vote @Joueur6', [jid(6)]))
  assert.equal(g.votes.get(g.players[2]), g.players[2])
  assert.equal(g.votes.get(g.players[1]), g.players[2])
  assert.equal(g.votes.get(g.players[4]), g.players[5])
})

test('vote : numéro invalide ou commande incomplète → aide, rien d’enregistré', async () => {
  const g = fresh('mayor')
  g.voteList = g.players.filter((p) => p.alive)
  await onMessage(msg(GROUP, 4, '/loup vote 99'))
  assert.ok(texts().some((t) => t.includes('Numéro invalide')))
  await onMessage(msg(GROUP, 4, '/loup vote'))
  assert.ok(texts().some((t) => t.includes('vote moi') && t.includes('vote 3')))
  assert.equal(g.votes.size, 0)
})

test('vote du village : on ne peut PAS voter pour soi-même, mais on peut voter par numéro', async () => {
  const g = fresh('vote')
  g.voteList = g.players.filter((p) => p.alive)
  await onMessage(msg(GROUP, 1, '/loup vote moi'))
  assert.ok(!g.votes.has(g.players[0]))
  assert.ok(texts().some((t) => t.includes('contre toi-même')))
  await onMessage(msg(GROUP, 1, '/loup vote 2'))
  assert.equal(g.votes.get(g.players[0]), g.players[1])
})

test('un joueur mort ne peut pas voter (son message est supprimé)', async () => {
  const g = fresh('mayor')
  g.voteList = g.players.filter((p) => p.alive)
  g.players[5].alive = false
  await onMessage(msg(GROUP, 6, '/loup vote moi'))
  assert.ok(!g.votes.has(g.players[5]))
  assert.ok(io.events.some((e) => e.del))
})

// ───────── Chasseur : tir PUBLIC ─────────
const hunterGame = () => {
  const g = fresh('day')
  g.players[0].alive = false // le chasseur vient de mourir
  g.players[5].alive = false // un autre mort
  return g
}
const startShot = async (g) => {
  const run = resolveDeaths(g, [g.players[0]])
  await waitFor(() => io.events.some((e) => e.to === GROUP && e.image)) // la carte est postée
  return run
}

test('chasseur : la carte de choix est postée dans le groupe principal, jamais en privé', async () => {
  const g = hunterGame()
  const run = startShot(g)
  await waitFor(() => io.events.some((e) => e.to === GROUP && e.image)) // la carte a réellement été envoyée
  const card = io.events.find((e) => e.to === GROUP && e.image)
  assert.match(card.caption, /ici, dans le groupe/)
  assert.equal(g.phase, 'hunter')
  assert.equal(g.hunterPick.targets.length, 4)
  assert.ok(!g.hunterPick.targets.includes(g.players[0]), 'le chasseur ne peut pas se viser lui-même')
  assert.ok(!io.events.some((e) => e.to === jid(1) && e.image), 'aucune carte privée pour le chasseur')
  await onMessage(msg(GROUP, 1, '1'))
  await run
})

test('chasseur : il répond dans le groupe par un numéro, tout le monde voit son choix', async () => {
  const g = hunterGame()
  const run = startShot(g)
  await waitFor(() => g.hunterPick)
  io.events.length = 0
  await onMessage(msg(GROUP, 2, '2')) // un joueur vivant n'a aucun effet
  assert.equal(g.hunterPick.chosen, null)
  await onMessage(msg(GROUP, 1, 'je réfléchis')) // bavardage : supprimé comme tout message de mort
  assert.ok(io.events.some((e) => e.del))
  io.events.length = 0
  await onMessage(msg(GROUP, 1, '99')) // numéro invalide : indice public, message conservé
  assert.ok(texts().some((t) => t.includes('cible invalide')))
  assert.ok(!io.events.some((e) => e.del))
  await onMessage(msg(GROUP, 1, '3'))
  await run
  const victim = g.hunterPick === null && g.players.find((p) => p.death?.kind === 'hunter')
  assert.equal(victim, g.players[3], 'le « 3 » désigne la 3ᵉ cible de la carte (joueur n°4)')
  assert.ok(!victim.alive)
  const announce = texts().find((t) => t.includes('☠️'))
  assert.ok(announce.includes(jid(1).split('@')[0]) && announce.includes(victim.num), 'chasseur ET victime cités en public')
})

test('chasseur : réponse par @mention ou par « /loup tir N »', async () => {
  let g = hunterGame()
  let run = startShot(g)
  await waitFor(() => g.hunterPick)
  await onMessage(msg(GROUP, 1, 'je tire sur @Joueur5', [jid(5)]))
  await run
  assert.equal(g.players[4].death?.kind, 'hunter')

  g = hunterGame()
  run = startShot(g)
  await waitFor(() => g.hunterPick)
  await onMessage(msg(GROUP, 1, '/loup tir 2'))
  await run
  assert.equal(g.players[2].death?.kind, 'hunter')
})

test('chasseur : sans réponse à temps, personne n’est emporté et le public est informé', async () => {
  const g = hunterGame()
  await resolveDeaths(g, [g.players[0]])
  assert.ok(!g.players.some((p) => p.death?.kind === 'hunter'))
  assert.equal(g.players.filter((p) => p.alive).length, 4)
  assert.ok(texts().some((t) => t.includes('10 secondes')), 'rappel à 10 s')
})
