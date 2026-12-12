import type { DataRow, DataValue } from '../types'
import { safeColumnKey, type HeaderRename } from './headers'

const assignUnique = (output: DataRow, renamed: HeaderRename[], base: string, value: DataValue): void => {
  const safeBase = safeColumnKey(base)
  let key = safeBase
  let suffix = 2
  while (Object.hasOwn(output, key)) key = `${safeBase}_${suffix++}`
  output[key] = value
  if (key !== base) renamed.push({ original: base, renamed: key })
}

const flattenOneLevel = (input: unknown, renamed: HeaderRename[]): DataRow => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { value: input == null ? null : String(input) }
  const output: DataRow = {}
  for (const [key, value] of Object.entries(input)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [nestedKey, nestedValue] of Object.entries(value)) assignUnique(output, renamed, `${key}.${nestedKey}`, normalize(nestedValue))
    } else assignUnique(output, renamed, key, normalize(value))
  }
  return output
}

const normalize = (value: unknown): DataValue => {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  return JSON.stringify(value)
}

export interface JsonParseResult { rows: DataRow[]; columns: string[]; note: string; renamedHeaders: HeaderRename[] }

export function parseJsonText(text: string): JsonParseResult {
  let parsed: unknown
  try { parsed = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error('This JSON file is invalid or incomplete.') }
  const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : []
  if (!list.length || list.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry))) throw new Error('JSON must contain an object or an array of objects.')
  const renamedHeaders: HeaderRename[] = []
  const rows = list.map((entry) => flattenOneLevel(entry, renamedHeaders))
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  if (!columns.length) throw new Error('The JSON objects do not contain any fields.')
  const uniqueRenames = [...new Map(renamedHeaders.map((item) => [`${item.original}\u0000${item.renamed}`, item])).values()]
  return { rows, columns, note: 'Nested objects are flattened one level; deeper values are kept as JSON text.', renamedHeaders: uniqueRenames }
}
