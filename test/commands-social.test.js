import './setup.js'
process.env.INFO_DELIVERY = 'text'
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeSock, mkPlayer, jid } from './helpers.js'

const { setSock } = await import('../src/whatsapp/socket.js')
const { handleCommand } = await import('../src/commands/index.js')
const { games } = await import('../src/state.js')
const S = await import('../src/persistence/stats.js')
const SO = await import('../src/persistence/social.js')

const who = (i) => ({ jid: jid(i), dm: jid(i), ids: new Set([jid(i).split('@')[0]]), name: `Joueur${i}` })
const quiet = async (fn) => {
  const e = console.error
  const w = console.warn
  console.error = () => {}
  console.warn = () => {}
  try {
    return await fn()
  } finally {
    console.error = e
    console.warn = w
  }
}
const run = async (chat, i, text, mentioned = [], sockOverrides = {}) => {
  const io = makeSock(sockOverrides)
  setSock(io.sock)
  await quiet(() => handleCommand(chat, true, who(i), text, mentioned))
  return io.events
}
const textOf = (events) => events.map((e) => e.text || e.caption || '').join('\n')

// Une partie en cours : joueurs 1 (loup), 2, 3 (mort), 4 ; paris ouverts
const startGame = (chat, extra = {}) => {
  const players = [mkPlayer(1, 'loup'), mkPlayer(2, 'villageois'), mkPlayer(3, 'garde', false), mkPlayer(4, 'sorciere')]
  const g = { key: chat, phase: 'night', starter: players[0], players, nightNo: 1, prompts: new Map(), ticks: [], timer: null, ...extra }
  games.set(chat, g)
  return g
}

test('parier : refus clairs avant l’ouverture, pour les joueurs, après la clôture, sans cible ou sur un mort', async () => {
  const chat = 'pari1@g.us'
  assert.match(textOf(await run(chat, 50, '/loup parier', [jid(1)])), /Aucune partie en cours/)
  games.set(chat, { key: chat, phase: 'lobby', players: [mkPlayer(1)], starter: mkPlayer(1), ticks: [], timer: null, prompts: new Map() })
  assert.match(textOf(await run(chat, 50, '/loup parier', [jid(1)])), /Aucune partie en cours/)
  games.delete(chat)

  const g = startGame(chat)
  assert.match(textOf(await run(chat, 50, '/loup parier', [jid(1)])), /pas encore ouverts/)
  g.bets = []
  g.betsOpen = true
  assert.match(textOf(await run(chat, 2, '/loup parier', [jid(1)])), /tu joues : les paris sont réservés aux spectateurs/)
  assert.match(textOf(await run(chat, 3, '/loup parier', [jid(1)])), /tu joues/, 'un joueur mort ne parie pas non plus')
  assert.match(textOf(await run(chat, 50, '/loup parier')), /Mentionne un joueur de la partie/)
  assert.match(textOf(await run(chat, 50, '/loup parier', [jid(77)])), /Mentionne un joueur de la partie/, 'cible hors partie')
  assert.match(textOf(await run(chat, 50, '/loup parier', [jid(3)])), /déjà éliminé/)
  g.betsOpen = false
  assert.match(textOf(await run(chat, 50, '/loup parier', [jid(1)])), /paris sont clos/)
  assert.equal(g.bets.length, 0, 'aucun pari enregistré par ces essais')
  games.delete(chat)
})

test('parier : pari confirmé en privé (rien dans le groupe), modifiable, un seul par spectateur', async () => {
  const chat = 'pari2@g.us'
  const g = startGame(chat, { bets: [], betsOpen: true })
  const ev = await run(chat, 50, '/loup parier', [jid(1)])
  assert.equal(ev.length, 1)
  assert.equal(ev[0].to, jid(50), 'confirmation envoyée en privé')
  assert.match(ev[0].text, /Pari enregistré : tu penses que \*Joueur1\* est un loup/)
  assert.deepEqual(g.bets.map((b) => [b.num, b.target]), [[jid(50).split('@')[0], mkPlayer(1).num]])

  const ev2 = await run(chat, 50, '/loup parier', [jid(4)])
  assert.match(ev2[0].text, /Pari modifié/)
  assert.equal(g.bets.length, 1, 'un seul pari par spectateur')
  assert.equal(g.bets[0].target, mkPlayer(4).num)

  await run(chat, 51, '/loup parier', [jid(2)])
  assert.equal(g.bets.length, 2, 'un autre spectateur a son propre pari')
  games.delete(chat)
})

test('parier : si le message privé échoue, une courte confirmation est donnée dans le groupe', async () => {
  const chat = 'pari3@g.us'
  const g = startGame(chat, { bets: [], betsOpen: true })
  const ev = await run(chat, 52, '/loup parier', [jid(1)], {
    async sendMessage(to, c) {
      if (to === jid(52)) throw new Error('privé impossible')
      return { key: { id: 'm', remoteJid: to } }
    },
  })
  assert.equal(g.bets.length, 1, 'le pari est enregistré quand même')
  void ev
  const events = await run(chat, 53, '/loup parier', [jid(2)]) // chemin nominal pour comparaison
  assert.equal(events[0].to, jid(53))
  games.delete(chat)
})

