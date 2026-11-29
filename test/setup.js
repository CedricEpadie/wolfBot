// À importer EN PREMIER dans chaque fichier de test : base de données et dossiers jetables, aucune écriture dans le dépôt.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfbot-test-'))
process.env.DATA_DIR = path.join(dir, 'data')
process.env.AUTH_DIR = path.join(dir, 'auth')
process.env.ROLE_DELIVERY = 'photo'
process.env.NODE_ENV = 'test'
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }))
