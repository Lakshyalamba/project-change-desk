import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Duplex } from 'node:stream'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { forwardToExpress } from '../api/handler.js'
import { seedAccounts } from './accounts.js'
import { createApp } from './app.js'
import { openDatabase } from './db.js'
import { demoOrganisations } from './demo-organisations.js'
import { createGeminiComparison } from './gemini.js'
import { readProductionOrigin } from './origin.js'
import { schema, seedOrganisations } from './setup.js'

const passwords = Object.fromEntries([
  'ALPHA_DESIGNER_PASSWORD', 'ALPHA_REVIEWER_PASSWORD',
  'ALPHA_MARKETING_PASSWORD', 'BETA_REVIEWER_PASSWORD', 'BETA_DESIGNER_PASSWORD',
].map((key) => [key, randomBytes(24).toString('hex')]))

// Exercise PostgreSQL SQL without Neon credentials, a socket listener, or paid services.
async function openTestDatabase(path) {
  const postgres = new PGlite(path)
  const query = async (sql, parameters) => {
    const result = await postgres.query(sql, parameters)
    return { ...result, rowCount: result.affectedRows ?? result.rows.length }
  }
  const db = {
    query,
    connect: async () => ({ query, release() {} }),
    end: () => postgres.close(),
  }
  await postgres.exec(schema)
  await seedOrganisations(db)
  return db
}

// Send the request through Express and Node's HTTP objects without opening a port.
async function request(app, url, { body, cookie, method = body ? 'POST' : 'GET', origin } = {}) {
  const chunks = []
  const socket = new Duplex({
    read() {},
    write(chunk, encoding, done) {
      chunks.push(chunk)
      done()
    },
  })
  const incoming = new IncomingMessage(socket)
  incoming.url = url
  incoming.method = method
  incoming.httpVersionMajor = 1
  incoming.httpVersionMinor = 1
  const json = body === undefined ? '' : JSON.stringify(body)
  if (json) {
    incoming.headers['content-type'] = 'application/json'
    incoming.headers['content-length'] = Buffer.byteLength(json).toString()
  }
  if (cookie) incoming.headers.cookie = cookie
  if (origin) incoming.headers.origin = origin
  if (json) incoming.push(json)
  incoming.complete = true
  incoming.push(null)

  const outgoing = new ServerResponse(incoming)
  outgoing.assignSocket(socket)
  const finished = once(outgoing, 'finish', { signal: AbortSignal.timeout(3000) })
  app(incoming, outgoing)
  await finished.catch((error) => {
    throw new Error(`${method} ${url} did not finish`, { cause: error })
  })
  const response = Buffer.concat(chunks).toString('utf8')
  const bodyText = response.slice(response.indexOf('\r\n\r\n') + 4)
  const cookieHeader = outgoing.getHeader('set-cookie')
  const contentType = outgoing.getHeader('content-type')
  socket.destroy()
  return {
    status: outgoing.statusCode,
    data: bodyText && contentType?.startsWith('application/json') ? JSON.parse(bodyText) : bodyText || null,
    contentType,
    cookie: Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader,
  }
}

async function login(app, username) {
  const key = username.replaceAll('-', '_').toUpperCase() + '_PASSWORD'
  const response = await request(app, '/api/login', { body: { username, password: passwords[key] } })
  assert.equal(response.status, 204)
  assert.ok(response.cookie?.includes('HttpOnly'))
  assert.ok(response.cookie?.includes('SameSite=Strict'))
  return response.cookie.split(';')[0]
}

function alphaVersions() {
  return [1, 2].map((number) => {
    const name = `alpha-project-a-v${number}.txt`
    const text = readFileSync(new URL(`../sample-data/${name}`, import.meta.url), 'utf8')
    return { name, text, previousVersion: number - 1 }
  })
}

const facadeChange = {
  oldValue: 'limestone',
  newValue: 'terracotta',
  oldEvidence: 'Entrance facade: limestone.',
  newEvidence: 'Entrance facade: terracotta.',
  affectedDepartment: 'Design',
  suggestedAction: 'Update the facade specification.',
  uncertainty: 'None identified.',
}

