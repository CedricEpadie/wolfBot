// 🤝 Données sociales : paris des spectateurs, dernière composition (revanche), rivalités, duos, retours de joueurs.
// Tout est lu dans le journal des parties (player_games) et des votes (vote_log) ; voir db.js.
import { getDb, transaction } from './db.js'
import { DUO_MIN_GAMES, DUO_MIN_RATE, DUO_MIN_WINS, OBSESSION_MIN_VOTES, RIVALRY_MIN_VOTES, STAGING_COOLDOWN_DAYS } from '../config.js'
import { weekWindow, weekStart } from '../periods.js'

const DAY = 86_400_000
const marks = (list) => list.map(() => '?').join(',')

// ───────── Dernière composition du groupe (revanche) ─────────
// Enregistrée à la fin de chaque partie : joueurs (pour les réinscrire) et loups (pour en tirer d’autres).
export const saveLastRoster = (g, at = Date.now()) => {
  const players = g.players.map((p) => ({ num: p.num, jid: p.jid, dm: p.dm, ids: [...p.ids], name: p.name || '' }))
  const wolves = g.players.filter((p) => p.role === 'loup').map((p) => p.num)
  getDb()
    .prepare(
      `INSERT INTO last_roster (chat, at, starter, players, wolves) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (chat) DO UPDATE SET at = excluded.at, starter = excluded.starter, players = excluded.players, wolves = excluded.wolves`
    )
    .run(g.key, at, g.starter?.num ?? null, JSON.stringify(players), JSON.stringify(wolves))
}

// { at, starter, players: [{ num, jid, dm, ids: Set, name }], wolves: Set(num) } ou null
export const lastRosterOf = (chat) => {
  const r = getDb().prepare('SELECT * FROM last_roster WHERE chat = ?').get(chat)
  if (!r) return null
  return {
    at: r.at,
    starter: r.starter,
    players: JSON.parse(r.players).map((p) => ({ ...p, ids: new Set(p.ids) })),
    wolves: new Set(JSON.parse(r.wolves)),
  }
}

// ───────── Paris des spectateurs ─────────
// g.bets : [{ num, jid, name, target }] (un pari par spectateur ; target = numéro du joueur désigné comme loup).
// Un pari est juste si le joueur désigné est un loup. Enregistré à la fin de la partie ; retourne [{ num, jid, name, target, correct }].
export const settleBets = (g, { endedAt = Date.now() } = {}) => {
  const bets = g.bets || []
  if (!bets.length || g.gameId == null) return []
  const out = []
  transaction((d) => {
    const put = d.prepare('INSERT INTO spectator_bets (game_id, chat, num, jid, name, target, target_role, correct, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    for (const b of bets) {
      const target = g.players.find((p) => p.num === b.target)
      if (!target) continue
      const correct = target.role === 'loup'
      put.run(g.gameId, g.key, b.num, b.jid, b.name || '', b.target, target.role ?? null, correct ? 1 : 0, endedAt)
      out.push({ num: b.num, jid: b.jid, name: b.name || '', target, correct })
    }
  })
  return out
}

// Classement des voyants (bons paris puis taux de réussite puis moins de paris) sur une période (window = { start, end } ou null = depuis le début)
export const voyantsTop = (chat, window = null, n = 10) => {
  const w = window ? ' AND ended_at >= ? AND ended_at < ?' : ''
  return getDb()
    .prepare(
      `SELECT jid, name, COUNT(*) AS played, SUM(correct) AS wins, MAX(id) AS last
       FROM spectator_bets WHERE chat = ?${w}
       GROUP BY num ORDER BY wins DESC, (SUM(correct) * 1.0 / COUNT(*)) DESC, played ASC, num ASC LIMIT ?`
    )
    .all(chat, ...(window ? [window.start, window.end] : []), n)
    .map((r) => ({ jid: r.jid, name: r.name, played: r.played, wins: r.wins }))
}

// ───────── Retours de joueurs ─────────
// Série de semaines : nombre de semaines consécutives avec au moins une partie. { best, weeks } (weeks = semaines jouées)
export const weekStreaks = (chat, num) => {
  const rows = getDb().prepare('SELECT ended_at FROM player_games WHERE chat = ? AND num = ? ORDER BY ended_at').all(chat, num)
  const weeks = [...new Set(rows.map((r) => weekStart(r.ended_at)))].sort((a, b) => a - b)
  let best = 0
  let run = 0
  let prev = null
  for (const w of weeks) {
    run = prev !== null && weekWindow(prev).end === w ? run + 1 : 1
    best = Math.max(best, run)
    prev = w
  }
  return { best, weeks: weeks.length }
}

// Joueurs de retour : absents depuis plus de `days` jours. players : [{ ids, jid, name, num }]. Retourne [{ jid, days, best }]
// (les joueurs jamais vus dans le journal ne sont pas concernés : on ne sait pas depuis quand ils sont partis)
export const returningPlayers = (chat, players, days, now = Date.now()) => {
  const d = getDb()
  const out = []
  for (const p of players) {
    const num = findNum(d, chat, p.ids) ?? p.num
    const last = d.prepare('SELECT MAX(ended_at) AS at FROM player_games WHERE chat = ? AND num = ?').get(chat, num)?.at
    if (!last || now - last <= days * DAY) continue
    out.push({ jid: p.jid, days: Math.floor((now - last) / DAY), best: weekStreaks(chat, num).best })
  }
  return out
}

