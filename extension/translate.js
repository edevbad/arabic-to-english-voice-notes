import { rate } from './audio.js'

// Send only mono PCM, without the original filename or metadata.
export function wav(samples) {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  function tag(offset, value) {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  tag(0, 'RIFF')
  view.setUint32(4, buffer.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((value, i) => {
    const pcm = Math.max(-32768, Math.min(32767, Math.round(value * 32768)))
    view.setInt16(44 + i * 2, pcm, true)
  })
  return new Blob([buffer], { type: 'audio/wav' })
}

export async function transcribeArabic(samples, key, signal, request = fetch) {
  if (!key?.trim()) throw Error('Enter your Groq API key first.')
  const body = new FormData()
  body.append('model', 'whisper-large-v3')
  body.append('response_format', 'json')
  body.append('language', 'ar')
  body.append('temperature', '0')
  body.append('file', wav(samples), 'voice-note.wav')
  let response
  try {
    response = await request('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key.trim() },
      body, signal, redirect: 'error', credentials: 'omit'
    })
  } catch {
    if (signal.aborted) throw signal.reason
    throw Error('Could not reach Groq. Check your connection and try again.')
  }
  if (!response.ok) {
    const errors = {
      401: 'Groq rejected your API key. Replace it and try again.',
      403: 'Check your Groq account and model permissions.',
      413: 'This note is too large for Groq. Try a shorter recording.',
      429: 'Groq usage limit reached. Wait or check your account limits.'
    }
    throw Error(errors[response.status] || 'Groq could not transcribe this note (HTTP ' + response.status + ').')
  }
  const result = await response.json().catch(() => null)
  if (typeof result?.text !== 'string' || !result.text.trim()) throw Error('No transcript returned. Try a clearer recording.')
  if (!/\p{Script=Arabic}/u.test(result.text)) throw Error('No Arabic recognized. Check the recording and try again.')
  return result.text.trim()
}
