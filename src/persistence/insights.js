// 🔎 Analyses du journal des parties : surnoms, titres, rivaux, duels, records et portrait du groupe.
// Tout est calculé à la demande à partir de player_games et vote_log (voir db.js) ; seul le surnom courant est mémorisé (players.style).
import { getDb, transaction } from './db.js'
import { STYLE_WINDOW_GAMES, STYLE_MIN_GAMES } from '../config.js'
import { pickStyle, scoreOf, STYLE_BY_ID } from '../style.js'
import { levelOf } from '../progress.js'
import { dayHourOf, monthWindow, previousMonth, weekStart } from '../periods.js'

const median = (list) => {
  if (!list.length) return 0
  const a = [...list].sort((x, y) => x - y)
  const mid = Math.floor(a.length / 2)
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2
}

// ───────── Métriques de style ─────────
// Calculées sur les `window` dernières parties du joueur (voir style.js pour le sens de chaque champ).
const metricsOf = (d, chat, num, window = STYLE_WINDOW_GAMES) => {
  const rows = d
    .prepare('SELECT game_id, role, won, survived, mayor, death_night, messages FROM player_games WHERE chat = ? AND num = ? ORDER BY ended_at DESC, id DESC LIMIT ?')
    .all(chat, num, window)
  const m = { games: rows.length, wins: 0, wolfGames: 0, wolfWins: 0, villageGames: 0, survived: 0, early: 0, mayor: 0, votes: 0, votesRight: 0, received: 0, msgGames: 0, msgSum: 0 }
  const roles = new Set()
  for (const r of rows) {
    roles.add(r.role)
    m.wins += r.won
    m.survived += r.survived
    m.mayor += r.mayor
    if (!r.survived && r.death_night != null && r.death_night <= 1) m.early++
    if (r.role === 'loup') {
      m.wolfGames++
      m.wolfWins += r.won
    } else m.villageGames++
    if (r.messages != null) {
      m.msgGames++
      m.msgSum += r.messages
    }
  }
  if (rows.length) {
    const ids = rows.map((r) => r.game_id)
    const marks = ids.map(() => '?').join(',')
    for (const v of d.prepare(`SELECT voter, target, voter_role, target_role FROM vote_log WHERE chat = ? AND game_id IN (${marks}) AND (voter = ? OR target = ?)`).all(chat, ...ids, num, num)) {
      if (v.voter === num && v.voter_role !== 'loup') {
        m.votes++
        if (v.target_role === 'loup') m.votesRight++
      }
      if (v.target === num && v.target_role !== 'loup') m.received++
    }
  }
  const g = Math.max(1, m.games)
  m.winRate = m.wins / g
  m.survivalRate = m.survived / g
  m.earlyRate = m.early / g
  m.mayorRate = m.mayor / g
  m.accuracy = m.votes ? m.votesRight / m.votes : 0
  m.receivedPerGame = m.received / Math.max(1, m.villageGames)
  m.msgPerGame = m.msgGames ? m.msgSum / m.msgGames : 0
  m.distinctRoles = roles.size
  return m
}

// Métriques de tous les joueurs d’un groupe + références du groupe (médiane des messages, moyenne des votes reçus)
export const chatProfile = (chat) => {
  const d = getDb()
  const nums = d.prepare('SELECT DISTINCT num FROM player_games WHERE chat = ?').all(chat).map((r) => r.num)
  const metrics = new Map(nums.map((n) => [n, metricsOf(d, chat, n)]))
  const settled = [...metrics.values()].filter((m) => m.games >= STYLE_MIN_GAMES)
  const msgs = settled.filter((m) => m.msgGames >= STYLE_MIN_GAMES).map((m) => m.msgPerGame)
  const rec = settled.filter((m) => m.villageGames >= 1).map((m) => m.receivedPerGame)
  const baselines = { msgMedian: median(msgs), receivedMean: rec.length ? rec.reduce((a, b) => a + b, 0) / rec.length : 0 }
  return { metrics, baselines }
}

