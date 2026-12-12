import { useState } from 'react'
import type { DataRow } from '../../types'
import { previewFindReplace, type FindReplacePreview } from '../../engine/analystTools'

interface Props {
  rows: DataRow[]
  columns: string[]
  onApply: (preview: FindReplacePreview, options: { column: string; find: string; replace: string; caseSensitive: boolean }) => void
}

export function FindReplacePanel({ rows, columns, onApply }: Props) {
  const [column, setColumn] = useState('')
  const [find, setFind] = useState('')
  const [replace, setReplace] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(true)
  const [preview, setPreview] = useState<FindReplacePreview | null>(null)
  const [note, setNote] = useState('')

  const runPreview = () => {
    if (!find) { setNote('Enter the text to find.'); return }
    const options = { column: column || columns[0] || '', find, replace, caseSensitive }
    const next = previewFindReplace(rows, options)
    setPreview(next)
    setNote(next.cellsChanged ? `${next.cellsChanged.toLocaleString()} cells match in ${next.rowsAffected.toLocaleString()} rows. Review the samples, then apply if correct.` : 'No literal matches were found. Values are unchanged.')
  }

  return (
    <section className="smart-clean-card" aria-label="Find and replace">
      <div className="section-heading"><div><p className="eyebrow">ANALYST TOOLS</p><h2>Find and replace</h2><p>Literal text replacement with a preview. Numeric and boolean values are never changed by this tool.</p></div></div>
      <div className="adaptive-controls">
        <label>Column<select value={column} onChange={(event) => { setColumn(event.target.value); setPreview(null) }}>{columns.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Find<input value={find} onChange={(event) => { setFind(event.target.value); setPreview(null) }} /></label>
        <label>Replace with<input value={replace} onChange={(event) => { setReplace(event.target.value); setPreview(null) }} /></label>
        <label><input type="checkbox" checked={caseSensitive} onChange={(event) => { setCaseSensitive(event.target.checked); setPreview(null) }} /> Match case</label>
        <button className="secondary-button" onClick={runPreview}>Preview matches</button>
      </div>
      {note && <p className="memory-note" role="status">{note}</p>}
      {preview && preview.cellsChanged > 0 && <div><ul className="fill-column-summary">{preview.samples.map((sample, index) => <li key={index}>Row {sample.rowNumber} · {sample.column}: {String(sample.before)} → {String(sample.after)}</li>)}</ul><button className="browse-button" onClick={() => { onApply(preview, { column: column || columns[0] || '', find, replace, caseSensitive }); setPreview(null); setNote('Applied. Use Undo to restore the previous values.') }}>Apply replacement</button></div>}
      <small>The preview runs on the current dataset only. Cancellation is immediate; no background request is made.</small>
    </section>
  )
}
