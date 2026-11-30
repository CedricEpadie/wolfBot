import './setup.js'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'

// Une base créée par une ANCIENNE version (schéma v1) doit migrer vers la version courante sans perdre de données.
test('migration d’une base v1 : données conservées, nouvelles tables créées', async () => {
  fs.mkdirSync(process.env.DATA_DIR, { recursive: true })
  const old = new DatabaseSync(path.join(process.env.DATA_DIR, 'wolfbot.db'))
  old.exec(`
    CREATE TABLE players (chat TEXT NOT NULL, num TEXT NOT NULL, jid TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', played INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0, wins_wolf INTEGER NOT NULL DEFAULT 0, wins_village INTEGER NOT NULL DEFAULT 0, survived INTEGER NOT NULL DEFAULT 0,
      mayor INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0, best_streak INTEGER NOT NULL DEFAULT 0, roles TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (chat, num));
    CREATE TABLE player_ids (chat TEXT NOT NULL, id TEXT NOT NULL, num TEXT NOT NULL, PRIMARY KEY (chat, id));
    CREATE TABLE game_history (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, ended_at INTEGER NOT NULL, winner TEXT NOT NULL, players INTEGER NOT NULL, nights INTEGER NOT NULL);
    CREATE TABLE saved_games (key TEXT PRIMARY KEY, resume_at TEXT NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE wolf_groups (jid TEXT PRIMARY KEY);
    PRAGMA user_version = 1;
  `)
  old.prepare('INSERT INTO players (chat, num, jid, name, played, wins) VALUES (?, ?, ?, ?, ?, ?)').run('g@g.us', '1', '1@s.whatsapp.net', 'Ancien', 5, 3)
  old.close()

  const { getDb } = await import('../src/persistence/db.js')
  const db = getDb()
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 6)
  assert.equal(db.prepare('SELECT wins FROM players').get().wins, 3, 'données existantes conservées')
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'role_history'").get(), 'table role_history créée')
  // Migration 4 : XP reconstituée depuis les totaux (5 parties, 3 victoires : 5×20 + 3×25 = 175)
  assert.equal(db.prepare('SELECT xp FROM players').get().xp, 175, 'XP des joueurs existants reconstituée')
  assert.equal(db.prepare('SELECT prestige FROM players').get().prestige, 0)
  // Migration 5 : surnom et messages (NULL = parties d'avant, donnée inconnue)
  assert.equal(db.prepare('SELECT style FROM players').get().style, null)
  assert.ok(db.prepare("SELECT name FROM pragma_table_info('player_games') WHERE name = 'messages'").get(), 'colonne messages ajoutée')
  for (const t of ['prestige_log', 'week_announced']) assert.ok(db.prepare('SELECT name FROM sqlite_master WHERE name = ?').get(t), `table ${t} créée`)
  for (const t of ['player_games', 'vote_log']) assert.ok(db.prepare('SELECT name FROM sqlite_master WHERE name = ?').get(t), `table ${t} créée`)
})