// Surnom d’un joueur pour l’affichage : { id, style, m, b, games, need, reason } — id null tant qu’il n’a pas STYLE_MIN_GAMES parties
export const styleInfoOf = (chat, num) => {
  const d = getDb()
  const { metrics, baselines } = chatProfile(chat)
  const m = metrics.get(num) || metricsOf(d, chat, num)
  const row = d.prepare('SELECT style FROM players WHERE chat = ? AND num = ?').get(chat, num)
  const id = row?.style || pickStyle(m, baselines)?.id || null
  const style = id ? STYLE_BY_ID[id] : null
  return { id, style, m, b: baselines, games: m.games, need: STYLE_MIN_GAMES, reason: style ? style.reason(m, baselines) : null }
}

// Met à jour le surnom des joueurs après une partie. Retourne les changements :
// [{ num, jid, name, from (id ou null), to (id), reason, first }]
// Hystérésis : on garde l’ancien surnom s’il s’applique encore et que le nouveau n’est pas nettement plus marqué (×1,25).
export const refreshStyles = (chat, nums) =>
  transaction((d) => {
    const { metrics, baselines } = chatProfile(chat)
    const changes = []
    const set = d.prepare('UPDATE players SET style = ?, style_at = ? WHERE chat = ? AND num = ?')
    for (const num of nums) {
      const row = d.prepare('SELECT jid, name, style FROM players WHERE chat = ? AND num = ?').get(chat, num)
      const m = metrics.get(num)
      if (!row || !m) continue
      const best = pickStyle(m, baselines)
      if (!best) continue // pas encore assez de parties
      let keep = row.style
      if (!keep) keep = best.id
      else if (keep !== best.id) {
        const old = scoreOf(keep, m, baselines)
        if (old < 1 || best.score >= 1.25 * old) keep = best.id
      }
      if (keep === row.style) continue
      set.run(keep, Date.now(), chat, num)
      changes.push({ num, jid: row.jid, name: row.name, from: row.style || null, to: keep, reason: STYLE_BY_ID[keep].reason(m, baselines), first: !row.style })
    }
    return changes
  })

// Style dominant du groupe : { id, count } ou null
export const dominantStyle = (chat) => {
  const r = getDb().prepare('SELECT style, COUNT(*) AS n FROM players WHERE chat = ? AND style IS NOT NULL GROUP BY style ORDER BY n DESC, style ASC LIMIT 1').get(chat)
  return r ? { id: r.style, count: r.n } : null
}

// ───────── Titres ─────────
// Données pour titles.js. « loups démasqués » : votes d’un villageois contre un loup qui a bien été éliminé par ce vote.
export const titleStats = (chat, num) => {
  const d = getDb()
  const p = d.prepare('SELECT * FROM players WHERE chat = ? AND num = ?').get(chat, num)
  if (!p) return { winsWolf: 0, unmasked: 0, survived: 0, mayor: 0, bestStreak: 0, played: 0, prestige: 0 }
  const unmasked = d
    .prepare(
      `SELECT COUNT(*) AS n FROM vote_log v
       WHERE v.chat = ? AND v.voter = ? AND v.voter_role <> 'loup' AND v.target_role = 'loup'
         AND EXISTS (SELECT 1 FROM player_games pg WHERE pg.game_id = v.game_id AND pg.num = v.target AND pg.death_kind = 'vote' AND pg.death_night = v.night)`
    )
    .get(chat, num).n
  return { winsWolf: p.wins_wolf, unmasked, survived: p.survived, mayor: p.mayor, bestStreak: p.best_streak, played: p.played, prestige: p.prestige }
}

