import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { safeColumnKey, uniqueHeaders } from '../parsers/headers'
import { parseJsonText } from '../parsers/json'
import { inspectZipSafety, MAX_UNCOMPRESSED_BYTES } from './zipSafety'

function fakeZip(uncompressed: number, compressed: number, entries = 1): Uint8Array {
  const name = new TextEncoder().encode('xl/worksheets/sheet1.xml')
  const directorySize = 46 + name.length
  const total = directorySize + 22
  const bytes = new Uint8Array(total)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x02014b50, true)
  view.setUint32(20, compressed, true)
  view.setUint32(24, uncompressed, true)
  view.setUint16(28, name.length, true)
  bytes.set(name, 46)
  view.setUint32(directorySize, 0x06054b50, true)
  view.setUint16(directorySize + 10, entries, true)
  view.setUint32(directorySize + 12, directorySize, true)
  view.setUint32(directorySize + 16, 0, true)
  return bytes
}

describe('untrusted file hardening', () => {
  it('renames prototype-changing column keys without changing row prototypes', () => {
    expect(safeColumnKey('__proto__')).toBe('column___proto__')
    expect(uniqueHeaders(['__proto__', 'constructor', 'safe'])).toEqual({
      columns: ['column___proto__', 'column_constructor', 'safe'],
      renamed: [
        { original: '__proto__', renamed: 'column___proto__' },
        { original: 'constructor', renamed: 'column_constructor' },
      ],
    })
    const parsed = parseJsonText('[{"__proto__":"safe","constructor":"value","safe":1}]')
    const row = parsed.rows[0]!
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype)
    expect(row.column___proto__).toBe('safe')
    expect(row.column_constructor).toBe('value')
    const nested = parseJsonText('[{"__proto__":{"polluted":true}}]').rows[0]!
    expect(Object.getPrototypeOf(nested)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(nested['__proto__.polluted']).toBe(true)
  })

  it('accepts a normal XLSX archive and rejects an expansion bomb before parsing', () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['code', 'value'], ['0001', 2]]), 'Data')
    const bytes = new Uint8Array(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }))
    expect(inspectZipSafety(bytes).entries).toBeGreaterThan(0)
    expect(() => inspectZipSafety(fakeZip(MAX_UNCOMPRESSED_BYTES + 1, 1_000))).toThrow(/512 MB/)
    expect(() => inspectZipSafety(fakeZip(20 * 1024 * 1024, 1_000))).toThrow(/compression ratio/)
    expect(() => inspectZipSafety(fakeZip(1_000, 1_000, 10_001))).toThrow(/too many archive entries/)
  })

  it('rejects a malformed workbook archive without executing its content', () => {
    expect(() => inspectZipSafety(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toThrow(/incomplete or damaged/)
  })
})
