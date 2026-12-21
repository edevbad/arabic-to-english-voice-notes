export const rate = 16000
export const limit = 300

// Trim the wait before and after playback while retaining quiet syllables.
export function trim(samples) {
  let start = 0, end = samples.length
  while (start < end && Math.abs(samples[start]) < 0.01) start++
  while (end > start && Math.abs(samples[end - 1]) < 0.01) end--
  if (end - start < rate / 5) throw Error('No clear audio detected. Play the note after listening starts.')
  if (samples.length > rate * (limit + 1)) throw Error('Choose a recording under 5 minutes.')
  return samples.slice(Math.max(0, start - rate / 4), end + rate / 4)
}

export async function decode(blob) {
  if (!blob.size || blob.size > 32 * 1024 * 1024) throw Error('Choose a nonempty audio file under 32 MB.')
  const context = new OfflineAudioContext(1, 1, rate)
  const audio = await context.decodeAudioData(await blob.arrayBuffer()).catch(() => {
    throw Error('Could not decode this recording. Try playing the note in WhatsApp Web.')
  })
  const mono = audio.getChannelData(0)
  if (audio.numberOfChannels > 1) {
    const right = audio.getChannelData(1)
    for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] + right[i]) / 2
  }
  return trim(mono)
}
