// 📈 Statistiques par joueur et par groupe, conservées dans SQLite (tables players, player_ids, game_history)
import { getDb, transaction } from './db.js'
import { didWin } from '../game/roles.js'
import { MVP_MIN_GAMES, PRESTIGE_LEVEL } from '../config.js'
import { levelOf, xpForGame } from '../progress.js'

const toEntry = (r) => ({
  jid: r.jid,
  name: r.name,
  played: r.played,
  wins: r.wins,
  winsWolf: r.wins_wolf,
  winsVillage: r.wins_village,
  survived: r.survived,
  mayor: r.mayor,
  streak: r.streak,
  bestStreak: r.best_streak,
  roles: JSON.parse(r.roles),
  xp: r.xp ?? 0,
  prestige: r.prestige ?? 0,
  prestigeAt: r.prestige_at ?? null,
  style: r.style ?? null,
})

// Un même joueur peut apparaître sous un numéro ou sous un LID : on retrouve sa ligne par l’un de ses identifiants
const findNum = (d, chat, ids) => {
  const list = [...ids]
  if (!list.length) return null
  const marks = list.map(() => '?').join(',')
  return d.prepare(`SELECT num FROM player_ids WHERE chat = ? AND id IN (${marks}) LIMIT 1`).get(chat, ...list)?.num ?? null
}

// Numéro sous lequel un joueur est connu dans ce groupe (par n’importe lequel de ses identifiants), ou null
export const resolveNum = (chat, ids) => findNum(getDb(), chat, ids)