// ───────── Bête noire et victime ─────────
// { nemesis, target, unmasked } : chacun { jid, name, n, wrong? } ou null (minimum 2 votes pour figurer).
//  • nemesis : qui a voté le plus souvent contre toi (wrong = fois où tu étais innocent)
//  • target : contre qui tu as le plus voté
//  • unmasked : le loup que tu as le plus souvent démasqué
export const rivalsOf = (chat, num, min = 2) => {
  const d = getDb()
  const who = (n) => d.prepare('SELECT jid, name FROM players WHERE chat = ? AND num = ?').get(chat, n)
  const pack = (row, key, extra = {}) => {
    if (!row || row.n < min) return null
    const p = who(row[key])
    return p ? { jid: p.jid, name: p.name, n: row.n, ...extra(row) } : null
  }
  const nemesis = d.prepare("SELECT voter, COUNT(*) AS n, SUM(CASE WHEN target_role <> 'loup' THEN 1 ELSE 0 END) AS wrong FROM vote_log WHERE chat = ? AND target = ? AND voter <> ? GROUP BY voter ORDER BY n DESC, voter ASC LIMIT 1").get(chat, num, num)
  const target = d.prepare('SELECT target, COUNT(*) AS n FROM vote_log WHERE chat = ? AND voter = ? AND target <> ? GROUP BY target ORDER BY n DESC, target ASC LIMIT 1').get(chat, num, num)
  const unmasked = d
    .prepare(
      `SELECT v.target, COUNT(*) AS n FROM vote_log v
       WHERE v.chat = ? AND v.voter = ? AND v.voter_role <> 'loup' AND v.target_role = 'loup'
         AND EXISTS (SELECT 1 FROM player_games pg WHERE pg.game_id = v.game_id AND pg.num = v.target AND pg.death_kind = 'vote' AND pg.death_night = v.night)
       GROUP BY v.target ORDER BY n DESC, v.target ASC LIMIT 1`
    )
    .get(chat, num)
  return { nemesis: pack(nemesis, 'voter', (r) => ({ wrong: r.wrong })), target: pack(target, 'target', () => ({})), unmasked: pack(unmasked, 'target', () => ({})) }
}

// ───────── Duel ─────────
// Face-à-face de deux joueurs (parties communes, qui gagne quand l’autre perd, qui accuse l’autre). window : { start, end } ou null.
export const versusOf = (chat, numA, numB, window = null) => {
  const d = getDb()
  const w = window ? ' AND a.ended_at >= ? AND a.ended_at < ?' : ''
  const args = window ? [window.start, window.end] : []
  const head = d
    .prepare(
      `SELECT COUNT(*) AS together, COALESCE(SUM(CASE WHEN a.won = 1 AND b.won = 0 THEN 1 ELSE 0 END), 0) AS a_only,
              COALESCE(SUM(CASE WHEN b.won = 1 AND a.won = 0 THEN 1 ELSE 0 END), 0) AS b_only,
              COALESCE(SUM(CASE WHEN a.won = 1 AND b.won = 1 THEN 1 ELSE 0 END), 0) AS both
       FROM player_games a JOIN player_games b ON a.game_id = b.game_id AND b.num = ? WHERE a.chat = ? AND a.num = ?${w}`
    )
    .get(numB, chat, numA, ...args)
  const vw = window ? ' AND ended_at >= ? AND ended_at < ?' : ''
  const votes = d
    .prepare(`SELECT voter, COUNT(*) AS n FROM vote_log WHERE chat = ? AND ((voter = ? AND target = ?) OR (voter = ? AND target = ?))${vw} GROUP BY voter`)
    .all(chat, numA, numB, numB, numA, ...args)
  const n = (who) => votes.find((v) => v.voter === who)?.n || 0
  return { together: head.together, aOnly: head.a_only, bOnly: head.b_only, both: head.both, votesAB: n(numA), votesBA: n(numB) }
}

