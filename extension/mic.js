import { decode } from './audio.js'
import { wav } from './translate.js'

const $ = id => document.getElementById(id)
let port, finish, poll, route, checking = false, preparing = false, panelBusy = false
const settings = (navigator.brave ? 'brave' : 'chrome') + '://settings/content/microphone'
const routes = {
  idle: 'Waiting for recording. Start a voice note with the microphone in WhatsApp.',
  wrongInput: 'The browser is using another input. Mute your physical mic. Switch only if WhatsApp is the only recording tab. Switching cannot remove sound already recorded.',
  multiple: 'More than one recording input is active. Close other recorders.',
  other: 'A different app is using Voice Notes Mic. Close it before recording.',
  offline: 'Voice Notes Mic disconnected. Reconnect it before recording.',
  ready: 'Browser recording detected on Voice Notes Mic. Check the chat before playing.'
}

export function setMicBusy(busy) {
  panelBusy = busy
  $('switchMic').disabled = busy || preparing
  $('playMic').disabled = busy || !micReady()
}

function micReady() {
  return !!port && route === 'ready' && !finish && !preparing
}

$('micSettings').onclick = async () => {
  try { await chrome.tabs.create({ url: 'chrome://settings/content/microphone' }) }
  catch { status('Open ' + settings + ' and select Voice Notes Mic.', true) }
}

$('switchMic').onclick = async () => {
  if (route !== 'wrongInput' || panelBusy || preparing || !port) return
  const connection = port
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (port !== connection || route !== 'wrongInput') return
    if (!tab?.url?.startsWith('https://web.whatsapp.com/')) {
      return status('Open WhatsApp Web and click the extension icon there first.', true)
    }
    preparing = true
    $('switchMic').disabled = true
    status('Switching this browser recording…')
    connection.postMessage({ action: 'switch' })
  } catch (error) {
    preparing = false
    $('switchMic').disabled = panelBusy
    status(error.message, true)
  }
}

function updateRoute(next) {
  if (next === route) return
  route = next
  $('switchMic').hidden = next !== 'wrongInput'
  $('micRoute').textContent = routes[next] || 'Checking the microphone…'
  $('micRoute').className = next === 'ready' ? 'ready' : ['idle', 'checking'].includes(next) ? '' : 'error'
  $('playMic').disabled = !micReady() || panelBusy
  if (next === 'ready' || next === 'idle') $('micStatus').textContent = ''
}

function checkRoute() {
  if (!port || checking || finish || preparing || document.hidden || $('preview').hidden || $('reply').hidden) return
  checking = true
  port.postMessage({ action: 'check' })
}

const messages = {
  busy: 'Another Voice Notes Mic is active. Disconnect it first.',
  offline: 'Could not connect to PipeWire. Check the helper and reconnect.',
  idle: routes.idle,
  wrongInput: routes.wrongInput,
  multiple: 'Multiple apps are listening. Stop recording in other apps before playing.',
  other: 'A different app is listening. Close it and check the browser’s microphone settings.',
  invalid: 'The reply could not be played. Try a shorter reply.',
  interrupted: 'The capture stopped early. Discard this recording and retry.',
  playing: 'Playing into Voice Notes Mic…',
  done: 'Pause in WhatsApp now. Preview the entire recording before sending.'
}

function status(message, error = false) {
  $('micStatus').textContent = message
  $('micStatus').classList.toggle('error', error)
  $('micStatus').scrollIntoView({ block: 'nearest' })
}

export function disconnectMic() {
  const old = port
  port = null
  clearInterval(poll)
  route = undefined
  preparing = false
  $('switchMic').hidden = true
  $('switchMic').disabled = panelBusy
  checking = false
  $('playMic').disabled = true
  $('micSettings').hidden = $('micRoute').hidden = true
  old?.disconnect()
  finish?.()
  $('connectMic').hidden = false
  $('disconnectMic').hidden = $('playMic').hidden = true
  $('micHelp').textContent = 'Ubuntu · Uses the local PipeWire helper in this browser.'
  status('Disconnected. Check your microphone selection before recording again.')
}

export function connectMic() {
  if (port) return
  $('connectMic').hidden = true
  status('Connecting…')
  const connection = chrome.runtime.connectNative('local.voice_notes.microphone')
  port = connection
  let connected = false, failed = false
  connection.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError?.message
    if (port !== connection) return
    disconnectMic()
    if (failed) return status(messages[failed], true)
    const browser = navigator.brave ? 'brave' : 'chrome'
    status(connected ? 'Microphone disconnected. Discard any incomplete recording.' :
      (error || 'Helper unavailable.') + ' Run python3 voice-mic.py --install ' + browser + ' in the project folder.', true)
  })
  connection.onMessage.addListener(({ status: state }) => {
    if (connection !== port) return
    if (state === 'connected') {
      connected = true
      $('disconnectMic').hidden = $('playMic').hidden = false
      $('micSettings').hidden = $('micRoute').hidden = false
      $('micHelp').textContent = 'Select Voice Notes Mic instead of Default in ' + settings + '. Mute your physical mic. Return to WhatsApp and start recording before playing the reply.'
      $('micStatus').textContent = ''
      updateRoute('checking')
      poll = setInterval(checkRoute, 750)
      checkRoute()
      return
    }
    if (state.startsWith('switch:')) {
      preparing = false
      $('switchMic').disabled = panelBusy
      const result = state.slice(7)
      if (result === 'switchFailed') {
        status('Could not move the recording. Discard it and select Voice Notes Mic in microphone settings.', true)
      } else {
        updateRoute(result)
        status(result === 'ready' ? 'Input switched. Play the reply and check the beginning before sending.' : routes[result], result !== 'ready')
      }
      return
    }
    if (state.startsWith('route:')) {
      checking = false
      if (!finish && !preparing) updateRoute(state.slice(6))
      return
    }
    if (['busy', 'offline', 'invalid'].includes(state)) failed = state
    if (state !== 'playing') {
      finish?.()
      if (routes[state]) updateRoute(state)
    }
    status(messages[state] || 'Unexpected microphone error.', !['playing', 'done'].includes(state))
  })
}

export async function playMic(audio) {
  if (!micReady()) return
  preparing = true
  const connection = port
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.url?.startsWith('https://web.whatsapp.com/')) {
      return status('Click the extension icon on your WhatsApp Web tab first.', true)
    }
    const pcm = wav(await decode(audio)).slice(44)
    const reader = new FileReader()
    const data = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(pcm)
    })
    if (!connection || port !== connection) return
    await new Promise(resolve => {
      finish = () => { finish = null; resolve() }
      connection.postMessage({ action: 'play', pcm: data })
    })
  } catch (error) {
    finish?.()
    status(error.message, true)
  } finally {
    preparing = false
    checkRoute()
  }
}