const findNum = (d, chat, ids) => {
  const list = [...ids]
  if (!list.length) return null
  return d.prepare(`SELECT num FROM player_ids WHERE chat = ? AND id IN (${marks(list)}) LIMIT 1`).get(chat, ...list)?.num ?? null
}

// ───────── Rivalités et duos ─────────
// players : [{ ids, jid, num }] de la partie qui commence. Retourne au plus une rivalité (ou un acharnement) et un duo complice,
// hors ceux déjà mis en scène depuis STAGING_COOLDOWN_DAYS jours. Aucun rôle n’est utilisé : rien de la partie en cours n’est trahi.
//   { kind: 'rivalry', a, b, ab, ba } • { kind: 'obsession', a (accuse), b (accusé), n } • { kind: 'duo', a, b, together, both } (a, b = jid)
export const stagingFor = (chat, players, now = Date.now()) => {
  const d = getDb()
  const numOf = new Map(players.map((p) => [p, findNum(d, chat, p.ids) ?? p.num]))
  const byNum = new Map([...numOf].map(([p, n]) => [n, p]))
  const nums = [...byNum.keys()]
  if (nums.length < 2) return []
  const m = marks(nums)
  const recent = (kind, x, y) => {
    const [a, b] = [x, y].sort()
    return !!d.prepare('SELECT 1 FROM staging_log WHERE chat = ? AND kind = ? AND a = ? AND b = ? AND at > ?').get(chat, kind, a, b, now - STAGING_COOLDOWN_DAYS * DAY)
  }

  const votes = new Map()
  for (const r of d.prepare(`SELECT voter, target, COUNT(*) AS n FROM vote_log WHERE chat = ? AND voter IN (${m}) AND target IN (${m}) AND voter <> target GROUP BY voter, target`).all(chat, ...nums, ...nums)) {
    votes.set(`${r.voter}>${r.target}`, r.n)
  }
  const v = (x, y) => votes.get(`${x}>${y}`) || 0

  let tension = null
  for (let i = 0; i < nums.length; i++) {
    for (let j = i + 1; j < nums.length; j++) {
      const [x, y] = [nums[i], nums[j]]
      const xy = v(x, y)
      const yx = v(y, x)
      let cand = null
      if (Math.min(xy, yx) >= RIVALRY_MIN_VOTES) cand = { kind: 'rivalry', x, y, score: Math.min(xy, yx) * 100 + xy + yx, ab: xy, ba: yx }
      else if (Math.max(xy, yx) >= OBSESSION_MIN_VOTES && Math.min(xy, yx) <= 1) {
        const [from, to] = xy > yx ? [x, y] : [y, x]
        cand = { kind: 'obsession', x: from, y: to, score: Math.max(xy, yx), n: Math.max(xy, yx) }
      }
      if (!cand || recent(cand.kind, x, y)) continue
      if (!tension || (cand.kind === 'rivalry' && tension.kind !== 'rivalry') || (cand.kind === tension.kind && cand.score > tension.score)) tension = cand
    }
  }

  let duo = null
  for (const r of d
    .prepare(
      `SELECT a.num AS x, b.num AS y, COUNT(*) AS together, SUM(CASE WHEN a.won = 1 AND b.won = 1 THEN 1 ELSE 0 END) AS both
       FROM player_games a JOIN player_games b ON a.game_id = b.game_id AND a.num < b.num
       WHERE a.chat = ? AND a.num IN (${m}) AND b.num IN (${m})
       GROUP BY a.num, b.num HAVING together >= ?`
    )
    .all(chat, ...nums, ...nums, DUO_MIN_GAMES)) {
    if (r.both < DUO_MIN_WINS || r.both / r.together < DUO_MIN_RATE || recent('duo', r.x, r.y)) continue
    if (!duo || r.both > duo.both || (r.both === duo.both && r.both / r.together > duo.both / duo.together)) duo = { kind: 'duo', x: r.x, y: r.y, together: r.together, both: r.both }
  }

  const out = []
  const j = (n) => byNum.get(n).jid
  if (tension) out.push(tension.kind === 'rivalry' ? { kind: 'rivalry', a: j(tension.x), b: j(tension.y), ab: tension.ab, ba: tension.ba, nums: [tension.x, tension.y] } : { kind: 'obsession', a: j(tension.x), b: j(tension.y), n: tension.n, nums: [tension.x, tension.y] })
  if (duo) out.push({ kind: 'duo', a: j(duo.x), b: j(duo.y), together: duo.together, both: duo.both, nums: [duo.x, duo.y] })
  return out
}

// Note une mise en scène comme faite (délai avant de la refaire)
export const markStaged = (chat, items, now = Date.now()) => {
  const put = getDb().prepare('INSERT INTO staging_log (chat, kind, a, b, at) VALUES (?, ?, ?, ?, ?)')
  for (const it of items) {
    const [a, b] = [...it.nums].sort()
    put.run(chat, it.kind, a, b, now)
  }
}