// ───────── Records du groupe ─────────
// Chaque record vaut null tant qu’il n’existe pas.
export const recordsOf = (chat) => {
  const d = getDb()
  const who = (n) => d.prepare('SELECT jid, name FROM players WHERE chat = ? AND num = ?').get(chat, n)

  const s = d.prepare('SELECT jid, name, best_streak FROM players WHERE chat = ? ORDER BY best_streak DESC, wins DESC, num ASC LIMIT 1').get(chat)
  const streak = s && s.best_streak >= 2 ? { jid: s.jid, name: s.name, value: s.best_streak } : null

  // Plus gros score : le plus de victoires dans une même semaine (la première personne à l’avoir atteint garde le record)
  const weeks = new Map()
  let bestWeek = null
  for (const r of d.prepare('SELECT num, ended_at, won FROM player_games WHERE chat = ? ORDER BY ended_at ASC, id ASC').all(chat)) {
    const key = `${r.num}|${weekStart(r.ended_at)}`
    const wins = (weeks.get(key) || 0) + r.won
    weeks.set(key, wins)
    if (wins > (bestWeek?.wins || 0)) bestWeek = { num: r.num, wins, weekStart: weekStart(r.ended_at) }
  }
  const bw = bestWeek && who(bestWeek.num)
  const week = bw ? { jid: bw.jid, name: bw.name, wins: bestWeek.wins, at: bestWeek.weekStart } : null

  // Plus grand bluff : un loup dont le camp a gagné et qui a reçu le plus de votes contre lui pendant la partie
  const b = d
    .prepare(
      `SELECT pg.num, pg.ended_at, COUNT(v.id) AS received
       FROM player_games pg JOIN game_history gh ON gh.id = pg.game_id AND gh.winner = 'loups'
       LEFT JOIN vote_log v ON v.game_id = pg.game_id AND v.target = pg.num
       WHERE pg.chat = ? AND pg.role = 'loup' AND pg.won = 1
       GROUP BY pg.game_id, pg.num ORDER BY received DESC, pg.ended_at DESC LIMIT 1`
    )
    .get(chat)
  const bp = b && b.received >= 1 ? who(b.num) : null
  const bluff = bp ? { jid: bp.jid, name: bp.name, value: b.received, at: b.ended_at } : null

  const l = d.prepare('SELECT nights, players, ended_at FROM game_history WHERE chat = ? ORDER BY nights DESC, ended_at DESC LIMIT 1').get(chat)
  const longest = l && l.nights >= 1 ? { nights: l.nights, players: l.players, at: l.ended_at } : null
  const big = d.prepare('SELECT players, ended_at FROM game_history WHERE chat = ? ORDER BY players DESC, ended_at DESC LIMIT 1').get(chat)
  const biggest = big ? { players: big.players, at: big.ended_at } : null

  const t = d.prepare('SELECT jid, name, xp, prestige FROM players WHERE chat = ? AND played > 0 ORDER BY prestige DESC, xp DESC, num ASC LIMIT 1').get(chat)
  const topLevel = t ? { jid: t.jid, name: t.name, level: levelOf(t.xp).level, prestige: t.prestige } : null

  const hall = d
    .prepare(
      `SELECT p.jid, p.name, MAX(l.prestige) AS prestige, MAX(l.at) AS at FROM prestige_log l
       JOIN players p ON p.chat = l.chat AND p.num = l.num WHERE l.chat = ? GROUP BY l.num ORDER BY at ASC, l.num ASC LIMIT 12`
    )
    .all(chat)
    .map((r) => ({ jid: r.jid, name: r.name, prestige: r.prestige, at: r.at }))

  return { streak, week, bluff, longest, biggest, topLevel, hall }
}

// ───────── Portrait du groupe ─────────
const pctOf = (a, b) => (b ? Math.round((100 * a) / b) : null)
const monthStats = (list, w) => {
  const g = list.filter((x) => x.ended_at >= w.start && x.ended_at < w.end)
  return { games: g.length, wolfRate: pctOf(g.filter((x) => x.winner === 'loups').length, g.length) }
}

export const groupSummary = (chat, now = Date.now()) => {
  const d = getDb()
  const list = d.prepare('SELECT ended_at, winner, players, nights FROM game_history WHERE chat = ?').all(chat)
  const total = list.length
  const dows = new Map()
  const hours = new Map()
  for (const x of list) {
    const { dow, hour } = dayHourOf(x.ended_at)
    dows.set(dow, (dows.get(dow) || 0) + 1)
    hours.set(hour, (hours.get(hour) || 0) + 1)
  }
  const mode = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null
  const r = d.prepare('SELECT role, COUNT(*) AS n, SUM(won) AS w FROM player_games WHERE chat = ? GROUP BY role HAVING n >= 10 ORDER BY (w * 1.0 / n) DESC, n DESC LIMIT 1').get(chat)
  return {
    total,
    players: d.prepare('SELECT COUNT(*) AS n FROM players WHERE chat = ? AND played > 0').get(chat).n,
    avgPlayers: total ? Math.round((list.reduce((a, x) => a + x.players, 0) / total) * 10) / 10 : 0,
    wolfRate: pctOf(list.filter((x) => x.winner === 'loups').length, total),
    villageRate: pctOf(list.filter((x) => x.winner === 'village').length, total),
    favDow: total >= 3 ? mode(dows) : null,
    favHour: total >= 3 ? mode(hours) : null,
    bestRole: r ? { role: r.role, rate: pctOf(r.w, r.n), games: r.n } : null,
    style: dominantStyle(chat),
    month: monthStats(list, monthWindow(now)),
    prevMonth: monthStats(list, previousMonth(now)),
  }
}
