export interface HeaderRename { original: string; renamed: string }

/**
 * Give every source column a unique display name while keeping its position.
 * Duplicate and blank headers are suffixed instead of overwriting each other.
 */
export function uniqueHeaders(headers: ReadonlyArray<unknown>): { columns: string[]; renamed: HeaderRename[] } {
  const used = new Set<string>()
  const columns: string[] = []
  const renamed: HeaderRename[] = []
  headers.forEach((header, index) => {
    const original = header == null ? '' : String(header).trim()
    const base = original || `Column ${index + 1}`
    let candidate = base
    let suffix = 2
    while (used.has(candidate)) candidate = `${base}_${suffix++}`
    used.add(candidate)
    columns.push(candidate)
    if (original !== candidate) renamed.push({ original, renamed: candidate })
  })
  return { columns, renamed }
}

/** Describe renamed headers once, for the dataset note. */
export function headerRenameNote(renamed: ReadonlyArray<HeaderRename>): string {
  if (!renamed.length) return ''
  const examples = renamed.slice(0, 5).map(({ original, renamed: name }) => `${original || '(blank)'} → ${name}`).join(', ')
  return `${renamed.length} column header${renamed.length === 1 ? '' : 's'} renamed to keep every source column: ${examples}${renamed.length > 5 ? ', …' : ''}.`
}