function geminiResponse(changes = [facadeChange]) {
  return Response.json({
    modelVersion: 'gemini-3.1-pro-preview',
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ changes }) }] } }],
  })
}

function mockComparison(fetcher = async () => geminiResponse()) {
  return createGeminiComparison({
    env: { GEMINI_API_KEY: randomBytes(24).toString('hex'), GEMINI_MODEL: 'gemini-3.1-pro-preview' },
    fetcher,
  })
}

test('production serves the frontend with a public database health check and secure sessions', async () => {
  const frontendDir = mkdtempSync(join(tmpdir(), 'change-desk-frontend-'))
  const db = await openTestDatabase()
  try {
    mkdirSync(join(frontendDir, 'assets'))
    writeFileSync(join(frontendDir, 'index.html'), '<!doctype html><div id="root"></div>')
    writeFileSync(join(frontendDir, 'assets', 'app.js'), 'console.log("Project Change Desk")')
    await seedAccounts(db, passwords)

    const origin = 'https://desk.example.test'
    const app = createApp(db, { frontendDir, productionOrigin: origin, compareDocuments: mockComparison() })
    const page = await request(app, '/')
    assert.equal(page.status, 200)
    assert.match(page.contentType, /^text\/html/)
    assert.match(page.data, /id="root"/)
    const script = await request(app, '/assets/app.js')
    assert.equal(script.status, 200)
    assert.match(script.data, /Project Change Desk/)
    assert.equal((await request(app, '/assets/missing.js')).status, 404)
    assert.equal((await request(app, '/api/workspace')).status, 401)
    assert.deepEqual((await request(app, '/healthz')).data, { status: 'ok' })
    const forwarded = (req, res) => forwardToExpress(app, req, res)
    assert.deepEqual((await request(forwarded, '/api/handler?__pcd_route=%2Fhealthz')).data, { status: 'ok' })

    const body = { username: 'alpha-reviewer', password: passwords.ALPHA_REVIEWER_PASSWORD }
    assert.equal((await request(app, '/api/login', { origin: 'http://localhost:5173', body })).status, 403)

    const loginResponse = await request(forwarded, '/api/handler?__pcd_route=%2Fapi%2Flogin', { origin, body })
    assert.equal(loginResponse.status, 204)
    assert.ok(loginResponse.cookie?.includes('; Secure;'))
    assert.ok(loginResponse.cookie?.includes('; HttpOnly;'))
    const cookie = loginResponse.cookie.split(';')[0]
    const workspace = await request(app, '/api/workspace', { cookie })
    assert.equal(workspace.data.user.organisation, 'alpha')
    const logout = await request(app, '/api/logout', { method: 'POST', origin, cookie })
    assert.equal(logout.status, 204)
    assert.ok(logout.cookie?.includes('; Secure;'))
  } finally {
    await db.end()
    rmSync(frontendDir, { recursive: true, force: true })
  }
})

test('health check returns 503 without database access', async () => {
  const db = await openTestDatabase()
  const app = createApp(db)
  await db.end()
  const response = await request(app, '/healthz')
  assert.equal(response.status, 503)
  assert.deepEqual(response.data, { status: 'unavailable' })
})

test('requires a server database URL and resolves the configured Vercel origins', () => {
  assert.throws(() => openDatabase(''), /DATABASE_URL/)
  assert.equal(readProductionOrigin({
    VERCEL_ENV: 'production',
    VERCEL_PROJECT_PRODUCTION_URL: 'desk.vercel.app',
    VERCEL_URL: 'desk-release.vercel.app',
  }), 'https://desk.vercel.app')
  assert.equal(readProductionOrigin({
    VERCEL_ENV: 'preview', VERCEL_URL: 'desk-preview.vercel.app',
  }), 'https://desk-preview.vercel.app')
  assert.equal(readProductionOrigin({ APP_ORIGIN: 'https://desk.example.test/' }), 'https://desk.example.test')
  assert.throws(() => readProductionOrigin({ APP_ORIGIN: 'http://desk.example.test' }), /public HTTPS origin/)
})

