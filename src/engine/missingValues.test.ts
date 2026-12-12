import { describe, expect, it } from 'vitest'
import { profileDataset } from '../profiler/profile'
import { buildMissingValueBreakdown, cellDecisionKey, countCellDecisions, profileMissingCells, shouldWithholdEstimate } from './missingValues'
import type { ChangeStep, DataRow } from '../types'

const step = (overrides: Partial<ChangeStep>): ChangeStep => ({
  id: 'step', label: 'fill', ruleId: 'fill-missing', scope: { mode: 'explicit', include: ['v'] }, timestamp: new Date().toISOString(),
  rowsBefore: 5, rowsAfter: 5, rowsRemoved: 0, cellsChanged: 0, cellsEstimated: 0, columnsRenamed: 0, flaggedCells: 0, samples: [], undone: false, ...overrides,
})

describe('missing value provenance', () => {
  const original: DataRow[] = [{ v: 1 }, { v: null }, { v: '' }, { v: 'N/A' }, { v: 5 }]
  const originalProfile = profileDataset(original, ['v'])
  const filled: DataRow[] = [{ v: 1 }, { v: 2 }, { v: 3 }, { v: 4 }, { v: 5 }]
  const filledProfile = profileDataset(filled, ['v'])

  it('uses column profiles as the single source of truth', () => {
    expect(originalProfile.summary.nullCells).toBe(3)
    expect(profileMissingCells(originalProfile)).toBe(3)
    expect(filledProfile.summary.nullCells).toBe(0)
  })

  it('separates original, current, retained, estimated and recovered cells', () => {
    const partial = profileDataset([{ v: 1 }, { v: 2 }, { v: 3 }, { v: null }, { v: 5 }], ['v'])
    const breakdown = buildMissingValueBreakdown(originalProfile, partial, [
      step({ cellsChanged: 2, cellsEstimated: 2 }),
      step({ id: 'formula', ruleId: 'formula-recovery', label: 'fill-missing · exact derivation a × b', cellsChanged: 1, cellsEstimated: 0 }),
    ], 0)
    expect(breakdown.original).toBe(3)
    expect(breakdown.current).toBe(1)
    expect(breakdown.retained).toBe(1)
    expect(breakdown.estimated).toBe(2)
    expect(breakdown.recovered).toBe(1)
    expect(breakdown.applicable).toBe(1)
  })

  it('does not count not-applicable cells as applicable missing values', () => {
    const keys = [cellDecisionKey('v', 1), cellDecisionKey('v', 2)]
    const decisions = { [keys[0]!]: 'not-applicable' as const, [keys[1]!]: 'defer' as const }
    expect(countCellDecisions(decisions)).toEqual({ notApplicable: 1, investigative: 0, deferred: 1 })
    expect(shouldWithholdEstimate(decisions, 'v', 1)).toBe(true)
    expect(shouldWithholdEstimate(decisions, 'v', 2)).toBe(true)
    expect(shouldWithholdEstimate(decisions, 'v', 0)).toBe(false)
    expect(buildMissingValueBreakdown(originalProfile, originalProfile, [], 1).applicable).toBe(2)
  })
})
