import type { DataRow, DataValue } from '../types'

export interface FindReplaceOptions { column: string; find: string; replace: string; caseSensitive: boolean; columns?: string[] }
export interface FindReplacePreview {
  rows: DataRow[]
  cellsChanged: number
  rowsAffected: number
  samples: Array<{ rowNumber: number; column: string; before: DataValue; after: DataValue }>
}

const asText = (value: DataValue): string => value == null ? '' : String(value)

/** Preview a literal find-and-replace. Nothing is applied until the caller confirms. */
export function previewFindReplace(rows: DataRow[], options: FindReplaceOptions): FindReplacePreview {
  const find = options.find
  const targets = options.columns?.length ? options.columns : [options.column]
  if (!find) return { rows, cellsChanged: 0, rowsAffected: 0, samples: [] }
  let cellsChanged = 0
  const affected = new Set<number>()
  const samples: FindReplacePreview['samples'] = []
  const matcher = options.caseSensitive ? null : new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  const next = rows.map((row, index) => {
    let copy: DataRow | null = null
    for (const column of targets) {
      const before = row[column]
      if (before == null || typeof before === 'number' || typeof before === 'boolean') continue
      const text = asText(before)
      const after = options.caseSensitive ? text.split(find).join(options.replace) : text.replace(matcher!, options.replace)
      if (after === text) continue
      copy ??= { ...row }
      copy[column] = after
      cellsChanged += 1
      affected.add(index)
      if (samples.length < 10) samples.push({ rowNumber: index + 1, column, before, after })
    }
    return copy ?? row
  })
  return { rows: next, cellsChanged, rowsAffected: affected.size, samples }
}
