import { test } from 'node:test'
import assert from 'node:assert/strict'
import { oggOpus } from '../extension/opus.js'

test('Ogg headers, segment boundaries and final trim match mono Opus', async () => {
  const file = oggOpus([new Uint8Array(255), new Uint8Array(3)], 960, 312)
  assert.equal(file.type, 'audio/ogg')
  const bytes = Buffer.from(await file.arrayBuffer())
  const pages = []
  for (let pos = 0; pos < bytes.length;) {
    assert.equal(bytes.toString('ascii', pos, pos + 4), 'OggS')
    assert.equal(bytes.readUInt32LE(pos + 18), pages.length)
    const sizes = bytes.subarray(pos + 27, pos + 27 + bytes[pos + 26])
    const start = pos + 27 + sizes.length
    const end = start + sizes.reduce((a, b) => a + b, 0)
    pages.push({ flags: bytes[pos + 5], position: bytes.readBigUInt64LE(pos + 6),
      sizes: [...sizes], payload: bytes.subarray(start, end) })
    pos = end
  }
  assert.equal(pages[0].payload.toString('ascii', 0, 8), 'OpusHead')
  assert.equal(pages[0].payload[9], 1)
  assert.equal(pages[0].payload.readUInt16LE(10), 312)
  assert.equal(pages[1].payload.toString('ascii', 0, 8), 'OpusTags')
  assert.deepEqual(pages[2].sizes, [255, 0])
  assert.deepEqual(pages.map(p => p.flags), [2, 0, 0, 4])
  assert.deepEqual(pages.map(p => p.position), [0n, 0n, 960n, 1272n])
})

test('rejects truncated audio when encoder delay needs another packet', () => {
  assert.throws(() => oggOpus([new Uint8Array(3)], 960, 312), /Incomplete/)
})
