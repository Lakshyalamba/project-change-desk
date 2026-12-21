import { randomUUID } from 'node:crypto'
import { transaction } from './db.js'

export function createComparisons(db, compareDocuments) {
  return async function runComparison(version) {
    const attempt = randomUUID()
    const now = Date.now()
    const claim = await db.query(`
      UPDATE version_comparisons SET attempt_token = $2, attempt_expires_at = $3
      WHERE version_id = $1 AND status != 'completed'
        AND (attempt_expires_at IS NULL OR attempt_expires_at <= $4)
    `, [version.id, attempt, now + 120000, now])
    if (!claim.rowCount) {
      const { rows: [current] } = await db.query('SELECT status FROM version_comparisons WHERE version_id = $1', [version.id])
      return { status: current?.status === 'completed' ? 'completed' : 'running' }
    }

    // Keep the database connection free while Gemini runs.
    const result = await compareDocuments(version.oldText, version.newText)
    if (result.error) {
      const saved = await db.query(`
        UPDATE version_comparisons
        SET status = 'failed', error = $3, attempt_token = NULL, attempt_expires_at = NULL
        WHERE version_id = $1 AND attempt_token = $2
      `, [version.id, attempt, result.error])
      return saved.rowCount ? { status: 'failed', error: result.error } : { status: 'running' }
    }

    return transaction(db, async (client) => {
      const updated = await client.query(`
        UPDATE version_comparisons
        SET status = 'completed', error = NULL, attempt_token = NULL, attempt_expires_at = NULL
        WHERE version_id = $1 AND attempt_token = $2
      `, [version.id, attempt])
      if (!updated.rowCount) return { status: 'running' }

      const changes = []
      for (const [index, { oldValue, newValue, ...details }] of result.changes.entries()) {
        const { rows: [saved] } = await client.query(`
          INSERT INTO changes (version_id, line_number, old_value, new_value, ai_details)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id
        `, [version.id, index + 1, oldValue, newValue, details])
        changes.push({ id: saved.id, oldValue, newValue, aiDetails: details, status: 'Pending' })
      }
      return { status: 'completed', changes }
    })
  }
}
