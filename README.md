# Voice Notes — Arabic to English

Translate Arabic voice notes from WhatsApp Web in a Chrome side panel using [Groq's audio translation API](https://console.groq.com/docs/speech-to-text) and Whisper Large V3. Each user supplies their own Groq API key. No model download, build, or backend server is needed.

## Install and connect

1. Open `chrome://extensions` in desktop Chrome 116 or newer.
2. Turn on **Developer mode**, click **Load unpacked**, and select the **extension** folder containing `manifest.json`. Keep that folder in place. If upgrading, click **Reload** and reopen the panel.
3. Create a key in the [Groq console](https://console.groq.com/keys). Keep it private.
4. Open [WhatsApp Web](https://web.whatsapp.com/) and click **Voice Notes** in the extensions menu or press **Alt+Shift+V**. You can reassign the shortcut at `chrome://extensions/shortcuts`.
5. Paste your key under **Set up Groq** and click **Save key**. The extension checks the key with Groq on your first translation. Expand the key section to replace or remove it.

## Translate

Click **Start listening**, wait for the listening message, and play one voice note at normal speed. Click **Stop and translate** before five minutes elapse. The English text appears in the panel. You can copy or clear it.

Alternatively, choose or drop a downloaded note to translate it immediately. Use a Chrome-decodable audio file such as Ogg Opus under 32 MB and five minutes.

## Privacy and limits

- Only translate audio you have permission to share with Groq. Your Groq account's usage limits and charges apply. See [Groq's data handling documentation](https://console.groq.com/docs/your-data).
- Chrome's [tab capture API](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) captures all sound from the selected tab, including notifications and autoplay. Switching tabs leaves capture attached to the original tab. Cancel during recording or reach the five-minute limit to discard it without uploading.
- The panel trims silence and sends mono 16 kHz WAV audio directly to Groq over HTTPS. Cancelling during a request cannot recall uploaded audio. The extension does not read chat messages, use the microphone, keep translation history, or send replies.
- Keys are stored in Chrome extension session storage, shared across this profile's open extension panels. They clear on browser restart or extension reload. Removing a key from the extension does not revoke it at Groq.
- If capture fails, click the extension icon again on WhatsApp Web or use the file picker. Translations may contain errors, especially with dialects, noise, names and numbers.

## Tests

Run `npm test` with Node.js 22+ to check trimming, input validation, WAV encoding, request formatting, and Groq error handling. Tests use mock responses and require no credentials.
