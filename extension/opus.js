// WebCodecs produces individual Opus packets. Wrap them in Ogg pages (RFC 7845).
const rate = 48000
const frame = 960 // 20 ms at 48 kHz
const text = new TextEncoder()

function page(packet, serial, sequence, flags, position) {
  // A packet ending on a multiple of 255 needs a terminating zero segment.
  const segments = Math.floor(packet.length / 255) + 1
  const bytes = new Uint8Array(27 + segments + packet.length)
  const view = new DataView(bytes.buffer)
  bytes.set(text.encode('OggS'))
  bytes[5] = flags
  view.setBigUint64(6, BigInt(position), true)
  view.setUint32(14, serial, true)
  view.setUint32(18, sequence, true)
  bytes[26] = segments
  bytes.fill(255, 27, 26 + segments)
  bytes[26 + segments] = packet.length % 255
  bytes.set(packet, 27 + segments)
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << 24
    for (let i = 0; i < 8; i++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0)
  }
  view.setUint32(22, crc, true)
  return bytes
}

export function oggOpus(packets, samples, skip) {
  const end = samples + skip
  const count = Math.ceil(end / frame)
  if (!samples || packets.length < count) throw Error('Incomplete Opus audio.')
  const serial = crypto.getRandomValues(new Uint32Array(1))[0]
  const head = new Uint8Array(19)
  head.set(text.encode('OpusHead'))
  head.set([1, 1], 8) // version, mono
  const view = new DataView(head.buffer)
  view.setUint16(10, skip, true)
  view.setUint32(12, rate, true)
  const tags = new Uint8Array(16) // empty vendor and comment list
  tags.set(text.encode('OpusTags'))
  const pages = [page(head, serial, 0, 2, 0), page(tags, serial, 1, 0, 0)]
  for (let i = 0; i < count; i++) {
    const last = i === count - 1
    pages.push(page(packets[i], serial, i + 2, last ? 4 : 0, last ? end : (i + 1) * frame))
  }
  return new Blob(pages, { type: 'audio/ogg' })
}

export async function encodeReply(wav, signal) {
  const context = new OfflineAudioContext(1, 1, rate)
  const decoded = await context.decodeAudioData(await wav.arrayBuffer())
  signal.throwIfAborted()
  const pcm = new Float32Array(decoded.length)
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const channel = decoded.getChannelData(c)
    for (let i = 0; i < pcm.length; i++) pcm[i] += channel[i] / decoded.numberOfChannels
  }
  const packets = []
  let failure, skip = 312 // standard Opus lookahead when no decoder config is supplied
  const encoder = new AudioEncoder({
    output(chunk, metadata) {
      const description = metadata?.decoderConfig?.description
      if (description) {
        const head = new Uint8Array(description)
        if (new TextDecoder().decode(head.subarray(0, 8)) === 'OpusHead') {
          skip = new DataView(head.buffer).getUint16(10, true)
        }
      }
      const packet = new Uint8Array(chunk.byteLength)
      chunk.copyTo(packet)
      packets.push(packet)
    },
    error(error) { failure = error }
  })
  try {
    encoder.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: 1,
      bitrate: 48000, opus: { format: 'opus', frameDuration: 20000 } })
    // Pad for encoder delay. The final page trims the padding to the original length.
    for (let start = 0; start < pcm.length + frame; start += frame) {
      const data = new Float32Array(frame)
      data.set(pcm.subarray(start, start + frame))
      const input = new AudioData({ format: 'f32', data, sampleRate: rate,
        numberOfFrames: frame, numberOfChannels: 1, timestamp: start * 1e6 / rate })
      try { encoder.encode(input) } finally { input.close() }
    }
    await encoder.flush()
    signal.throwIfAborted()
    return oggOpus(packets, pcm.length, skip)
  } catch (error) {
    throw failure || error
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
