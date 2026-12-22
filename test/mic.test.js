import { test } from 'node:test'
import assert from 'node:assert/strict'

test('playback follows live microphone status and stays disabled during other work', async t => {
  const elements = {}
  let receive
  const connection = {
    onMessage: { addListener(fn) { receive = status => fn({ status }) } },
    onDisconnect: { addListener() {} },
    postMessage(message) { assert.equal(message.action, 'check') },
    disconnect() {}
  }
  globalThis.chrome = { runtime: { connectNative: () => connection } }
  globalThis.document = { getElementById(id) {
    return elements[id] ??= { classList: { toggle() {} }, scrollIntoView() {} }
  } }
  const { connectMic, disconnectMic, setMicBusy } = await import('../extension/mic.js')
  t.after(() => {
    disconnectMic()
    delete globalThis.document
    delete globalThis.chrome
  })
  connectMic()
  receive('connected')
  for (const state of ['idle', 'wrongInput', 'multiple', 'other', 'offline']) {
    receive('route:' + state)
    assert.equal(elements.playMic.disabled, true)
    assert.equal(elements.switchMic.hidden, state !== 'wrongInput')
  }
  setMicBusy(true)
  receive('route:ready')
  assert.equal(elements.playMic.disabled, true)
  setMicBusy(false)
  assert.equal(elements.playMic.disabled, false)
  receive('route:idle')
  assert.equal(elements.playMic.disabled, true)
})