test('workspace and write endpoints enforce sessions, roles, and organisation scope', async () => {
  const db = await openTestDatabase()
  try {
    await seedAccounts(db, passwords)
    const app = createApp(db, { compareDocuments: mockComparison() })
    const uploadUrl = '/api/projects/cedar/versions'
    assert.equal((await request(app, '/api/workspace')).status, 401)
    const reviewer = await login(app, 'alpha-reviewer')
    const designer = await login(app, 'alpha-designer')
    const beta = await login(app, 'beta-reviewer')
    const { rows: [savedPassword] } = await db.query('SELECT password_hash, salt FROM users WHERE username = $1', ['alpha-designer'])
    assert.ok(savedPassword.password_hash !== passwords.ALPHA_DESIGNER_PASSWORD)
    assert.equal(savedPassword.salt.length, 32)

    assert.equal((await request(app, uploadUrl, { cookie: reviewer, body: alphaVersions()[0] })).status, 403)
    assert.equal((await request(app, '/api/projects/maple/versions', { cookie: designer, body: alphaVersions()[0] })).status, 404)
    assert.equal((await request(app, uploadUrl, { cookie: designer, body: alphaVersions()[0], origin: 'http://localhost:9000' })).status, 403)

    for (const body of alphaVersions()) {
      assert.equal((await request(app, uploadUrl, { cookie: designer, body })).status, 201)
    }
    const alphaWorkspace = (await request(app, '/api/workspace', { cookie: reviewer })).data
    const betaWorkspace = (await request(app, '/api/workspace', { cookie: beta })).data
    assert.deepEqual(betaWorkspace.projects.map(({ id }) => id), ['maple'])
    assert.equal(betaWorkspace.versions.length, 0)
    assert.equal(betaWorkspace.changes.length, 0)
    assert.equal((await request(app, `${uploadUrl}/2/compare`, { cookie: beta, method: 'POST' })).status, 404)

    const decisionUrl = `/api/changes/${alphaWorkspace.changes[0].id}/decision`
    const approval = { status: 'Approved', comment: 'Checked the specification.' }
    assert.equal((await request(app, decisionUrl, { cookie: designer, body: approval })).status, 403)
    assert.equal((await request(app, decisionUrl, { cookie: beta, body: approval })).status, 404)
    assert.equal((await request(app, '/api/logout', { cookie: reviewer, method: 'POST' })).status, 204)
    assert.equal((await request(app, decisionUrl, { cookie: reviewer, body: approval })).status, 401)
  } finally {
    await db.end()
  }
})

