import pg from 'pg'

export function openDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString?.trim()) throw new Error('Set DATABASE_URL in the server environment.')
  const pool = new pg.Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
    enableChannelBinding: true,
  })
  pool.on('error', () => console.error('An idle PostgreSQL connection was lost.'))
  return pool
}

export async function transaction(db, run) {
  const client = await db.connect()
  let releaseError
  try {
    await client.query('BEGIN')
    const result = await run(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      releaseError = rollbackError
    }
    throw error
  } finally {
    client.release(releaseError)
  }
}
