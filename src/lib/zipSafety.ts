export interface ZipSafetyReport { entries: number; uncompressedBytes: number; compressedBytes: number }

export const MAX_ZIP_ENTRIES = 10_000
export const MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024
export const MAX_COMPRESSION_RATIO = 1_000

const readU16 = (bytes: Uint8Array, offset: number): number => bytes[offset]! | (bytes[offset + 1]! << 8)
const readU32 = (bytes: Uint8Array, offset: number): number =>
  (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0

/** Inspect ZIP metadata before SheetJS expands an XLSX workbook. */
export function inspectZipSafety(bytes: Uint8Array): ZipSafetyReport {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { entries: 0, uncompressedBytes: 0, compressedBytes: 0 }
  if (bytes.length < 22) throw new Error('This workbook archive is incomplete or damaged.')
  let eocd = -1
  const start = Math.max(0, bytes.length - 65_557)
  for (let index = bytes.length - 22; index >= start; index--) {
    if (bytes[index] === 0x50 && bytes[index + 1] === 0x4b && bytes[index + 2] === 0x05 && bytes[index + 3] === 0x06) { eocd = index; break }
  }
  if (eocd < 0) throw new Error('This workbook archive is incomplete or damaged.')
  const entries = readU16(bytes, eocd + 10)
  const directorySize = readU32(bytes, eocd + 12)
  const directoryOffset = readU32(bytes, eocd + 16)
  if (entries === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) throw new Error('ZIP64 workbooks are not supported. Save the workbook as standard XLSX or CSV.')
  if (entries > MAX_ZIP_ENTRIES) throw new Error(`This workbook has too many archive entries (${entries.toLocaleString()}). The limit is ${MAX_ZIP_ENTRIES.toLocaleString()}.`)
  const directoryEnd = directoryOffset + directorySize
  if (directoryEnd > bytes.length || directoryOffset > directoryEnd) throw new Error('This workbook archive has an invalid directory.')
  let pointer = directoryOffset
  let uncompressedBytes = 0
  let compressedBytes = 0
  let counted = 0
  while (pointer + 46 <= directoryEnd && readU32(bytes, pointer) === 0x02014b50) {
    const compressed = readU32(bytes, pointer + 20)
    const uncompressed = readU32(bytes, pointer + 24)
    const nameLength = readU16(bytes, pointer + 28)
    const extraLength = readU16(bytes, pointer + 30)
    const commentLength = readU16(bytes, pointer + 32)
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) throw new Error('ZIP64 workbooks are not supported. Save the workbook as standard XLSX or CSV.')
    uncompressedBytes += uncompressed
    compressedBytes += compressed
    counted += 1
    if (uncompressedBytes > MAX_UNCOMPRESSED_BYTES) throw new Error('This workbook expands beyond the safe 512 MB limit. Save a smaller range or use CSV.')
    if (compressed > 0 && uncompressedBytes / Math.max(compressedBytes, 1) > MAX_COMPRESSION_RATIO && uncompressedBytes > 10 * 1024 * 1024) throw new Error('This workbook has an unsafe compression ratio and was not opened.')
    pointer += 46 + nameLength + extraLength + commentLength
  }
  if (counted !== entries) throw new Error('This workbook archive has an inconsistent entry count.')
  return { entries: counted, uncompressedBytes, compressedBytes }
}
