import './reply.js'
import { decode, limit } from './audio.js'

import { translateAudio } from './translate.js'

const $ = id => document.getElementById(id)
const listen = $('listen')
let request, stopCapture, busy = false, hasKey = false

function updateKey(key) {
  hasKey = Boolean(key)
  $('key').value = ''
  $('keyTitle').textContent = hasKey ? 'Groq API key · Saved for session' : 'Set up Groq'
  $('save').textContent = hasKey ? 'Replace key' : 'Save key'
  $('remove').hidden = !hasKey
  $('settings').open = !hasKey
  if (!busy) setBusy(false)
}

chrome.storage.session.onChanged.addListener(changes => {
  if (changes.groqKey) updateKey(changes.groqKey.newValue)
})
$('keyForm').onsubmit = async event => {
  event.preventDefault()
  const key = $('key').value.trim()
  if (!key || /\s/.test(key)) return message('Enter a valid Groq API key.', true)
  try {
    await chrome.storage.session.set({ groqKey: key })
    updateKey(key)
    message('')
  } catch { message('Could not save your key.', true) }
}
$('remove').onclick = async () => {
  await chrome.storage.session.remove('groqKey')
  message('Key removed.')
}
updateKey((await chrome.storage.session.get('groqKey')).groqKey)


function message(text, error = false) {
  $('status').textContent = text
  $('status').classList.toggle('error', error)
}
function setBusy(value) {
  busy = value
  document.body.classList.toggle('busy', value)
  $('outgoing').disabled = value
  listen.disabled = $('file').disabled = value || !hasKey
  $('key').disabled = $('save').disabled = $('remove').disabled = value
  if (!value) {
    $('cancel').hidden = true
    $('hint').hidden = false
    listen.textContent = 'Start listening'
  }
}
function fail(error) {
  message(error.message, true)
  setBusy(false)
}
function clearResult() {
  $('english').textContent = ''
  $('result').hidden = true
  $('copy').textContent = 'Copy translation'
  message('')
}
async function translate(blob) {
  setBusy(true)
  clearResult()
  $('hint').hidden = true
  listen.textContent = 'Translating…'
  message('Reading audio…')
  request = new AbortController()
  $('cancel').hidden = false
  const timer = setTimeout(() => request.abort('timeout'), 120000)
  try {
    const samples = await decode(blob)
    const { groqKey } = await chrome.storage.session.get('groqKey')
    request.signal.throwIfAborted()
    message('Translating with Groq…')
    const text = await translateAudio(samples, groqKey, request.signal)
    request.signal.throwIfAborted()
    $('english').textContent = text
    $('result').hidden = false
    message('')
    $('result').scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (request.signal.reason === 'timeout') message('Groq took too long. Please try again.', true)
    else if (request.signal.aborted) message('Cancelled. Audio already sent cannot be recalled.')
    else message(error.message, true)
  } finally {
    clearTimeout(timer)
    request = null
    setBusy(false)
  }
}

async function start() {
  setBusy(true)
  message('Connecting to WhatsApp Web…')
  let stream, context, interval
  let tabId
  function onNavigation(id, change) {
    if (id === tabId && change.status === 'loading') stopCapture?.(true)
  }
  const release = () => {
    clearInterval(interval)
    chrome.tabs.onUpdated.removeListener(onNavigation)
    stream?.getTracks().forEach(track => track.stop())
    context?.close()
    stopCapture = null
    document.body.classList.remove('live')
    $('cancel').hidden = true
    listen.textContent = 'Start listening'
    $('timer').textContent = '00:00'
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.url?.startsWith('https://web.whatsapp.com/')) {
      throw Error('Open web.whatsapp.com and click the extension icon on that tab to grant access.')
    }
    const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id })
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id } }
    })
    // Chrome redirects captured audio. Route it back to the speakers.
    context = new AudioContext()
    context.createMediaStreamSource(stream).connect(context.destination)
    await context.resume()
    const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' })
    const chunks = []
    let cancelled = true
    recorder.ondataavailable = event => chunks.push(event.data)
    recorder.onstop = () => {
      release()
      if (cancelled) setBusy(false)
      else translate(new Blob(chunks, { type: recorder.mimeType }))
    }
    stopCapture = cancel => {
      cancelled = cancel
      listen.disabled = true
      if (recorder.state !== 'inactive') recorder.stop()
      if (cancel) message('')
    }
    recorder.onerror = () => {
      stopCapture(true)
      message('Recording failed. Try opening the audio file instead.', true)
    }
    tabId = tab.id
    chrome.tabs.onUpdated.addListener(onNavigation)
    recorder.start()
    document.body.classList.add('live')
    listen.textContent = 'Stop and translate'
    listen.disabled = $('cancel').hidden = false
    message('Listening to the WhatsApp tab. Play the note now.')
    const startTime = performance.now()
    interval = setInterval(() => {
      const seconds = Math.floor((performance.now() - startTime) / 1000)
      $('timer').textContent = [Math.floor(seconds / 60), seconds % 60]
        .map(n => String(n).padStart(2, '0')).join(':')
      if (seconds >= limit) {
        stopCapture(true)
        message('Five-minute limit reached. Recording discarded without uploading.', true)
      }
    }, 250)
  } catch (error) {
    release()
    fail(error)
  }
}

listen.onclick = () => stopCapture ? stopCapture(false) : start()
$('cancel').onclick = () => {
  if (stopCapture) return stopCapture(true)
  request?.abort()
}
$('file').onchange = event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (file && !busy) translate(file)
}
$('clear').onclick = clearResult
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('english').textContent)
    $('copy').textContent = 'Copied'
  } catch { message('Select the translation and copy it manually.', true) }
}
