import type { ChangeStep, ColumnProfile, ProfileResult } from '../types'
import { isMissing } from './intelligence'

/**
 * The column profiles are the single source of truth for missing-cell counts.
 * Summary values are snapshots and must not be trusted after any transformation.
 */
export function profileMissingCells(profile: ProfileResult | null | undefined): number {
  return profile?.columns.reduce((sum, column) => sum + column.nullCount, 0) ?? 0
}

export function columnsMissingCells(columns: ColumnProfile[]): number {
  return columns.reduce((sum, column) => sum + column.nullCount, 0)
}

export type CellDecision = 'keep' | 'not-applicable' | 'investigate' | 'defer' | 'reject'

export interface CellDecisionKey {
  column: string
  rowIndex: number
}

export function cellDecisionKey(column: string, rowIndex: number): string {
  return `${column}\u0000${rowIndex}`
}

export interface MissingValueBreakdown {
  original: number
  current: number
  retained: number
  notApplicable: number
  estimated: number
  recovered: number
  applicable: number
}

function decisionLabel(step: ChangeStep): boolean {
  return step.ruleId === 'formula-recovery' || /exact derivation/i.test(step.label)
}

/**
 * Reconciles missing-cell provenance from profiles and the visible change log.
 * Estimated cells and exact formula recoveries are disjoint by construction;
 * retained cells are whatever is still missing now.
 */
export function buildMissingValueBreakdown(
  originalProfile: ProfileResult | null,
  currentProfile: ProfileResult | null,
  changeSteps: ChangeStep[],
  notApplicableCells = 0,
): MissingValueBreakdown {
  const active = changeSteps.filter((step) => !step.undone)
  const estimated = active.reduce((sum, step) => sum + (step.cellsEstimated ?? 0), 0)
  const recovered = active
    .filter(decisionLabel)
    .reduce((sum, step) => sum + Math.max(0, step.cellsChanged - (step.cellsEstimated ?? 0)), 0)
  const current = profileMissingCells(currentProfile)
  const original = profileMissingCells(originalProfile) || current
  const notApplicable = Math.min(Math.max(0, notApplicableCells), current)
  return {
    original,
    current,
    retained: current,
    notApplicable,
    estimated,
    recovered,
    applicable: current - notApplicable,
  }
}

/** Sparse ledger: only cells with an explicit analyst decision are stored. */
export function countCellDecisions(decisions: Record<string, CellDecision>): { notApplicable: number; investigative: number; deferred: number } {
  let notApplicable = 0
  let investigative = 0
  let deferred = 0
  for (const decision of Object.values(decisions)) {
    if (decision === 'not-applicable') notApplicable += 1
    else if (decision === 'investigate') investigative += 1
    else if (decision === 'defer') deferred += 1
  }
  return { notApplicable, investigative, deferred }
}

/** True when an estimate for this cell must be withheld from a bulk apply. */
export function shouldWithholdEstimate(decisions: Record<string, CellDecision>, column: string, rowIndex: number): boolean {
  const decision = decisions[cellDecisionKey(column, rowIndex)]
  return decision === 'not-applicable' || decision === 'defer' || decision === 'keep' || decision === 'reject'
}

export function countMissingRows(rows: Array<Record<string, unknown>>, column: string): number {
  return rows.reduce((sum, row) => sum + (isMissing(row[column] as never) ? 1 : 0), 0)
}
