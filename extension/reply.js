import { connectMic, playMic, disconnectMic, setMicBusy } from './mic.js'
import { encodeReply } from './opus.js'
import { speak, translateReply, voices } from './speech.js'

const $ = id => document.getElementById(id)
const draft = $('draft')
const language = $('language')
const voice = $('voice')
let original, audio, controller, attaching = false

function feedback(text, error = false) {
  $('feedback').textContent = text
  $('feedback').classList.toggle('error', error)
}

function refresh() {
  const busy = Boolean(controller) || attaching
  for (const id of ['incoming', 'language', 'voice', 'draft', 'undo', 'free', 'attach', 'connectMic', 'discard']) {
    $(id).disabled = busy
  }
  setMicBusy(busy)
  const length = draft.value.trim().length
  $('count').textContent = length + ' / 200'
  $('count').classList.toggle('error', length > 200)
  $('arabic').disabled = busy || !length || !$('free').checked
  $('checkBox').hidden = language.value !== 'ar'
  $('checkVoice').disabled = busy || !audio || !$('free').checked
  $('generate').disabled = $('arabic').disabled || length > 200
  $('generate').textContent = audio ? 'Regenerate voice' : 'Generate voice'
  $('stopReply').hidden = !controller
}

$('checkVoice').onclick = () => {
  if (!audio || !$('free').checked || language.value !== 'ar') return
  $('incoming').click()
  document.dispatchEvent(new CustomEvent('checkVoice', { detail: { audio, expected: draft.value.trim() } }))
}

$('connectMic').onclick = connectMic
$('disconnectMic').onclick = disconnectMic
$('playMic').onclick = async () => {
  attaching = true
  refresh()
  $('player').pause()
  try { await playMic(audio) }
  finally {
    attaching = false
    refresh()
  }
}

function discard() {
  if (audio) {
    URL.revokeObjectURL($('player').src)
    $('player').removeAttribute('src')
    $('player').load()
    $('download').removeAttribute('href')
    $('preview').hidden = true
    audio = null
  }
  feedback(draft.value.trim().length > 200 ? 'Shorten the message to 200 characters for speech.' : '')
  refresh()
}

function setVoices() {
  voice.replaceChildren(...voices[language.value].map(name => new Option(name[0].toUpperCase() + name.slice(1), name)))
  discard()
}

$('incoming').onclick = $('outgoing').onclick = event => {
  const replying = event.target === $('outgoing')
  $('receive').hidden = replying
  $('reply').hidden = !replying
  $('incoming').setAttribute('aria-pressed', String(!replying))
  $('outgoing').setAttribute('aria-pressed', String(replying))
  if (!replying) $('player').pause()
}

async function generate(translate) {
  controller = new AbortController()
  const { signal } = controller
  const timeout = setTimeout(() => controller.abort('timeout'), 90000)
  refresh()
  feedback(translate ? 'Translating…' : 'Generating speech…')
  try {
    const free = $('free').checked
    const { groqKey } = await chrome.storage.session.get('groqKey')
    signal.throwIfAborted()
    const options = { key: groqKey, signal, free }
    if (translate) {
      const result = await translateReply(draft.value, options)
      signal.throwIfAborted()
      original = { text: draft.value, language: language.value, voice: voice.value }
      $('undo').hidden = false
      draft.value = result
      language.value = 'ar'
      setVoices()
      if (result.length <= 200) feedback('Review and edit the Arabic before generating speech.')
    } else {
      if (language.value === 'ar' && !/\p{Script=Arabic}/u.test(draft.value)) {
        throw Error('Translate to Saudi Arabic first, or select English.')
      }
      const wav = await speak(draft.value, language.value, voice.value, options)
      signal.throwIfAborted()
      feedback('Converting to Ogg Opus…')
      const file = await encodeReply(wav, signal)
      signal.throwIfAborted()
      discard()
      audio = file
      $('player').src = $('download').href = URL.createObjectURL(file)
      $('preview').hidden = false
      $('preview').scrollIntoView({ block: 'nearest' })
    }
  } catch (error) {
    if (signal.aborted) feedback(signal.reason === 'timeout' ? 'Groq took too long. Try again.' : 'Cancelled.')
    else {
      feedback(error.message, true)
      if (error.termsUrl) {
        const link = document.createElement('a')
        link.href = error.termsUrl
        link.target = '_blank'
        link.rel = 'noreferrer'
        link.textContent = 'Review voice terms in Groq'
        $('feedback').append(' ', link)
      }
      $('feedback').scrollIntoView({ block: 'nearest' })
    }
  } finally {
    clearTimeout(timeout)
    controller = null
    refresh()
  }
}

// Runs in Chrome's isolated world. Leave recipient selection and Send to the user.
function pasteAudio(encoded) {
  if (location.origin !== 'https://web.whatsapp.com') return false
  const composer = document.querySelector('#main footer [contenteditable="true"]')
  if (!composer) return false
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
  const data = new DataTransfer()
  data.items.add(new File([bytes], 'voice-reply.ogg', { type: 'audio/ogg' }))
  composer.focus()
  composer.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  return true
}

$('attach').onclick = async () => {
  attaching = true
  refresh()
  $('player').pause()
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab?.url?.startsWith('https://web.whatsapp.com/')) {
      return feedback('Open the recipient’s WhatsApp Web chat and click the extension icon there first.', true)
    }
    const reader = new FileReader()
    const encoded = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(audio)
    })
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: pasteAudio, args: [encoded]
    })
    if (!frame?.result) throw Error()
    feedback('Check the attachment and recipient in WhatsApp, then press Send. If missing, download the Ogg file instead.')
  } catch {
    feedback('Could not attach. Open a chat or download the Ogg file and attach it manually.', true)
  } finally {
    attaching = false
    refresh()
  }
}

$('undo').onclick = () => {
  draft.value = original.text
  language.value = original.language
  setVoices()
  voice.value = original.voice
  $('undo').hidden = true
  original = null
}
$('stopReply').onclick = () => controller?.abort()
$('arabic').onclick = () => generate(true)
$('generate').onclick = () => generate(false)
$('free').onchange = refresh
$('discard').onclick = voice.onchange = draft.oninput = discard
language.onchange = setVoices
chrome.storage.session.onChanged.addListener(changes => {
  if (changes.groqKey) {
    controller?.abort()
    $('free').checked = false
    refresh()
  }
})
setVoices()