// Enregistre une partie terminée (winner : 'village' | 'loups' | 'egalite') — tout ou rien.
// Écrit les totaux du joueur (table players), la partie (game_history), UNE ligne par joueur (player_games : rôle, victoire,
// survie, mort, maire, XP gagnée) et les votes du village (vote_log, depuis g.voteLog).
// Retourne la progression de chaque joueur : [{ num, jid, name, gain, xp, levelBefore, level, prestige, readyPrestige }].
export const recordGame = (g, winner, { endedAt = Date.now() } = {}) =>
  transaction((d) => {
    const progress = []
    const getRow = d.prepare('SELECT * FROM players WHERE chat = ? AND num = ?')
    const upsert = d.prepare(
      `INSERT INTO players (chat, num, jid, name, played, wins, wins_wolf, wins_village, survived, mayor, streak, best_streak, roles)
       VALUES (@chat, @num, @jid, @name, @played, @wins, @wins_wolf, @wins_village, @survived, @mayor, @streak, @best_streak, @roles)
       ON CONFLICT (chat, num) DO UPDATE SET jid = @jid, name = @name, played = @played, wins = @wins, wins_wolf = @wins_wolf,
         wins_village = @wins_village, survived = @survived, mayor = @mayor, streak = @streak, best_streak = @best_streak, roles = @roles`
    )
    const putId = d.prepare('INSERT OR IGNORE INTO player_ids (chat, id, num) VALUES (?, ?, ?)')
    const nights = g.nightNo || 0
    const gameId = Number(
      d.prepare('INSERT INTO game_history (chat, ended_at, winner, players, nights) VALUES (?, ?, ?, ?, ?)').run(g.key, endedAt, winner, g.players.length, nights).lastInsertRowid
    )
    g.gameId = gameId // identifiant de la partie en base (paris des spectateurs, journal)
    const putGame = d.prepare(
      `INSERT INTO player_games (game_id, chat, num, ended_at, role, won, survived, mayor, death_kind, death_night, nights, players, xp, messages)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const addXp = d.prepare('UPDATE players SET xp = xp + ? WHERE chat = ? AND num = ?')
    const nums = new Map() // joueur → numéro sous lequel il est connu dans ce groupe
    for (const p of g.players) {
      const num = findNum(d, g.key, p.ids) ?? p.num
      nums.set(p, num)
      const old = getRow.get(g.key, num)
      const roles = old ? JSON.parse(old.roles) : {}
      roles[p.role] = (roles[p.role] || 0) + 1
      const won = didWin(p.role, winner)
      const streak = won ? (old?.streak || 0) + 1 : 0
      upsert.run({
        chat: g.key,
        num,
        jid: p.jid,
        name: p.name || old?.name || '',
        played: (old?.played || 0) + 1,
        wins: (old?.wins || 0) + (won ? 1 : 0),
        wins_wolf: (old?.wins_wolf || 0) + (won && p.role === 'loup' ? 1 : 0),
        wins_village: (old?.wins_village || 0) + (won && p.role !== 'loup' ? 1 : 0),
        survived: (old?.survived || 0) + (p.alive ? 1 : 0),
        mayor: (old?.mayor || 0) + (p.wasMayor ? 1 : 0),
        streak,
        best_streak: Math.max(old?.best_streak || 0, streak),
        roles: JSON.stringify(roles),
      })
      for (const id of new Set([num, ...p.ids])) putId.run(g.key, id, num)
      const gain = xpForGame({ won, role: p.role, survived: p.alive, mayor: !!p.wasMayor })
      putGame.run(gameId, g.key, num, endedAt, p.role, won ? 1 : 0, p.alive ? 1 : 0, p.wasMayor ? 1 : 0, p.death?.kind ?? null, p.death?.no ?? null, nights, g.players.length, gain, p.msgs ?? 0)
      addXp.run(gain, g.key, num)
      const before = old?.xp ?? 0
      const levelBefore = levelOf(before).level
      const level = levelOf(before + gain).level
      progress.push({ num, jid: p.jid, name: p.name || old?.name || '', gain, xp: before + gain, levelBefore, level, prestige: old?.prestige ?? 0, readyPrestige: levelBefore < PRESTIGE_LEVEL && level >= PRESTIGE_LEVEL })
    }
    const putVote = d.prepare('INSERT INTO vote_log (game_id, chat, ended_at, night, voter, target, voter_role, target_role) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    for (const v of g.voteLog || []) {
      const voter = nums.get(v.voter)
      const target = nums.get(v.target)
      if (voter && target) putVote.run(gameId, g.key, endedAt, v.night, voter, target, v.voter.role ?? null, v.target.role ?? null)
    }
    return progress
  })

// Classement d’un groupe, trié par victoires puis taux de victoire. Par défaut seuls les joueurs ayant gagné
// y figurent ; includeZero ajoute ceux qui ont joué sans encore gagner (en bas de liste).
export const topOf = (chat, n = 10, { includeZero = false } = {}) =>
  getDb()
    .prepare(
      `SELECT * FROM players WHERE chat = ? AND ${includeZero ? 'played > 0' : 'wins > 0'}
       ORDER BY wins DESC, (wins * 1.0 / MAX(played, 1)) DESC, played ASC LIMIT ?`
    )
    .all(chat, n)
    .map(toEntry)

// Statistiques d’un joueur (ids = ensemble de ses identifiants) ou null
// Numéro sous lequel un joueur est connu dans ce groupe (null s’il n’a jamais joué) ; ids = ses identifiants (jid, LID…)
export const numOf = (chat, ids) => findNum(getDb(), chat, ids)

export const statsOf = (chat, ids) => {
  const d = getDb()
  const num = findNum(d, chat, ids)
  const row = num && d.prepare('SELECT * FROM players WHERE chat = ? AND num = ?').get(chat, num)
  return row ? toEntry(row) : null
}

// Rang d’un joueur dans le groupe (même ordre que topOf, joueurs sans victoire inclus) : { rank, total } ou null
export const rankOf = (chat, ids) => {
  const d = getDb()
  const num = findNum(d, chat, ids)
  if (!num) return null
  const rows = d
    .prepare('SELECT num FROM players WHERE chat = ? AND played > 0 ORDER BY wins DESC, (wins * 1.0 / MAX(played, 1)) DESC, played ASC')
    .all(chat)
  const i = rows.findIndex((r) => r.num === num)
  return i < 0 ? null : { rank: i + 1, total: rows.length }
}

// ───────── Classements et statistiques par période ─────────
// Une période est une fenêtre { start, end } en millisecondes (voir periods.js) lue dans le journal des parties (player_games) :
// aucune remise à zéro, les totaux « à vie » restent dans la table players.

// Classement d’une période : victoires, puis taux de victoire, puis moins de parties. Contient tous ceux qui ont joué dans la fenêtre.
export const weeklyTop = (chat, window, n = 10) =>
  getDb()
    .prepare(
      `SELECT g.num, p.jid, p.name, COUNT(*) AS played, SUM(g.won) AS wins, SUM(g.xp) AS xp
       FROM player_games g JOIN players p ON p.chat = g.chat AND p.num = g.num
       WHERE g.chat = ? AND g.ended_at >= ? AND g.ended_at < ?
       GROUP BY g.num
       ORDER BY wins DESC, (SUM(g.won) * 1.0 / COUNT(*)) DESC, played ASC, g.num ASC LIMIT ?`
    )
    .all(chat, window.start, window.end, n)
    .map((r) => ({ num: r.num, jid: r.jid, name: r.name, played: r.played, wins: r.wins, xp: r.xp }))

// Rang d’un joueur dans le classement de la période : { rank, total } ou null s’il n’a pas joué
export const weeklyRankOf = (chat, ids, window) => {
  const d = getDb()
  const num = findNum(d, chat, ids)
  if (!num) return null
  const all = weeklyTop(chat, window, 1000)
  const i = all.findIndex((e) => e.num === num)
  return i < 0 ? null : { rank: i + 1, total: all.length }
}

// Statistiques d’un joueur sur une période, au même format que statsOf (+ xpWeek) ; null s’il n’a pas joué
export const periodStatsOf = (chat, ids, window) => {
  const d = getDb()
  const num = findNum(d, chat, ids)
  if (!num) return null
  const rows = d
    .prepare('SELECT * FROM player_games WHERE chat = ? AND num = ? AND ended_at >= ? AND ended_at < ? ORDER BY ended_at, id')
    .all(chat, num, window.start, window.end)
  if (!rows.length) return null
  const base = d.prepare('SELECT * FROM players WHERE chat = ? AND num = ?').get(chat, num)
  const e = { jid: base.jid, name: base.name, played: 0, wins: 0, winsWolf: 0, winsVillage: 0, survived: 0, mayor: 0, streak: base.streak, bestStreak: 0, roles: {}, xp: base.xp, prestige: base.prestige, xpWeek: 0 }
  let run = 0
  for (const r of rows) {
    e.played++
    e.roles[r.role] = (e.roles[r.role] || 0) + 1
    e.survived += r.survived
    e.mayor += r.mayor
    e.xpWeek += r.xp
    if (r.won) {
      e.wins++
      if (r.role === 'loup') e.winsWolf++
      else e.winsVillage++
      run++
      e.bestStreak = Math.max(e.bestStreak, run)
    } else run = 0
  }
  return e
}

// MVP d’une période : n° 1 du classement parmi ceux qui ont joué au moins MVP_MIN_GAMES parties et gagné au moins une fois ; sinon null
export const weeklyMvp = (chat, window) => weeklyTop(chat, window, 1000).find((e) => e.played >= MVP_MIN_GAMES && e.wins > 0) || null

// Groupes où au moins une partie s’est terminée dans la fenêtre
export const chatsWithGames = (window) =>
  getDb()
    .prepare('SELECT DISTINCT chat FROM player_games WHERE ended_at >= ? AND ended_at < ?')
    .all(window.start, window.end)
    .map((r) => r.chat)

// Meilleurs d’un camp, classés par taux de victoire (puis victoires, puis parties). camp : 'loup' | 'village' (tous les autres rôles).
// window = null : depuis le début (déduit des totaux de la table players) • sinon la période, lue dans le journal.
// Retourne des entrées { jid, name, played, wins } où played / wins comptent les parties DANS CE CAMP.
export const roleTop = (chat, camp, { window = null, minGames = 1, n = 10 } = {}) => {
  const d = getDb()
  let list
  if (window) {
    const cond = camp === 'loup' ? "g.role = 'loup'" : "g.role <> 'loup'"
    list = d
      .prepare(
        `SELECT p.jid, p.name, COUNT(*) AS played, SUM(g.won) AS wins
         FROM player_games g JOIN players p ON p.chat = g.chat AND p.num = g.num
         WHERE g.chat = ? AND g.ended_at >= ? AND g.ended_at < ? AND ${cond}
         GROUP BY g.num`
      )
      .all(chat, window.start, window.end)
  } else {
    list = d
      .prepare('SELECT * FROM players WHERE chat = ? AND played > 0')
      .all(chat)
      .map((r) => {
        const wolfGames = JSON.parse(r.roles).loup || 0
        return camp === 'loup' ? { jid: r.jid, name: r.name, played: wolfGames, wins: r.wins_wolf } : { jid: r.jid, name: r.name, played: r.played - wolfGames, wins: r.wins_village }
      })
  }
  return list
    .filter((e) => e.played >= minGames)
    .sort((a, b) => b.wins / b.played - a.wins / a.played || b.wins - a.wins || b.played - a.played)
    .slice(0, n)
    .map((e) => ({ jid: e.jid, name: e.name, played: e.played, wins: e.wins }))
}

// ───────── Prestige ─────────
// Passe prestige : XP remise à 0 (niveau 1), prestige + 1, date conservée (hall des prestiges). Retourne { prestige, at } ou null
// si le joueur est inconnu ou n’a pas atteint PRESTIGE_LEVEL.
export const passPrestige = (chat, ids, at = Date.now()) =>
  transaction((d) => {
    const num = findNum(d, chat, ids)
    const row = num && d.prepare('SELECT * FROM players WHERE chat = ? AND num = ?').get(chat, num)
    if (!row || levelOf(row.xp).level < PRESTIGE_LEVEL) return null
    const prestige = row.prestige + 1
    d.prepare('UPDATE players SET xp = 0, prestige = ?, prestige_at = ? WHERE chat = ? AND num = ?').run(prestige, at, chat, num)
    d.prepare('INSERT INTO prestige_log (chat, num, prestige, at) VALUES (?, ?, ?, ?)').run(chat, num, prestige, at)
    return { prestige, at }
  })

// ───────── Annonces hebdomadaires ─────────
export const weekAnnounced = (chat, weekStartMs) => !!getDb().prepare('SELECT 1 FROM week_announced WHERE chat = ? AND week_start = ?').get(chat, weekStartMs)
export const markWeekAnnounced = (chat, weekStartMs) => {
  getDb().prepare('INSERT OR IGNORE INTO week_announced (chat, week_start) VALUES (?, ?)').run(chat, weekStartMs)
}
