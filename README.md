# Voice Notes — Arabic to English

Translate Arabic voice notes from WhatsApp Web in a Brave or Chrome side panel using [Groq's transcription API](https://console.groq.com/docs/speech-to-text) and Whisper Large V3. Each user supplies their own Groq API key. No model download, build, or backend server is needed. Same-browser voice notes use an optional local PipeWire helper on Linux.

## Install and connect

1. Open `brave://extensions` in Brave or `chrome://extensions` in Chrome 116 or newer.
2. Turn on **Developer mode**, click **Load unpacked**, and select the **extension** folder containing `manifest.json`. Keep that folder in place. If upgrading, click **Reload** and reopen the panel.
3. Create a key in the [Groq console](https://console.groq.com/keys). Keep it private.
4. Open [WhatsApp Web](https://web.whatsapp.com/) and click **Voice Notes** in the extensions menu or press **Alt+Shift+V**. You can reassign the shortcut at `chrome://extensions/shortcuts`.
5. Paste your key under **Set up Groq** and click **Save key**. The extension checks the key with Groq on your first translation. Expand the key section to replace or remove it.

## Translate

Click **Start listening**, wait for the listening message, and play one voice note at normal speed. Click **Stop and translate** before five minutes elapse. Groq Whisper Large V3 transcribes the audio with Arabic specified as the input language. A second request sends the transcript to Groq GPT-OSS 120B for English translation. Both requests count against your account limits. You can edit the Arabic transcript and translate it again without uploading audio again.

Alternatively, choose or drop a downloaded note to translate it immediately. Use a Chrome-decodable audio file such as Ogg Opus under 32 MB and five minutes.

## Voice reply

1. Confirm the saved key belongs to a [Groq Free plan](https://console.groq.com/docs/rate-limits). The extension cannot check your billing plan. Paid keys may incur charges. No paid fallback is used.
2. Choose **Voice reply**, type a message and check the Free plan box. For English speech, choose English. For Saudi Arabic, type Arabic or click **Translate to Saudi Arabic** and review the editable draft. Restore the original if needed.
3. Select a voice and **Generate voice**. Each speech request supports up to 200 characters. Preview the result and check pronunciation and meaning. Editing the draft or changing voices clears the preview.
For an Arabic preview, **Check spoken Arabic** transcribes the generated Ogg and translates it back to English using two additional Groq requests. The panel compares the transcript to your draft locally. Differences can be caused by pronunciation, speech recognition or spelling. A match does not guarantee an accurate English translation. Return to **Voice reply** to keep using the same audio.

4. Open the recipient’s chat and choose **Attach as audio file**. Verify the attachment and recipient before pressing Send. If needed, download the Ogg file and attach it manually.

### Native voice notes in the same browser window on Ubuntu

Use desktop Brave or Google Chrome with PipeWire, WirePlumber and Python 3. From the project folder run `python3 voice-mic.py --install brave` for Brave or `python3 voice-mic.py --install chrome` for Chrome once. This registers the helper for the unpacked extension at this exact path. Keep the project there. Reload the extension at brave://extensions or chrome://extensions and refresh WhatsApp Web after upgrading. The native messaging permission lets the extension start the local helper when requested.

1. Generate a reply and click **Connect Voice Notes Mic**. Keep the panel open. No separate browser, login or audio file is needed.
2. Click **Open microphone settings** while connected. Choose **Voice Notes Mic** instead of **Default** in brave://settings/content/microphone or chrome://settings/content/microphone and in WhatsApp if it has its own input selector. The helper does not change the system default. Mute your physical microphone and verify the selection before allowing WhatsApp microphone access. The previous blocked setting prevents normal recording.
3. Close other recording apps and tabs. Test in your own chat first. Click WhatsApp’s mic to start a voice note. Once the panel shows a green recording confirmation, click **Play reply into microphone**. The preview player only plays through your speakers. If another input is active, mute your physical mic and close other recording tabs. With WhatsApp as the sole recording tab, click **Switch recording to Voice Notes Mic**. This asks WirePlumber to move the current recording stream and checks the result before enabling playback. Audio already recorded remains in the take. Discard any take with unintended sound. If you see a warning, discard the recording and check your input.
4. When playback finishes, click **Pause** in WhatsApp. Preview the entire recording, check the recipient and press Send yourself. If you hear anything unexpected, discard it.
5. Stop recording before disconnecting or closing the panel. Check your microphone setting afterwards as the browser can fall back to another device. Restore your preferred WhatsApp permission when done.

The helper streams the reply in memory into a temporary PipeWire device. Other apps can access a virtual microphone. Playback requires a single active Brave, Chrome or Chromium recording stream, but the helper cannot tell which tab is recording, and other listeners could join during playback. It does not click record, pause or send. For a regular attachment use **Attach as audio file** without granting microphone access.

To uninstall the helper, disconnect it and remove its `local.voice_notes.microphone.json` file from `~/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts` for Brave or `~/.config/google-chrome/NativeMessagingHosts` for Chrome. If you move the project, remove the old registration, load the new extension folder and repeat the installation.

If Groq requests voice terms, the organization admin for the saved key must review and accept them separately for [Saudi Arabic](https://console.groq.com/playground?model=canopylabs%2Forpheus-arabic-saudi) and [English](https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english) as needed. Then retry **Generate voice** with the same draft.

Translation sends the draft to Groq GPT-OSS 120B. Speech sends the reviewed text to Groq Orpheus. Chrome converts the returned WAV to mono Ogg Opus locally for preview, attachment and download. The scripting permission lets the attachment button simulate pasting the Ogg file into the active WhatsApp Web composer. WhatsApp may ignore synthetic paste events. No clipboard contents are read or overwritten.

## Privacy and limits

- Only translate audio you have permission to share with Groq. Your Groq account's usage limits and charges apply. See [Groq's data handling documentation](https://console.groq.com/docs/your-data).
- Chrome's [tab capture API](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) captures all sound from the selected tab, including notifications and autoplay. Switching tabs leaves capture attached to the original tab. Cancel during recording or reach the five-minute limit to discard it without uploading.
- The panel trims silence and sends mono 16 kHz WAV audio directly to Groq over HTTPS. Cancelling during a request cannot recall uploaded audio. The extension does not read chat messages, keep translation history, or press Send for you.
- Keys are stored in Chrome extension session storage, shared across this profile's open extension panels. They clear on browser restart or extension reload. Removing a key from the extension does not revoke it at Groq.
- If capture fails, click the extension icon again on WhatsApp Web or use the file picker. Translations may contain errors, especially with dialects, noise, names and numbers.

## Tests

Run `npm test` with Node.js 22+ to check trimming, input validation, WAV encoding, request formatting, and Groq error handling. Tests use mock responses and require no credentials.
