import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { openDatabase } from './db.js'
import { readProductionOrigin } from './origin.js'

const production = process.env.NODE_ENV === 'production'
const productionOrigin = production ? readProductionOrigin() : undefined
const frontendDir = production || process.argv.includes('--serve-build')
  ? fileURLToPath(new URL('../dist', import.meta.url))
  : undefined
if (frontendDir && !existsSync(join(frontendDir, 'index.html'))) {
  throw new Error('Run npm run build before starting the production frontend.')
}

const port = Number(process.env.PORT ?? 3001)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Set PORT to a number from 1 to 65535.')
}

const host = production ? '0.0.0.0' : '127.0.0.1'
const db = openDatabase()
const server = createApp(db, { frontendDir, productionOrigin, port }).listen(port, host, (error) => {
  if (error) {
    console.error(`Could not bind Project Change Desk to ${host}:${port} (${error.code}).`)
    void db.end()
    process.exitCode = 1
    return
  }
  console.log(`Project Change Desk is listening on ${host}:${port}`)
})

process.once('SIGTERM', () => server.close(() => { void db.end() }))
