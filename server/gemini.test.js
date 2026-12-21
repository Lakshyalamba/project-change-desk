import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { createGeminiComparison } from './gemini.js'

const model = 'gemini-3.1-pro-preview'
const env = { GEMINI_API_KEY: randomBytes(24).toString('hex'), GEMINI_MODEL: model }

test('sends a structured request to the configured Pro endpoint with a header-only key', async () => {
  const oldText = 'Facade: limestone.'
  const newText = 'Facade: terracotta.'
  const compare = createGeminiComparison({ env, fetcher: async (url, options) => {
    assert.equal(url, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`)
    assert.ok(options.headers['x-goog-api-key'] === env.GEMINI_API_KEY)
    assert.equal(options.redirect, 'error')
    const request = JSON.parse(options.body)
    assert.ok(!options.body.includes(env.GEMINI_API_KEY))
    assert.equal(request.generationConfig.responseMimeType, 'application/json')
    assert.ok(request.generationConfig.responseJsonSchema.properties.changes.items.required.includes('uncertainty'))
    assert.deepEqual(JSON.parse(request.contents[0].parts[0].text), { oldText, newText })
    return Response.json({
      modelVersion: model,
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"changes":[]}' }] } }],
    })
  } })

  assert.deepEqual(await compare(oldText, newText), { changes: [] })
})

test('missing configuration and unsupported models never call Gemini', async () => {
  let calls = 0
  const fetcher = async () => { calls += 1 }
  for (const config of [{ GEMINI_MODEL: model }, { ...env, GEMINI_MODEL: 'gemini-2.5-pro' }, { GEMINI_API_KEY: env.GEMINI_API_KEY }]) {
    const compare = createGeminiComparison({ env: config, fetcher })
    assert.match((await compare('old', 'new')).error, /GEMINI_MODEL/)
  }
  assert.equal(calls, 0)
})

test('malformed, incomplete and substituted Gemini responses are rejected', async () => {
  const cases = [
    ['not JSON', 'STOP', model, /invalid comparison/],
    ['{"changes":[{}]}', 'STOP', model, /invalid comparison/],
    ['{"changes":[]}', 'MAX_TOKENS', model, /complete comparison/],
    ['{"changes":[]}', 'STOP', 'gemini-3.8-flash', /different model/],
  ]

  for (const [text, finishReason, modelVersion, message] of cases) {
    const compare = createGeminiComparison({ env, fetcher: async () => Response.json({
      modelVersion,
      candidates: [{ finishReason, content: { parts: [{ text }] } }],
    }) })
    assert.match((await compare('old', 'new')).error, message)
  }
})

test('times out without an automatic retry or model fallback', async () => {
  let calls = 0
  const compare = createGeminiComparison({
    env,
    timeoutMs: 5,
    fetcher: async (url, { signal }) => {
      calls += 1
      await setTimeout(1000, null, { signal })
    },
  })

  assert.match((await compare('old', 'new')).error, /timed out/)
  assert.equal(calls, 1)
})
