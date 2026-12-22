import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wav, transcribeArabic } from '../extension/translate.js'
import { trim, rate, limit, decode } from '../extension/audio.js'

test('keeps a quarter second around speech and preserves quiet gaps', () => {
  const samples = new Float32Array(rate * 4)
  samples[rate] = -0.5
  samples[3 * rate - 1] = 0.1
  assert.deepEqual(trim(samples), samples.slice(rate * .75, rate * 3.25))
})

test('rejects silence, isolated clicks and oversized inputs', async () => {
  const silent = new Float32Array(rate)
  assert.throws(() => trim(silent), /No clear audio/)
  silent[100] = 1
  assert.throws(() => trim(silent), /No clear audio/)
  assert.throws(() => trim(new Float32Array(rate * (limit + 2)).fill(.2)), /5 minutes/)
  await assert.rejects(decode({ size: 33 * 1024 * 1024 }), /32 MB/)
})

test('encodes mono 16 kHz PCM with clipping', async () => {
  const bytes = new DataView(await wav(new Float32Array([-2, 0, 2])).arrayBuffer())
  assert.equal(bytes.getUint32(24, true), 16000)
  assert.equal(bytes.getUint32(40, true), 6)
  assert.equal(bytes.getInt16(44, true), -32768)
  assert.equal(bytes.getInt16(48, true), 32767)
})

test('posts only the formatted recording to Groq with a user key', async () => {
  const { signal } = new AbortController()
  let sent
  const answer = await transcribeArabic(new Float32Array(rate), ' example ', signal, async (url, options) => {
    sent = { url, ...options }
    return Response.json({ text: ' أريد استرجاع المبلغ. ما عجبتني الأحذية. ' })
  })
  assert.equal(answer, 'أريد استرجاع المبلغ. ما عجبتني الأحذية.')
  assert.equal(sent.body.get('language'), 'ar')
  assert.equal(sent.body.get('temperature'), '0')
  assert.equal(sent.body.has('prompt'), false)
  assert.equal(sent.url, 'https://api.groq.com/openai/v1/audio/transcriptions')
  assert.equal(sent.headers.Authorization, 'Bearer example')
  assert.equal(sent.body.get('model'), 'whisper-large-v3')
  assert.equal(sent.body.get('file').name, 'voice-note.wav')
  assert.equal(sent.body.get('file').size, 44 + rate * 2)
  assert.equal(sent.signal, signal)
  assert.equal(sent.redirect, 'error')
})

test('handles missing credentials, rejection, limits and empty results', async () => {
  const { signal } = new AbortController()
  let calls = 0
  const translate = (key, status) => transcribeArabic(new Float32Array(rate), key, signal, async () => {
    calls++
    return Response.json({}, { status })
  })
  await assert.rejects(translate('', 200), /Enter your Groq/)
  assert.equal(calls, 0)
  await assert.rejects(translate('example', 401), /rejected/)
  await assert.rejects(translate('example', 429), /limit/)
  await assert.rejects(translate('example', 200), /No transcript/)
})
