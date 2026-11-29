import './setup.js'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { HEARTBEAT_FILE, startHeartbeat, stopHeartbeat } from '../src/health.js'

const root = path.resolve(import.meta.dirname, '..')
const check = () => spawnSync(process.execPath, [path.join(root, 'healthcheck.js')], { env: { ...process.env, DATA_DIR: process.env.DATA_DIR } }).status

test('healthcheck : « unhealthy » sans signal de vie (bot non connecté)', () => {
  fs.rmSync(HEARTBEAT_FILE, { force: true })
  assert.equal(check(), 1)
})

test('healthcheck : « healthy » tant que le bot signale qu’il est connecté', () => {
  startHeartbeat()
  assert.equal(check(), 0)
  stopHeartbeat()
})

test('healthcheck : « unhealthy » après déconnexion (signal supprimé)', () => {
  startHeartbeat()
  stopHeartbeat()
  assert.ok(!fs.existsSync(HEARTBEAT_FILE))
  assert.equal(check(), 1)
})

test('healthcheck : « unhealthy » si le signal est trop ancien (bot figé)', () => {
  fs.mkdirSync(path.dirname(HEARTBEAT_FILE), { recursive: true })
  fs.writeFileSync(HEARTBEAT_FILE, String(Date.now() - 100_000))
  assert.equal(check(), 1)
  fs.rmSync(HEARTBEAT_FILE, { force: true })
})
