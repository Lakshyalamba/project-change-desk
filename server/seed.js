import { seedAccounts } from './accounts.js'
import { openDatabase, transaction } from './db.js'
import { schema, seedOrganisations } from './setup.js'

const db = openDatabase(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL)
try {
  await transaction(db, (client) => client.query(schema))
  await seedOrganisations(db)
  await seedAccounts(db, process.env)
  console.log('PostgreSQL schema and assessment accounts are ready.')
} catch (error) {
  const message = error.message.startsWith('Set a 12–256') ? error.message : 'Could not prepare PostgreSQL. Check the connection and database permissions.'
  console.error(message)
  process.exitCode = 1
} finally {
  await db.end()
}
