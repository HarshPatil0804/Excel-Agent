import { beforeEach, describe, expect, it } from 'vitest'
import { useDatasetStore } from './datasetStore'
import { cellDecisionKey } from '../engine/missingValues'
import { profileDataset } from '../profiler/profile'
import type { ChangeStep, DataRow } from '../types'

const original: DataRow[] = [{ id: '0001', v: 1 }, { id: '0002', v: null }, { id: '0003', v: null }]
const filled: DataRow[] = [{ id: '0001', v: 1 }, { id: '0002', v: 2 }, { id: '0003', v: 3 }]

const step = (label: string, cellsChanged: number): ChangeStep => ({
  id: crypto.randomUUID(), label, ruleId: label.startsWith('cell decision') ? 'cell-decision' : 'fill-missing',
  scope: { mode: 'explicit', include: ['v'] }, timestamp: new Date().toISOString(),
  rowsBefore: 3, rowsAfter: 3, rowsRemoved: 0, cellsChanged, cellsEstimated: label.includes('estimate') ? cellsChanged : 0,
  columnsRenamed: 0, flaggedCells: 0, samples: [], undone: false,
})

describe('cell decision history', () => {
  beforeEach(() => {
    useDatasetStore.getState().clear()
    const store = useDatasetStore.getState()
    store.setParsedDataset({ id: 'history', name: 'history.csv', format: 'csv', sizeBytes: 10, rowCount: 3, columnCount: 2, createdAt: new Date().toISOString(), largeFileMode: false }, profileDataset(original, ['id', 'v']), original, original)
  })

  it('undoes and redoes not-applicable and deferred decisions', () => {
    const store = useDatasetStore.getState()
    store.setCellDecision(cellDecisionKey('v', 1), 'not-applicable')
    useDatasetStore.getState().setCellDecision(cellDecisionKey('v', 2), 'defer')
    expect(useDatasetStore.getState().historyCursor).toBe(2)
    expect(Object.keys(useDatasetStore.getState().cellDecisions)).toHaveLength(2)
    useDatasetStore.getState().undo()
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 1)]).toBe('not-applicable')
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 2)]).toBeUndefined()
    useDatasetStore.getState().redo()
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 2)]).toBe('defer')
    expect(useDatasetStore.getState().changeSteps.every((item) => !item.undone)).toBe(true)
  })

  it('restores values and decisions together across mixed operations', () => {
    const store = useDatasetStore.getState()
    store.applyDecision(filled, profileDataset(filled, ['id', 'v']), step('apply estimate', 2))
    useDatasetStore.getState().setCellDecision(cellDecisionKey('v', 1), 'reject')
    expect(useDatasetStore.getState().rows?.[1]?.v).toBe(2)
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 1)]).toBe('reject')
    useDatasetStore.getState().undo()
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 1)]).toBeUndefined()
    expect(useDatasetStore.getState().rows?.[1]?.v).toBe(2)
    useDatasetStore.getState().undo()
    expect(useDatasetStore.getState().rows?.[1]?.v).toBeNull()
    useDatasetStore.getState().redo()
    expect(useDatasetStore.getState().rows?.[1]?.v).toBe(2)
    useDatasetStore.getState().redo()
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 1)]).toBe('reject')
  })

  it('restores an estimate and clears its rejection in one undo', () => {
    const store = useDatasetStore.getState()
    store.applyDecision(filled, profileDataset(filled, ['id', 'v']), step('estimate', 2))
    const reject = step('reject estimate', 1)
    reject.cellsEstimated = -1
    useDatasetStore.getState().applyDecision(original, profileDataset(original, ['id', 'v']), reject, original, { [cellDecisionKey('v', 1)]: 'reject' })
    expect(useDatasetStore.getState().rows?.[1]?.v).toBeNull()
    useDatasetStore.getState().undo()
    expect(useDatasetStore.getState().rows?.[1]?.v).toBe(2)
    expect(useDatasetStore.getState().cellDecisions[cellDecisionKey('v', 1)]).toBeUndefined()
  })

  it('resets values and decision metadata to the original state', () => {
    const store = useDatasetStore.getState()
    store.setCellDecision(cellDecisionKey('v', 1), 'not-applicable')
    useDatasetStore.getState().applyDecision(filled, profileDataset(filled, ['id', 'v']), step('apply estimate', 2))
    useDatasetStore.getState().resetToOriginal()
    expect(useDatasetStore.getState().rows).toEqual(original)
    expect(useDatasetStore.getState().cellDecisions).toEqual({})
    expect(useDatasetStore.getState().historyCursor).toBe(0)
  })
})
