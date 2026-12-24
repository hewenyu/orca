// Container checks for TIFF files chat converts to JPEG, read before any decoder runs.

// Bytes per value of each TIFF field type (BYTE, ASCII, SHORT, LONG, RATIONAL, ... DOUBLE, IFD).
const TIFF_TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]
const TIFF_COMPRESSION = 259

/** The first directory of a TIFF: its compression and whether another page follows; null when a
 *  directory entry claims more data than the file holds, which a decoder would try to allocate. */
export function tiffFirstPage(
  view: DataView
): { compression: number; severalPages: boolean } | null {
  if (view.byteLength < 8) {
    return null
  }
  const little = view.getUint16(0) === 0x4949
  const first = view.getUint32(4, little)
  if (first + 2 > view.byteLength) {
    return null
  }
  const entries = view.getUint16(first, little)
  const next = first + 2 + entries * 12
  if (next + 4 > view.byteLength) {
    return null
  }
  let compression = 1
  for (let entry = first + 2; entry < next; entry += 12) {
    const tag = view.getUint16(entry, little)
    const type = view.getUint16(entry + 2, little)
    const bytes = view.getUint32(entry + 4, little) * (TIFF_TYPE_BYTES[type] ?? 1)
    if (bytes > 4 && view.getUint32(entry + 8, little) + bytes > view.byteLength) {
      return null
    }
    if (tag === TIFF_COMPRESSION) {
      compression =
        type === 3 ? view.getUint16(entry + 8, little) : view.getUint32(entry + 8, little)
    }
  }
  return { compression, severalPages: view.getUint32(next, little) !== 0 }
}
