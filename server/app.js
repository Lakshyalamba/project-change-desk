import { Buffer } from 'node:buffer'
import { createHash, randomBytes } from 'node:crypto'
import express from 'express'
import { createComparisons } from './comparisons.js'
import { transaction } from './db.js'
import { createGeminiComparison } from './gemini.js'
import { passwordMatches } from './passwords.js'

const sessionName = 'pcd_session'
const sessionLifetime = 8 * 60 * 60 * 1000
const viteOrigins = [
  'http://127.0.0.1:5173', 'http://localhost:5173',
  'http://127.0.0.1:4173', 'http://localhost:4173',
]
const maxFileBytes = 128 * 1024

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex')
}

function sessionHash(req) {
  const token = req.get('Cookie')?.match(/(?:^|;\s*)pcd_session=([a-f0-9]{64})(?:;|$)/)?.[1]
  return token ? tokenHash(token) : null
}

function roleRequired(...roles) {
  return (req, res, next) => {
    if (roles.includes(req.user.role)) return next()
    res.status(403).json({ error: 'Your role cannot perform this action.' })
  }
}

export function createApp(db, {
  compareDocuments = createGeminiComparison(),
  frontendDir,
  productionOrigin,
  port = 3001,
} = {}) {
  const app = express()
  const runComparison = createComparisons(db, compareDocuments)
  const cookieOptions = { httpOnly: true, sameSite: 'strict', path: '/api', secure: Boolean(productionOrigin) }
  const allowedOrigins = new Set(productionOrigin
    ? [productionOrigin]
    : [...viteOrigins, `http://127.0.0.1:${port}`, `http://localhost:${port}`])

  app.disable('x-powered-by')
  app.get('/healthz', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      await db.query('SELECT id FROM organisations LIMIT 1')
      res.json({ status: 'ok' })
    } catch {
      res.status(503).json({ status: 'unavailable' })
    }
  })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const origin = req.get('Origin')
    if (req.method === 'POST' && origin && !allowedOrigins.has(origin)) {
      return res.status(403).json({ error: 'This request origin is not allowed.' })
    }
    next()
  })
  app.use('/api', express.json({ limit: '1mb' }))

  app.post('/api/login', async (req, res) => {
    const { username, password } = req.body ?? {}
    if (typeof username !== 'string' || username.length > 80 ||
        typeof password !== 'string' || password.length === 0 || password.length > 256) {
      return res.status(400).json({ error: 'Enter your username and password.' })
    }

    const { rows: [account] } = await db.query(`
      SELECT id, salt, password_hash AS "passwordHash" FROM users WHERE username = $1
    `, [username.trim().toLowerCase()])
    if (!(await passwordMatches(password, account))) {
      return res.status(401).json({ error: 'Incorrect username or password.' })
    }

    const token = randomBytes(32).toString('hex')
    const now = Date.now()
    await transaction(db, async (client) => {
      await client.query('DELETE FROM sessions WHERE token_hash = $1 OR expires_at <= $2', [sessionHash(req), now])
      await client.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
        [tokenHash(token), account.id, now + sessionLifetime])
    })
    res.cookie(sessionName, token, { ...cookieOptions, maxAge: sessionLifetime }).status(204).end()
  })

  app.use('/api', async (req, res, next) => {
    const token = sessionHash(req)
    if (!token) return res.status(401).json({ error: 'Sign in to continue.' })
    const { rows: [user] } = await db.query(`
      SELECT u.id, u.display_name AS name, u.role, o.id AS organisation, o.name AS "organisationName",
             o.brand_color AS "brandColor"
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      JOIN organisations o ON o.id = u.organisation_id
      WHERE s.token_hash = $1 AND s.expires_at > $2
    `, [token, Date.now()])
    if (!user) return res.status(401).json({ error: 'Sign in to continue.' })
    req.user = user
    next()
  })

  app.post('/api/logout', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [sessionHash(req)])
    res.clearCookie(sessionName, cookieOptions).status(204).end()
  })

  app.get('/api/workspace', async (req, res) => {
    const { name, role, organisation, organisationName, brandColor } = req.user
    const user = { name, role, organisation, organisationName, brandColor }
    const marketing = user.role === 'marketing'
    const { rows: projects } = await db.query(`
      SELECT id, name, code FROM projects WHERE organisation_id = $1 ORDER BY name
    `, [user.organisation])
    const versions = marketing ? [] : (await db.query(`
      SELECT v.id, v.project_id AS project, v.version_number AS number, v.name,
             v.uploaded_at AS "uploadedAt", u.display_name AS uploader,
             CASE WHEN vc.attempt_expires_at > $2 THEN 'running' ELSE vc.status END AS "comparisonStatus",
             vc.error AS "comparisonError"
      FROM document_versions v
      JOIN projects p ON p.id = v.project_id
      JOIN users u ON u.id = v.uploader_id
      LEFT JOIN version_comparisons vc ON vc.version_id = v.id
      WHERE p.organisation_id = $1
      ORDER BY v.id DESC
    `, [user.organisation, Date.now()])).rows
    const { rows: changeRows } = await db.query(`
      SELECT c.id, v.project_id AS project, v.version_number AS version,
             c.line_number AS line, c.old_value AS "oldValue", c.new_value AS "newValue",
             c.status, c.ai_details AS "aiDetails", d.decided_at AS "decidedAt",
             d.reviewer_name AS "reviewerName", d.comment AS comment
      FROM changes c
      JOIN document_versions v ON v.id = c.version_id
      JOIN projects p ON p.id = v.project_id
      LEFT JOIN review_decisions d ON d.id = (
        SELECT id FROM review_decisions WHERE change_id = c.id ORDER BY id DESC LIMIT 1
      )
      WHERE p.organisation_id = $1 AND (NOT $2::boolean OR c.status = 'Approved')
      ORDER BY v.id DESC, c.line_number
    `, [user.organisation, marketing])
    const changes = changeRows.map(({ reviewerName, comment, ...change }) => ({
      ...change,
      review: !marketing && change.decidedAt ? { reviewerName, comment } : null,
    }))
    const { rows: alerts } = await db.query(`
      SELECT a.decision_id AS id, p.name AS "projectName", v.version_number AS version,
             a.department, d.decided_at AS "createdAt",
             c.ai_details ->> 'suggestedAction' AS "suggestedAction"
      FROM department_alerts a
      JOIN review_decisions d ON d.id = a.decision_id
      JOIN changes c ON c.id = d.change_id
      JOIN document_versions v ON v.id = c.version_id
      JOIN projects p ON p.id = v.project_id
      WHERE p.organisation_id = $1 AND (NOT $2::boolean OR a.for_marketing)
        AND c.status = 'Approved' AND d.status = 'Approved'
        AND d.id = (SELECT id FROM review_decisions WHERE change_id = c.id ORDER BY id DESC LIMIT 1)
      ORDER BY a.decision_id DESC
    `, [user.organisation, marketing])
    res.json({ user, projects, versions, changes, alerts })
  })

  app.post('/api/projects/:projectId/versions', roleRequired('designer'), async (req, res) => {
    const { name, text, previousVersion } = req.body ?? {}
    if (typeof name !== 'string' || name.length > 180 || /[\\/]/u.test(name) ||
        [...name].some((character) => character < ' ' || character === '\u007f') ||
        !name.toLowerCase().endsWith('.txt') ||
        typeof text !== 'string' || text.includes('\0') || !text.trim() ||
        Buffer.byteLength(text, 'utf8') > maxFileBytes || text.split(/\r\n|\r|\n/).length > 2000 ||
        !Number.isSafeInteger(previousVersion) || previousVersion < 0) {
      return res.status(400).json({ error: 'Choose a non-empty TXT file up to 128 KiB and 2,000 lines.' })
    }

    const version = await transaction(db, async (client) => {
      // Serialize version numbers for this project, including uploads handled by different instances.
      const { rows: [project] } = await client.query(
        'SELECT id FROM projects WHERE id = $1 AND organisation_id = $2 FOR UPDATE',
        [req.params.projectId, req.user.organisation],
      )
      if (!project) return { missing: true }

      const { rows: [previous] } = await client.query(`
        SELECT version_number AS number, content FROM document_versions
        WHERE project_id = $1 ORDER BY version_number DESC LIMIT 1
      `, [project.id])

      if ((previous?.number ?? 0) !== previousVersion) return null
      const number = previousVersion + 1
      const { rows: [inserted] } = await client.query(`
        INSERT INTO document_versions (project_id, version_number, name, content, uploader_id, uploaded_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id
      `, [project.id, number, name, text, req.user.id, new Date()])

      if (previous) {
        await client.query("INSERT INTO version_comparisons (version_id, status) VALUES ($1, 'pending')", [inserted.id])
      }
      return { id: inserted.id, number, oldText: previous?.content, newText: text }
    })

    if (version === null) return res.status(409).json({ error: 'A newer version was saved. Reload the workspace before uploading.' })
    if (version.missing) return res.status(404).json({ error: 'Project not found.' })
    const comparison = version.oldText === undefined ? null : await runComparison(version)
    res.status(201).json({ version: version.number, comparison })
  })

  app.post('/api/projects/:projectId/versions/:number/compare', roleRequired('designer', 'reviewer'), async (req, res) => {
    const number = Number(req.params.number)
    if (!Number.isInteger(number) || number < 2 || number > 2147483647) {
      return res.status(400).json({ error: 'Choose a version with an earlier version to compare.' })
    }

    const { rows: [version] } = await db.query(`
      SELECT v.id, v.content AS "newText", previous.content AS "oldText", vc.status
      FROM document_versions v
      JOIN projects p ON p.id = v.project_id
      JOIN document_versions previous ON previous.project_id = v.project_id
                                     AND previous.version_number = v.version_number - 1
      JOIN version_comparisons vc ON vc.version_id = v.id
      WHERE v.project_id = $1 AND v.version_number = $2 AND p.organisation_id = $3
    `, [req.params.projectId, number, req.user.organisation])
    if (!version) return res.status(404).json({ error: 'Gemini comparison not found.' })
    if (version.status === 'completed') {
      return res.status(409).json({ error: 'This comparison is already complete.' })
    }

    const comparison = await runComparison(version)
    if (comparison.status === 'running') {
      return res.status(409).json({ error: 'This comparison is already running. Reload the workspace to check its status.' })
    }
    res.json({ comparison })
  })

  app.post('/api/changes/:changeId/decision', roleRequired('reviewer'), async (req, res) => {
    const id = Number(req.params.changeId)
    const { status, comment: rawComment } = req.body ?? {}
    if (!Number.isInteger(id) || id < 1 || id > 2147483647 || !['Approved', 'Rejected'].includes(status)) {
      return res.status(400).json({ error: 'Choose Approve or Reject for a valid change.' })
    }
    const comment = typeof rawComment === 'string' ? rawComment.trim() : ''
    if (!comment || comment.length > 600 || comment.includes('\0')) {
      return res.status(400).json({ error: 'Enter a review comment of 1–600 characters.' })
    }

    const result = await transaction(db, async (client) => {
      const { rows: [change] } = await client.query(`
        SELECT c.status, c.ai_details AS "aiDetails"
        FROM changes c
        JOIN document_versions v ON v.id = c.version_id
        JOIN projects p ON p.id = v.project_id
        WHERE c.id = $1 AND p.organisation_id = $2
        FOR UPDATE OF c
      `, [id, req.user.organisation])
      if (!change) return 'missing'
      if (change.status === status) {
        const { rows: [last] } = await client.query(`
          SELECT reviewer_id, comment FROM review_decisions WHERE change_id = $1 ORDER BY id DESC LIMIT 1
        `, [id])
        return last?.reviewer_id === req.user.id && last.comment === comment ? 'saved' : 'unchanged'
      }

      await client.query('UPDATE changes SET status = $1 WHERE id = $2', [status, id])
      const { rows: [decision] } = await client.query(`
        INSERT INTO review_decisions (change_id, reviewer_id, reviewer_name, status, comment, decided_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id
      `, [id, req.user.id, req.user.name, status, comment, new Date()])

      if (status === 'Approved') {
        const department = change.aiDetails?.affectedDepartment?.trim() || 'General'
        await client.query('INSERT INTO department_alerts (decision_id, department, for_marketing) VALUES ($1, $2, $3)',
          [decision.id, department, /\bmarketing\b/i.test(department)])
      }
      return 'saved'
    })
    if (result === 'missing') return res.status(404).json({ error: 'Change not found.' })
    if (result === 'unchanged') return res.status(409).json({ error: 'The change already has that decision.' })
    res.status(204).end()
  })

  app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found.' }))
  if (frontendDir) app.use(express.static(frontendDir, { dotfiles: 'deny' }))
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.status === 413) return res.status(413).json({ error: 'The request is too large.' })
    if (error.status === 400) return res.status(400).json({ error: 'Send a valid JSON request.' })
    res.status(500).json({ error: 'The server could not complete the request.' })
  })

  return app
}
