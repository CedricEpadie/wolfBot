import './setup.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { mkPlayer } from './helpers.js'

// Ordre RÉEL du démarrage (main.js) : les modules de cartes sont importés AVANT le chargement des images de rôles.
// (Un bug a déjà fait disparaître les icônes d'en-tête à cause de cet ordre : ce test le garde à l'œil.)
const render = await import('../src/cards/render.js')
const info = await import('../src/cards/infoCards.js')
const end = await import('../src/cards/endCards.js')
const stats = await import('../src/cards/statsCard.js')
const { loadNameAssets, loadEmoji } = await import('../src/cards/assets.js')
const { ROLES, ROLE_ORDER, composition } = await import('../src/game/roles.js')
loadNameAssets()
loadEmoji()

const NAMES = ['Aïcha 🌸', 'Brice', 'Carine', 'David 🔥', 'Esther', 'Fabrice-Alexandre Montgolfier', 'Gilles', 'Hawa', 'Ibrahim', 'Jolie', 'Kévin', 'Léa 🌙', 'Moussa', 'Nadia', 'Olivier', 'Prisca', 'Quentin', 'Rosalie', 'Samuel', 'Thérèse']
const people = (n) => NAMES.slice(0, n).map((name, i) => mkPlayer(i + 1, 'villageois', true, { name }))

// Vérifie : vrai JPEG, largeur 900, hauteur raisonnable
const check = async (buf, label, maxH = 2200) => {
  assert.ok(Buffer.isBuffer(buf) && buf[0] === 0xff && buf[1] === 0xd8, `${label} : JPEG`)
  const m = await sharp(buf).metadata()
  assert.equal(m.width, 900, `${label} : largeur`)
  assert.ok(m.height > 300 && m.height <= maxH, `${label} : hauteur ${m.height}`)
  return m
}

test('cartes de rôle : les 8 rôles', async () => {
  for (const r of ROLE_ORDER) await check(await render.bigCard({ role: r, title: ROLES[r].label, subtitle: ROLES[r].camp, lines: ROLES[r].lines }), `rôle ${r}`)
})

test('carte de rôle : une ligne démesurée (complices du loup) ne déborde pas', async () => {
  await check(await render.bigCard({ role: 'loup', title: 'LOUP-GAROU', subtitle: 'Camp : les Loups-Garous', lines: ['Chaque nuit…', 'vous choisissez une victime.', 'Tes complices : ' + NAMES.slice(0, 6).join(', ')] }), 'loup long')
})

test('cartes de choix : de 2 à 20 joueurs, avec notes longues', async () => {
  for (const n of [2, 6, 7, 8, 12, 20]) {
    await check(await render.listCard({ role: 'voyante', title: 'QUI SONDER ?', subtitle: 'Réponds avec un numéro • 40 s', items: people(n), notes: ['Le village connaîtra le rôle découvert.'] }), `liste ${n}`)
  }
  await check(await render.listCard({ role: 'sorciere', title: 'TES POTIONS', subtitle: 'Les loups ont attaqué : ' + NAMES[5], items: people(9), notes: ['Potion de vie : disponible • Potion de mort : utilisée', '« vie » : sauver la victime', '« mort N » : empoisonner le joueur N'] }), 'sorcière')
})

test('cartes d’information : règles, rôles, composition type et composition réelle', async () => {
  await check(await info.rulesCard(), 'règles')
  await check(await info.rolesCard(), 'rôles')
  await check(await info.compositionCard(), 'composition type')
  await check(await info.compositionCard({ highlight: 12 }), 'composition surlignée')
  for (const n of [6, 12, 20]) await check(await info.gameCompositionCard(composition(n)), `composition réelle ${n}`)
})

const dead = (kind, no) => ({ alive: false, death: { kind, no } })
const game = (n) => ({
  nightNo: 4,
  players: composition(n, { random: false }).map((role, i) => mkPlayer(i + 1, role, i % 3 === 0, { name: NAMES[i % NAMES.length], wasMayor: i === 2, ...(i % 3 ? dead(['vote', 'wolves', 'poison', 'hunter'][i % 4], 1 + (i % 3)) : {}) })),
})

test('récap de fin : 6, 10 (1 colonne) et 20 joueurs (2 colonnes), 3 issues', async () => {
  for (const n of [6, 10, 20]) for (const w of ['village', 'loups', 'egalite']) await check(await end.recapCard(game(n), w), `récap ${n}/${w}`)
})