test('decisions and alerts persist and Marketing sees only approved changes and relevant alerts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'change-desk-test-'))
  const databasePath = join(directory, 'postgres')
  let db = await openTestDatabase(databasePath)
  try {
    await seedAccounts(db, passwords)
    const marketingChange = {
      oldValue: '15 March 2027',
      newValue: '22 March 2027',
      oldEvidence: 'Sales gallery opening: 15 March 2027.',
      newEvidence: 'Sales gallery opening: 22 March 2027.',
      affectedDepartment: 'Sales and Marketing',
      suggestedAction: 'Update the launch announcement.',
      uncertainty: 'None identified.',
    }
    let app = createApp(db, { compareDocuments: mockComparison(async () => geminiResponse([facadeChange, marketingChange])) })
    const designer = await login(app, 'alpha-designer')
    const reviewer = await login(app, 'alpha-reviewer')
    const marketing = await login(app, 'alpha-marketing')
    const uploadUrl = '/api/projects/cedar/versions'
    const [first, second] = alphaVersions()

    assert.equal((await request(app, uploadUrl, { cookie: designer, body: { ...first, name: 'invalid.pdf' } })).status, 400)
    assert.equal((await request(app, uploadUrl, { cookie: designer, body: first })).status, 201)
    const generated = await request(app, uploadUrl, { cookie: designer, body: second })
    assert.equal(generated.status, 201)
    assert.equal(generated.data.comparison.changes[0].status, 'Pending')
    assert.equal(generated.data.comparison.changes[0].aiDetails.oldEvidence, facadeChange.oldEvidence)
    assert.equal((await request(app, uploadUrl, { cookie: designer, body: second })).status, 409)
    assert.deepEqual(
      (await db.query('SELECT content FROM document_versions ORDER BY version_number')).rows.map(({ content }) => content),
      [first.text, second.text],
    )

    const workspace = async (cookie) => (await request(app, '/api/workspace', { cookie })).data
    const before = await workspace(reviewer)
    const pending = before.changes
    assert.equal(pending.length, 2)
    assert.equal(pending[0].status, 'Pending')
    assert.equal(pending[0].oldValue, facadeChange.oldValue)
    assert.equal(pending[0].newValue, facadeChange.newValue)
    assert.equal(pending[0].aiDetails.affectedDepartment, facadeChange.affectedDepartment)
    assert.deepEqual(before.alerts, [])
    assert.deepEqual((await workspace(marketing)).changes, [])
    assert.equal((await request(app, `${uploadUrl}/2/compare`, { cookie: marketing, method: 'POST' })).status, 403)

    const saveDecision = (change, cookie, body) => request(app, `/api/changes/${change.id}/decision`, { cookie, body })
    const approve = { status: 'Approved', comment: '  Checked the updated brief.  ' }
    const reject = { status: 'Rejected', comment: 'Confirm the latest date before publishing.' }
    assert.equal((await saveDecision(pending[0], reviewer, { ...approve, comment: ' ' })).status, 400)
    assert.equal((await saveDecision(pending[0], reviewer, { ...approve, comment: 'x'.repeat(601) })).status, 400)
    assert.equal((await saveDecision(pending[1], reviewer, reject)).status, 204)
    assert.deepEqual((await workspace(reviewer)).alerts, [])
    assert.equal((await saveDecision(pending[0], reviewer, approve)).status, 204)
    const designApproval = await workspace(marketing)
    assert.deepEqual(designApproval.changes.map(({ status }) => status), ['Approved'])
    assert.equal(designApproval.changes[0].review, null)
    assert.deepEqual(designApproval.versions, [])
    assert.deepEqual(designApproval.alerts, [])
    assert.equal((await saveDecision(pending[1], marketing, approve)).status, 403)
    assert.equal((await saveDecision(pending[1], reviewer, approve)).status, 204)
    assert.equal((await saveDecision(pending[1], reviewer, approve)).status, 204)

    await db.end()
    db = await openTestDatabase(databasePath)
    app = createApp(db, { compareDocuments: mockComparison() })
    const reloaded = await workspace(reviewer)
    assert.deepEqual(reloaded.versions.map(({ number }) => number), [2, 1])
    assert.equal(reloaded.changes[0].aiDetails.newEvidence, facadeChange.newEvidence)
    assert.deepEqual(reloaded.changes[0].review, { reviewerName: 'Alpha Reviewer', comment: approve.comment.trim() })
    assert.ok(Number.isFinite(Date.parse(reloaded.changes[0].decidedAt)))
    assert.deepEqual(reloaded.alerts.map(({ department }) => department), ['Sales and Marketing', 'Design'])
    assert.deepEqual((await workspace(marketing)).alerts.map(({ department }) => department), ['Sales and Marketing'])

    assert.equal((await saveDecision(pending[1], reviewer, reject)).status, 204)
    const afterRejection = await workspace(marketing)
    assert.equal(afterRejection.changes.length, 1)
    assert.deepEqual(afterRejection.alerts, [])
    assert.equal((await workspace(reviewer)).changes[1].review.comment, reject.comment)
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM department_alerts')).rows[0].count, 2)
    assert.deepEqual((await db.query('SELECT status FROM review_decisions ORDER BY id')).rows.map(({ status }) => status),
      ['Rejected', 'Approved', 'Approved', 'Rejected'])
  } finally {
    await db.end()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('invalid Gemini results leave both versions saved and a cross-instance retry writes changes once', async () => {
  const db = await openTestDatabase()
  try {
    await seedAccounts(db, passwords)
    const [first, second] = alphaVersions()
    let providerCalls = 0
    const retryStarted = Promise.withResolvers()
    const finishRetry = Promise.withResolvers()
    const compareDocuments = mockComparison(async (url, options) => {
      providerCalls += 1
      const requestBody = JSON.parse(options.body)
      assert.deepEqual(JSON.parse(requestBody.contents[0].parts[0].text), { oldText: first.text, newText: second.text })
      if (providerCalls === 1) return geminiResponse([{ ...facadeChange, newEvidence: 'Invented quote.' }])
      retryStarted.resolve()
      await finishRetry.promise
      return geminiResponse()
    })
    const app = createApp(db, { compareDocuments })
    const designer = await login(app, 'alpha-designer')
    const reviewer = await login(app, 'alpha-reviewer')
    const uploadUrl = '/api/projects/cedar/versions'

    await request(app, uploadUrl, { cookie: designer, body: first })
    assert.equal(providerCalls, 0)
    const upload = await request(app, uploadUrl, { cookie: designer, body: second })
    assert.equal(upload.status, 201)
    assert.equal(upload.data.comparison.status, 'failed')
    assert.equal(providerCalls, 1)
    const readWorkspace = async () => (await request(app, '/api/workspace', { cookie: reviewer })).data
    const failed = await readWorkspace()
    assert.deepEqual(failed.versions.map(({ number }) => number), [2, 1])
    assert.equal(failed.versions[0].comparisonStatus, 'failed')
    assert.equal(failed.changes.length, 0)

    const retryUrl = `${uploadUrl}/2/compare`
    const retryResponse = request(app, retryUrl, { cookie: reviewer, method: 'POST' })
    await Promise.race([retryStarted.promise, retryResponse])
    const secondInstance = createApp(db, { compareDocuments })
    try {
      const running = (await request(secondInstance, '/api/workspace', { cookie: reviewer })).data
      assert.equal(running.versions[0].comparisonStatus, 'running')
      assert.equal((await request(secondInstance, retryUrl, { cookie: reviewer, method: 'POST' })).status, 409)
    } finally {
      finishRetry.resolve()
    }
    const retry = await retryResponse
    assert.equal(retry.status, 200)
    assert.equal(retry.data.comparison.status, 'completed')
    assert.equal(providerCalls, 2)
    assert.equal((await request(app, retryUrl, { cookie: reviewer, method: 'POST' })).status, 409)
    assert.equal(providerCalls, 2)
    const completed = await readWorkspace()
    assert.equal(completed.versions[0].comparisonStatus, 'completed')
    assert.equal(completed.versions[0].comparisonError, null)
    assert.equal(completed.changes.length, 1)
    assert.equal(completed.changes[0].status, 'Pending')
  } finally {
    await db.end()
  }
})

test('Beta onboarding uses the shared setup and keeps branding and workflow isolated', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'change-desk-beta-'))
  const databasePath = join(directory, 'postgres')
  let db = await openTestDatabase(databasePath)
  try {
    const beta = demoOrganisations.find(({ id }) => id === 'beta')
    const betaDesigner = { username: 'beta-designer', name: 'Beta Designer', role: 'designer', passwordKey: 'BETA_DESIGNER_PASSWORD' }
    await seedAccounts(db, passwords, [...demoOrganisations, { id: beta.id, accounts: [betaDesigner] }])
    await db.query('UPDATE organisations SET name = $1, brand_color = $2 WHERE id = $3', ['Beta Projects', '#19675f', beta.id])
    await db.end()
    db = await openTestDatabase(databasePath)
    await seedAccounts(db, passwords)

    const name = 'beta-project-b-v1.txt'
    const text = readFileSync(new URL(`../sample-data/${name}`, import.meta.url), 'utf8')
    const areaChange = {
      oldValue: '800 sqm', newValue: '850 sqm',
      oldEvidence: 'Clubhouse area: 800 sqm.', newEvidence: 'Clubhouse area: 850 sqm.',
      affectedDepartment: 'Marketing', suggestedAction: 'Update the brochure.', uncertainty: 'None identified.',
    }
    const app = createApp(db, { compareDocuments: mockComparison(async () => geminiResponse([areaChange])) })
    const designer = await login(app, 'beta-designer')
    const reviewer = await login(app, 'beta-reviewer')
    const alphaMarketing = await login(app, 'alpha-marketing')
    const uploadUrl = '/api/projects/maple/versions'
    assert.equal((await request(app, uploadUrl, { cookie: designer, body: { name, text, previousVersion: 0 } })).status, 201)
    assert.equal((await request(app, uploadUrl, {
      cookie: designer,
      body: { name: 'beta-test-v2.txt', text: text.replace('800 sqm', '850 sqm'), previousVersion: 1 },
    })).status, 201)

    const workspace = async (cookie) => (await request(app, '/api/workspace', { cookie })).data
    const pending = await workspace(reviewer)
    assert.equal(pending.user.brandColor, '#19675f')
    assert.equal(pending.user.organisationName, 'Beta Projects')
    assert.deepEqual(pending.projects.map(({ name }) => name), ['Maple Court'])
    assert.deepEqual(pending.alerts, [])
    const approved = await request(app, `/api/changes/${pending.changes[0].id}/decision`, {
      cookie: reviewer, body: { status: 'Approved', comment: 'Verified the clubhouse area.' },
    })
    assert.equal(approved.status, 204)
    const betaWorkspace = await workspace(reviewer)
    assert.equal(betaWorkspace.changes[0].review.reviewerName, 'Beta Reviewer')
    assert.deepEqual(betaWorkspace.alerts.map(({ projectName }) => projectName), ['Maple Court'])
    const alphaWorkspace = await workspace(alphaMarketing)
    assert.equal(alphaWorkspace.user.brandColor, '#3159ad')
    assert.deepEqual(alphaWorkspace.changes, [])
    assert.deepEqual(alphaWorkspace.alerts, [])
  } finally {
    await db.end()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('reopening and seeding PostgreSQL preserves existing rule-based changes and decisions', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'change-desk-migration-'))
  const databasePath = join(directory, 'postgres')
  let db = await openTestDatabase(databasePath)
  try {
    await seedAccounts(db, passwords)
    const [first, second] = alphaVersions()
    const { rows: [uploader] } = await db.query("SELECT id FROM users WHERE username = 'alpha-designer'")
    const { rows: [reviewer] } = await db.query("SELECT id FROM users WHERE username = 'alpha-reviewer'")
    const upload = (number, { name, text }, timestamp) => db.query(`
      INSERT INTO document_versions (project_id, version_number, name, content, uploader_id, uploaded_at)
      VALUES ('cedar', $1, $2, $3, $4, $5)
      RETURNING id
    `, [number, name, text, uploader.id, timestamp])
    const timestamp = new Date().toISOString()
    await upload(1, first, timestamp)
    const { rows: [version] } = await upload(2, second, timestamp)
    const { rows: [change] } = await db.query(`
      INSERT INTO changes (version_id, line_number, old_value, new_value, status)
      VALUES ($1, 1, $2, $3, 'Approved')
      RETURNING id
    `, [version.id, first.text.trim(), second.text.trim()])
    await db.query(`
      INSERT INTO review_decisions (change_id, reviewer_id, reviewer_name, status, decided_at)
      VALUES ($1, $2, 'Alpha Reviewer', 'Approved', $3)
    `, [change.id, reviewer.id, timestamp])

    await db.end()
    db = await openTestDatabase(databasePath)
    await seedAccounts(db, passwords)
    const app = createApp(db, { compareDocuments: mockComparison() })
    const cookie = await login(app, 'alpha-reviewer')
    const workspace = (await request(app, '/api/workspace', { cookie })).data
    assert.equal(workspace.versions[0].comparisonStatus, null)
    assert.equal(workspace.changes[0].aiDetails, null)
    assert.equal(workspace.changes[0].status, 'Approved')
    assert.equal(workspace.changes[0].decidedAt, timestamp)
    assert.deepEqual(workspace.changes[0].review, { reviewerName: 'Alpha Reviewer', comment: null })
    assert.equal(workspace.user.brandColor, '#3159ad')
    assert.deepEqual(workspace.alerts, [])
  } finally {
    await db.end()
    rmSync(directory, { recursive: true, force: true })
  }
})
