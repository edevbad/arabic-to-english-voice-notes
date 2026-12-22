import { test } from 'node:test'
import assert from 'node:assert/strict'
import { speak, translateReply, translateTranscript } from '../extension/speech.js'
import { wav } from '../extension/translate.js'

const options = { key: 'test', free: true }

test('free plan, key, length and voice checks happen before upload', async () => {
  let requests = 0
  const opts = { ...options, request: () => requests++ }
  await assert.rejects(speak('Hi', 'en', 'troy', { ...opts, free: false }), /Free/)
  await assert.rejects(translateReply('Hi', { ...opts, free: false }), /Free/)
  await assert.rejects(speak('Hi', 'en', 'troy', { ...opts, key: '' }), /key/)
  await assert.rejects(speak('x'.repeat(201), 'en', 'troy', opts), /200/)
  await assert.rejects(speak('Hi', 'en', 'noura', opts), /voice/)
  assert.equal(requests, 0)
})

test('translation returns editable Arabic without requesting speech', async () => {
  const request = async (url, init) => {
    assert.match(url, /chat\/completions$/)
    assert.equal(JSON.parse(init.body).messages[1].content, 'Hello')
    return Response.json({ choices: [{ message: { content: ' مرحبا ' } }] })
  }
  assert.equal(await translateReply('Hello', { ...options, request }), 'مرحبا')
})

test('speech uses the selected language and voice and returns WAV', async () => {
  for (const [lang, voice, model, text] of [['ar', 'noura', 'arabic-saudi', 'هلا'], ['en', 'troy', 'v1-english', 'Hello']]) {
    const request = async (url, init) => {
      assert.match(url, /audio\/speech$/)
      assert.equal(init.headers.Authorization, 'Bearer test')
      assert.deepEqual(JSON.parse(init.body), { model: 'canopylabs/orpheus-' + model, input: text, voice, response_format: 'wav' })
      return new Response(wav([0.3]))
    }
    assert.equal((await speak(text, lang, voice, { ...options, request })).type, 'audio/wav')
  }
})

test('rejects invalid audio and stops on quota errors', async () => {
  for (const [status, message] of [[200, /invalid audio/], [429, /quota/]]) {
    await assert.rejects(speak('Hi', 'en', 'troy', {
      ...options, request: async () => new Response('oops', { status })
    }), message)
  }
})

test('model terms errors link to the requested Groq voice model only', async () => {
  const request = async () => Response.json({ error: {
    code: 'model_terms_required', message: 'Visit https://example.org'
  } }, { status: 400 })
  for (const [lang, voice, model] of [['ar', 'fahad', 'arabic-saudi'], ['en', 'autumn', 'v1-english']]) {
    await assert.rejects(speak('صباح الخير، كيف حالك؟', lang, voice, { ...options, request }), {
      message: /organization admin/,
      termsUrl: 'https://console.groq.com/playground?model=canopylabs%2Forpheus-' + model
    })
  }
})

test('other 400 errors show the provider reason and redact the key', async () => {
  const request = async () => Response.json({ error: { message: 'Invalid voice test' } }, { status: 400 })
  await assert.rejects(speak('Hello', 'en', 'troy', { ...options, request }), {
    message: 'Groq (HTTP 400) Invalid voice [redacted]'
  })
})

test('English translation receives the full refund transcript without the draft', async () => {
  const transcript = 'أريد استرجاع المبلغ. ما عجبتني الأحذية.'
  const english = "I want a refund. I didn't like the shoes."
  const request = async (url, init) => {
    const body = JSON.parse(init.body)
    assert.equal(body.model, 'openai/gpt-oss-120b')
    assert.equal(body.temperature, 0)
    assert.deepEqual(body.messages.slice(1), [{ role: 'user', content: transcript }])
    assert.match(body.messages[0].content, /English/)
    return Response.json({ choices: [{ message: { content: english } }] })
  }
  assert.equal(await translateTranscript(transcript, { key: 'mock', request }), english)
})

test('empty or cancelled transcription never starts a translation request', async () => {
  const opts = { key: 'mock', request: () => assert.fail('Unexpected request') }
  await assert.rejects(translateTranscript(' ', opts), /transcript/)
  await assert.rejects(translateTranscript('أحذية', { ...opts, signal: AbortSignal.abort() }), { name: 'AbortError' })
})