test('podium : avec gagnants, sans gagnant, un seul joueur', async () => {
  const e = (i, name, wins, played) => ({ jid: mkPlayer(i).jid, name, wins, played })
  await check(await end.podiumCard({ entries: [e(1, 'Aïcha 🌸', 12, 20), e(2, 'Brice', 9, 18), e(3, 'Carine', 7, 21), e(4, 'David', 0, 6)], gained: new Set([mkPlayer(2).jid]) }), 'podium complet')
  await check(await end.podiumCard({ entries: [e(4, 'David', 0, 6), e(5, 'Esther', 0, 2)] }), 'sans gagnant', 1200)
  await check(await end.podiumCard({ entries: [e(1, 'Seul', 3, 3)] }), 'un seul', 1400)
  await check(await end.podiumCard({ entries: [e(1, 'Aïcha 🌸', 4, 5), e(2, 'Brice', 2, 5), e(3, 'Carine', 1, 3)], title: 'CLASSEMENT DE LA SEMAINE', subtitle: '30 nov. – 6 déc.' }), 'podium semaine')
  await check(await end.podiumCard({ entries: [e(1, 'Aïcha 🌸', 3, 4), e(2, 'Brice', 2, 3)], title: 'MEILLEURS VILLAGEOIS', subtitle: '30 nov. – 6 déc. • min. 2 parties' }), 'podium camp')
})

test('carte de statistiques : joueur expérimenté, nouveau joueur, nom long à emoji', async () => {
  const base = { jid: mkPlayer(1).jid, name: NAMES[5] + ' 🔥', played: 23, wins: 11, winsWolf: 4, winsVillage: 7, survived: 9, mayor: 3, streak: 2, bestStreak: 5, roles: { loup: 7, villageois: 6, sorciere: 3, voyante: 2, garde: 2, chasseur: 1, necromancien: 1, mentaliste: 1 } }
  await check(await stats.statsCard({ entry: base, rank: { rank: 2, total: 14 }, recent: ['loup', 'sorciere', 'villageois', 'garde', 'loup', 'voyante'] }), 'stats complet')
  // niveau, XP, prestige et période (phase 2)
  const { levelOf } = await import('../src/progress.js')
  const recent = ['loup', 'sorciere', 'villageois']
  await check(await stats.statsCard({ entry: { ...base, xpWeek: 140 }, rank: { rank: 1, total: 5 }, recent, level: levelOf(1480), prestige: 2, period: 'week', periodLabel: '30 nov. – 6 déc.' }), 'stats semaine, prestige 2')
  await check(await stats.statsCard({ entry: { ...base, xpWeek: 1 }, rank: { rank: 5, total: 5 }, recent, level: levelOf(0), prestige: 1, period: 'week', periodLabel: '30 nov. – 6 déc.' }), 'stats semaine, niveau 1, prestige 1')
  await check(await stats.statsCard({ entry: base, rank: { rank: 2, total: 14 }, recent, level: levelOf(3704), prestige: 0, period: 'global', periodLabel: 'Depuis le début' }), 'stats global, niveau 19')
  await check(await stats.statsCard({ entry: { ...base, name: '', played: 1, wins: 0, winsWolf: 0, winsVillage: 0, survived: 0, mayor: 0, streak: 0, bestStreak: 0, roles: { villageois: 1 } }, rank: null, recent: [] }), 'stats nouveau', 1400)
})

