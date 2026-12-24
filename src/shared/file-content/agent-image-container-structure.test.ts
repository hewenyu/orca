import { describe, expect, it } from 'vitest'
import { tiffFirstPage } from './agent-image-container-structure'

const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((part) => [...part]))

function words(...values: [number, 2 | 4][]): Uint8Array {
  return join(
    ...values.map(([value, size]) => {
      const out = new Uint8Array(size)
      new DataView(out.buffer)[size === 2 ? 'setUint16' : 'setUint32'](0, value)
      return out
    })
  )
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

describe('agent image container structure', () => {
  it('reads a TIFF first page and refuses a directory that claims more data than the file', () => {
    // Big-endian header, first directory at 8 with one entry, then the next directory's offset.
    const tiff = (entry: Uint8Array, next: number) =>
      join(new TextEncoder().encode('MM'), words([42, 2], [8, 4], [1, 2]), entry, words([next, 4]))
    const compression = words([259, 2], [3, 2], [1, 4], [5 << 16, 4])
    expect(tiffFirstPage(view(tiff(compression, 0)))).toEqual({
      compression: 5,
      severalPages: false
    })
    expect(tiffFirstPage(view(tiff(compression, 26)))?.severalPages).toBe(true)
    // 100 million LONG strip offsets stored at offset 8: far past the end of a 26-byte file.
    const huge = words([273, 2], [4, 2], [100_000_000, 4], [8, 4])
    expect(tiffFirstPage(view(tiff(huge, 0)))).toBeNull()
  })
})
