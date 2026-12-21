import { demoOrganisations } from './demo-organisations.js'
import { hashPassword } from './passwords.js'
import { transaction } from './db.js'

export async function seedAccounts(db, environment, organisations = demoOrganisations) {
  const { rows } = await db.query('SELECT username FROM users')
  const existing = new Set(rows.map(({ username }) => username))
  const newAccounts = organisations.flatMap(({ accounts, id }) =>
    accounts.map((account) => ({ ...account, organisation: id })),
  ).filter(({ username }) => !existing.has(username))
  const invalid = newAccounts.filter(({ passwordKey }) => {
    const password = environment[passwordKey]
    return typeof password !== 'string' || password.length < 12 || password.length > 256
  })
  if (invalid.length) {
    throw new Error('Set a 12–256 character password for each missing account: ' + invalid.map(({ passwordKey }) => passwordKey).join(', '))
  }

  // Hash before borrowing a connection for the inserts.
  const accountRows = []
  for (const { username, name, organisation, role, passwordKey } of newAccounts) {
    const { salt, hash } = await hashPassword(environment[passwordKey])
    accountRows.push([username, name, organisation, role, salt, hash])
  }

  await transaction(db, async (client) => {
    for (const row of accountRows) {
      await client.query(`
        INSERT INTO users (username, display_name, organisation_id, role, salt, password_hash)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (username) DO NOTHING
      `, row)
    }
  })
}