test('cartes de la phase 3 : surnom et titres, duel, panthéon, portrait du groupe', async () => {
  const ins = await import('../src/cards/insightCards.js')
  const j = (i) => mkPlayer(i).jid
  const base = { jid: j(1), name: NAMES[5] + ' 🔥', played: 23, wins: 11, winsWolf: 4, winsVillage: 7, survived: 9, mayor: 3, streak: 2, bestStreak: 5, roles: { loup: 7, villageois: 6, sorciere: 3, voyante: 2, garde: 2, chasseur: 1, necromancien: 1, mentaliste: 1 } }
  const { levelOf } = await import('../src/progress.js')
  const allTitles = ['Menteur né', 'Détective', 'Increvable', 'Élu du peuple', 'Sur une lancée', 'Vétéran', 'Légende'].map((label) => ({ label }))
  // surnom + 7 titres (retour à la ligne, puis « +N ») + prochain titre : la carte reste de taille raisonnable
  await check(await stats.statsCard({ entry: base, rank: { rank: 2, total: 14 }, recent: ['loup', 'sorciere'], level: levelOf(900), prestige: 1, period: 'global', periodLabel: 'Depuis le début', identity: { style: { emoji: '🕵️', label: 'Le Fin Limier', reason: '78 % de ses votes sur des loups (14/18)' }, pending: null, titles: { earned: allTitles, next: { label: 'Détective', what: 'loups démasqués', have: 3, need: 5 } } } }), 'stats surnom + titres', 2700)
  await check(await stats.statsCard({ entry: base, rank: null, recent: [], level: levelOf(0), identity: { style: null, pending: { games: 1, need: 4 }, titles: { earned: [], next: null } } }), 'stats sans surnom', 2500)
  await check(await stats.statsCard({ entry: base, level: levelOf(50), identity: { style: { emoji: '🐑', label: 'La Tête de Turc', reason: '2 votes contre lui par partie, en étant innocent (le groupe : 0,7) — une explication volontairement très longue' }, pending: null, titles: { earned: allTitles.slice(0, 2), next: null } } }), 'stats raison longue', 2500)

  const a = { name: NAMES[0], jid: j(1), level: 12, prestige: 2, style: { emoji: '🗣️', label: 'Le Bavard' } }
  const b = { name: NAMES[5], jid: j(2), level: 7, prestige: 0, style: null }
  const rows = [
    { label: 'Niveau', a: '12 ★', b: '7', better: 'a' },
    { label: 'Parties', a: '23', b: '31', better: 'b' },
    { label: 'Taux de victoire', a: '48 %', b: '48 %', better: null },
    { label: 'Victoires en village', a: '7', b: '9', better: 'b' },
  ]
  await check(await ins.versusCard({ a, b, rows, together: ['4 parties jouées ensemble.', 'Aïcha gagne quand Fabrice perd : 2 fois • Fabrice : 1 fois.'], compat: '🗣️ Le Bavard (19 msg/partie) contre 🤐 Le Silencieux (3 msg/partie) : le choc des méthodes', subtitle: 'depuis le début' }), 'duel', 2400)
  await check(await ins.versusCard({ a, b, rows: rows.slice(0, 2), subtitle: 'semaine du 30 nov. – 6 déc.' }), 'duel minimal', 2400)

  const holder = { name: NAMES[0], jid: j(1) }
  const records = [
    { icon: '🔥', title: 'Plus longue série de victoires', holder, value: '7 d’affilée', detail: '' },
    { icon: '🎭', title: 'Plus grand bluff (loup gagnant)', holder: { name: NAMES[5] + ' 🔥', jid: j(2) }, value: '9 votes', detail: 'contre lui, le 3 nov.' },
    { icon: '⏳', title: 'Plus longue partie', holder: null, plain: '6 nuits • 14 joueurs', detail: '3 nov.' },
    { icon: '🏅', title: 'Plus gros score (une semaine)', holder: null, value: '', detail: '' },
  ]
  const hall = [{ name: NAMES[0], jid: j(1), prestige: 2, date: '3 nov.' }, { name: NAMES[3], jid: j(4), prestige: 1, date: '9 nov.' }]
  await check(await ins.recordsCard({ records, hall, subtitle: 'Les records à vie du groupe' }), 'panthéon', 2400)
  await check(await ins.recordsCard({ records: records.slice(2), hall: [] }), 'panthéon sans prestige', 2400)

  const tiles = [{ value: 48, label: 'parties', color: '#7fb2ff' }, { value: 12, label: 'joueurs', color: '#3ddc84' }, { value: '58 %', label: 'victoires des loups', color: '#ff4d4d' }]
  const grows = [{ icon: '📅', label: 'Vous jouez surtout', value: 'le samedi, vers 20 h' }, { icon: '🏆', label: 'Rôle le plus gagnant', value: 'Sorcière — 61 % (18 parties)' }, { icon: '🕵️', label: 'Style dominant', value: 'Le Fin Limier' }]
  await check(await ins.groupCard({ subtitle: 'Portrait du groupe', tiles, rows: grows, trend: { title: 'Tendance : novembre 2026 / octobre 2026', lines: ['Parties : 22 (▲ +6)', 'Victoires des loups : 58 % (▼ −7 pts)'] } }), 'portrait du groupe', 2400)
  await check(await ins.groupCard({ tiles, rows: grows.slice(0, 1) }), 'portrait minimal', 2400)
})

test('les icônes d’en-tête sont bien dessinées (les images de rôles sont chargées APRÈS l’import des cartes)', async () => {
  for (const [label, buf] of [['règles', await info.rulesCard()], ['rôles', await info.rolesCard()], ['composition', await info.compositionCard()], ['composition réelle', await info.gameCompositionCard(composition(10))]]) {
    const { data, info: i } = await sharp(buf).extract({ left: 48, top: 36, width: 108, height: 100 }).raw().toBuffer({ resolveWithObject: true })
    let lit = 0
    for (let p = 0; p < data.length; p += i.channels) if (data[p] > 120 && data[p + 1] > 120) lit++
    assert.ok(lit > 1500, `${label} : icône d'en-tête absente (${lit} pixels clairs)`)
  }
})