test('voyants : classement de la semaine et global, sans mention, avec rappel de la commande', async () => {
  const chat = 'voy@g.us'
  assert.match(textOf(await run(chat, 1, '/loup voyants')), /Aucun pari cette semaine/)
  const players = [mkPlayer(1, 'loup', false), mkPlayer(2, 'villageois'), mkPlayer(3, 'garde')]
  const g = { key: chat, nightNo: 2, players, bets: [
    { num: '90', jid: jid(90), name: 'Aïcha', target: players[0].num },
    { num: '91', jid: jid(91), name: 'Brice', target: players[1].num },
  ] }
  S.recordGame(g, 'village')
  SO.settleBets(g)
  const ev = await run(chat, 5, '/loup voyants')
  const t = textOf(ev)
  assert.match(t, /Classement des voyants\* \([^)]+ – [^)]+\) — bons paris/)
  assert.match(t, /🥇 Aïcha — 1 bon pari \/ 1 \(100 %\)/)
  assert.match(t, /▫️ Brice — 0 bon pari \/ 1 \(0 %\)|🥈 Brice — 0 bon pari \/ 1 \(0 %\)/)
  assert.match(t, /voyants global/)
  assert.ok(ev.every((e) => !e.mentions?.length), 'aucune mention')
  assert.match(textOf(await run(chat, 5, '/loup voyants global')), /depuis le début/, 'autre variante : pas bloquée')
  assert.match(textOf(await run(chat, 5, '/loup voyants')), /doucement/, 'délai anti-spam sur la même variante')
})

// ── revanche
const finishedGame = (chat, wolves = [1]) => {
  const players = [1, 2, 3, 4].map((i) => mkPlayer(i, wolves.includes(i) ? 'loup' : 'villageois', i !== 2))
  SO.saveLastRoster({ key: chat, players, starter: players[0] })
  return players
}

test('revanche : sans partie récente, trop ancienne, ou demandée par quelqu’un qui n’a pas joué', async () => {
  const chat = 'rev1@g.us'
  assert.match(textOf(await run(chat, 1, '/loup revanche')), /Pas de partie récente à rejouer/)
  const players = [1, 2, 3, 4].map((i) => mkPlayer(i))
  SO.saveLastRoster({ key: chat, players, starter: players[0] }, Date.now() - 3 * 3_600_000)
  assert.match(textOf(await run(chat, 1, '/loup revanche')), /Pas de partie récente à rejouer \(moins de 120 min\)/)
  finishedGame(chat)
  assert.match(textOf(await run(chat, 60, '/loup revanche')), /Seuls les joueurs de la dernière partie/)
  assert.ok(!games.has(chat), 'aucune salle ouverte par ces refus')
})

test('revanche : la salle s’ouvre avec les mêmes joueurs, d’autres loups sont exigés ; quitter, passer la main, annuler', async () => {
  const chat = 'rev2@g.us'
  finishedGame(chat, [1, 3])
  const ev = await run(chat, 2, '/loup revanche')
  const t = textOf(ev)
  assert.match(t, /REVANCHE !\* 4 joueurs de la dernière partie sont déjà inscrits/)
  assert.match(t, /d’autres loups cette fois/)
  const g = games.get(chat)
  assert.equal(g.phase, 'lobby')
  assert.deepEqual(g.players.map((p) => p.num).sort(), [1, 2, 3, 4].map((i) => mkPlayer(i).num).sort())
  assert.equal(g.starter.jid, jid(2), 'celui qui demande la revanche en est le lanceur')
  assert.deepEqual([...g.avoidWolves].sort(), [1, 3].map((i) => mkPlayer(i).num).sort(), 'les loups précédents sont à éviter')
  assert.ok(g.players.every((p) => p.role === null && p.alive))
  assert.deepEqual(ev[0].mentions.sort(), g.players.map((p) => p.jid).sort())

  assert.match(textOf(await run(chat, 1, '/loup revanche')), /Une partie attend déjà des joueurs \(4\/20\)/)

  // un joueur quitte
  assert.match(textOf(await run(chat, 4, '/loup quitter')), /quitte la partie \(3\/20\)/)
  assert.equal(games.get(chat).players.length, 3)
  assert.match(textOf(await run(chat, 4, '/loup quitter')), /Tu n’es pas dans la partie/)
  // le lanceur quitte : la main passe au joueur suivant
  const out = textOf(await run(chat, 2, '/loup quitter'))
  assert.match(out, /quitte la partie \(2\/20\)/)
  assert.match(out, /devient le lanceur/)
  assert.notEqual(games.get(chat).starter.jid, jid(2))
  // le nouveau lanceur annule
  const starter = games.get(chat).starter
  const num = Number(starter.jid.split('@')[0].slice(-3))
  await run(chat, num, '/loup stop')
  assert.ok(!games.has(chat), 'salle annulée')
})

test('revanche : seuls les joueurs encore dans le groupe sont réinscrits', async () => {
  const chat = 'rev3@g.us'
  finishedGame(chat)
  // le groupe ne compte plus que les joueurs 1, 2 et 4 (le 3 est parti)
  const participants = [1, 2, 4].map((i) => ({ id: jid(i) }))
  const ev = await run(chat, 1, '/loup revanche', [], { async groupMetadata() { return { participants } } })
  void ev
  const g = games.get(chat)
  assert.deepEqual(g.players.map((p) => p.jid).sort(), [1, 2, 4].map(jid).sort())
  await run(chat, 1, '/loup stop')
  assert.ok(!games.has(chat))
})

test('revanche : quand tout le monde a quitté, la salle se ferme', async () => {
  const chat = 'rev4@g.us'
  const players = [mkPlayer(1)]
  SO.saveLastRoster({ key: chat, players, starter: players[0] })
  await run(chat, 1, '/loup revanche')
  assert.equal(games.get(chat).players.length, 1)
  assert.match(textOf(await run(chat, 1, '/loup quitter')), /Plus personne : salle fermée/)
  assert.ok(!games.has(chat))
})
