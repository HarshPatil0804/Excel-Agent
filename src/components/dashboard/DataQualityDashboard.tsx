import type { ChangeStep, ProfileResult } from '../../types'
import { profileMissingCells } from '../../engine/missingValues'

interface Props {
  original: ProfileResult | null
  current: ProfileResult | null
  changeSteps: ChangeStep[]
  notApplicableCells: number
}

const VALIDITY_CODES = new Set(['invalid-email', 'invalid-phone', 'invalid-date', 'unparseable-numbers', 'mixed-types'])
const CONSISTENCY_CODES = new Set(['leading-whitespace', 'trailing-whitespace', 'inconsistent-casing', 'mixed-currency'])

function issueTotal(profile: ProfileResult | null, codes: Set<string>): number {
  return profile?.columns.reduce((sum, column) => sum + column.issues.filter((issue) => codes.has(issue.code)).reduce((count, issue) => count + (issue.count ?? 0), 0), 0) ?? 0
}

const percent = (part: number, whole: number): string => whole > 0 ? `${(part / whole * 100).toFixed(1)}%` : '—'

/**
 * Read-only dashboard. It derives every number from profiles already in memory.
 * No dataset rescan and no invented composite score.
 */
export function DataQualityDashboard({ original, current, changeSteps, notApplicableCells }: Props) {
  if (!current) return null
  const rows = current.summary.rows
  const columns = current.summary.columns
  const cells = rows * columns
  const missing = profileMissingCells(current)
  const applicable = Math.max(0, missing - notApplicableCells)
  const originalMissing = profileMissingCells(original)
  const originalRows = original?.summary.rows ?? rows
  const originalCells = originalRows * (original?.summary.columns ?? columns)
  const repeatedValueColumns = current.columns.filter((column) => column.duplicateValueCount > 0).sort((a, b) => b.duplicateValueCount - a.duplicateValueCount).slice(0, 3)
  const typeCounts = current.columns.reduce<Record<string, number>>((counts, column) => ({ ...counts, [column.inferredType]: (counts[column.inferredType] ?? 0) + 1 }), {})
  const validity = issueTotal(current, VALIDITY_CODES)
  const consistency = issueTotal(current, CONSISTENCY_CODES)
  const activeSteps = changeSteps.filter((step) => !step.undone)

  return <section className="quality-dashboard" aria-label="Data quality dashboard">
    <div className="section-heading"><div><p className="eyebrow">DATA QUALITY</p><h2>Quality dashboard</h2><p>Measured from the current profile. No composite score is invented; completeness, uniqueness, validity and consistency stay separate.</p></div><span className="section-count">{activeSteps.length} active transformations</span></div>
    <div className="summary-cards quality-cards">
      <article className="summary-card"><p>Completeness</p><strong>{percent(cells - applicable, cells)}</strong><small>{applicable.toLocaleString()} applicable missing of {cells.toLocaleString()} cells</small></article>
      <article className="summary-card"><p>Uniqueness (rows)</p><strong>{percent(Math.max(0, rows - current.summary.fullyDuplicateRows), rows)}</strong><small>{current.summary.fullyDuplicateRows.toLocaleString()} duplicate rows beyond first</small></article>
      <article className="summary-card"><p>Validity issues</p><strong>{validity.toLocaleString()}</strong><small>Invalid email, phone, date, mixed types, unparseable numbers</small></article>
      <article className="summary-card"><p>Consistency issues</p><strong>{consistency.toLocaleString()}</strong><small>Whitespace, casing and mixed-currency values</small></article>
      <article className="summary-card"><p>Not applicable</p><strong>{notApplicableCells.toLocaleString()}</strong><small>Analyst-confirmed; excluded from completeness</small></article>
    </div>
    <div className="quality-grid">
      <div><h3>Before / after</h3><table className="quality-table"><thead><tr><th>Metric</th><th>Original</th><th>Current</th></tr></thead><tbody>
        <tr><td>Rows</td><td>{originalRows.toLocaleString()}</td><td>{rows.toLocaleString()}</td></tr>
        <tr><td>Missing cells</td><td>{originalMissing.toLocaleString()}</td><td>{missing.toLocaleString()}</td></tr>
        <tr><td>Completeness</td><td>{percent(originalCells - originalMissing, originalCells)}</td><td>{percent(cells - applicable, cells)}</td></tr>
        <tr><td>Duplicate rows</td><td>{(original?.summary.fullyDuplicateRows ?? 0).toLocaleString()}</td><td>{current.summary.fullyDuplicateRows.toLocaleString()}</td></tr>
        <tr><td>Estimated cells</td><td>—</td><td>{activeSteps.reduce((sum, step) => sum + (step.cellsEstimated ?? 0), 0).toLocaleString()}</td></tr>
        <tr><td>Formula recovered</td><td>—</td><td>{activeSteps.filter((step) => step.ruleId === 'formula-recovery' || /exact derivation/i.test(step.label)).reduce((sum, step) => sum + Math.max(0, step.cellsChanged - (step.cellsEstimated ?? 0)), 0).toLocaleString()}</td></tr>
      </tbody></table></div>
      <div><h3>Types and repeated values</h3><table className="quality-table"><tbody>
        {Object.entries(typeCounts).sort((left, right) => right[1] - left[1]).map(([type, count]) => <tr key={type}><td>{type}</td><td>{count} column{count === 1 ? '' : 's'}</td></tr>)}
        {repeatedValueColumns.map((column) => <tr key={column.name}><td>{column.name}</td><td>{column.duplicateValueCount.toLocaleString()} repeated values · {column.uniqueCount.toLocaleString()} unique</td></tr>)}
      </tbody></table></div>
    </div>
    <div className="history-actions"><strong>Transformation history</strong>{activeSteps.length === 0 ? <span>No active transformations</span> : activeSteps.slice(-5).map((step) => <span key={step.id}>{step.label} · {step.cellsChanged.toLocaleString()} changed · {step.rowsRemoved.toLocaleString()} removed</span>)}</div>
  </section>
}
