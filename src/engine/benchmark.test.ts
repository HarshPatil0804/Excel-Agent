import { describe, expect, it } from 'vitest'
import { evaluateCandidates } from './intelligence'
import type { DataRow, InferredType } from '../types'

const rows = (count: number, build: (index: number) => DataRow): DataRow[] => Array.from({ length: count }, (_, index) => build(index))
const types = (entries: Record<string, InferredType>): Record<string, InferredType> => entries

function metric(result: Awaited<ReturnType<typeof evaluateCandidates>>, id: string) {
  return result.candidates.find((candidate) => candidate.id === id)?.metrics
}

describe('synthetic model benchmarks', () => {
  it('prefers ridge for a strong linear relationship', async () => {
    const data = rows(400, (index) => ({ zeta_metric: index % 31, omega_metric: index % 17, target_x: (index % 31) * 3 + (index % 17) * 2, y_result: index % 29 === 0 ? null : (index % 31) * 3 + (index % 17) * 2 }))
    const result = await evaluateCandidates(data, 'y_result', 'float', ['zeta_metric', 'omega_metric'], types({ zeta_metric: 'integer', omega_metric: 'integer' }), { seed: 7 })
    const ridge = metric(result, 'ridge')
    const median = metric(result, 'median')
    expect(ridge?.kind).toBe('numeric')
    expect(median?.kind).toBe('numeric')
    if (ridge?.kind === 'numeric' && median?.kind === 'numeric') {
      expect(ridge.mae).toBeLessThan(median.mae * 0.2)
    }
    console.log(`BENCHMARK ${JSON.stringify({ scenario: 'linear', recommended: result.recommended, candidates: result.candidates.map((candidate) => ({ id: candidate.id, metrics: candidate.metrics })) })}`)
    expect(result.recommended).toBe('ridge')
  })

  it('abstains from complexity on unrelated random features', async () => {
    const data = rows(400, (index) => ({ alpha_feature: (index * 37) % 101, beta_feature: (index * 53) % 89, unnamed_value: index % 23 === 0 ? null : (index * 97) % 211 }))
    const result = await evaluateCandidates(data, 'unnamed_value', 'integer', ['alpha_feature', 'beta_feature'], types({ alpha_feature: 'integer', beta_feature: 'integer' }), { seed: 11 })
    console.log(`BENCHMARK ${JSON.stringify({ scenario: 'random', recommended: result.recommended, candidates: result.candidates.map((candidate) => ({ id: candidate.id, metrics: candidate.metrics })) })}`)
    expect(result.recommended).toBe('median')
    expect(result.explanation.toLowerCase()).toContain('simpler')
  })

  it('abstains on small datasets and keeps categorical labels bounded', async () => {
    const tiny = rows(15, (index) => ({ a: index, b: index % 2 ? null : index * 2 }))
    const small = await evaluateCandidates(tiny, 'b', 'integer', ['a'], types({ a: 'integer' }), { seed: 3 })
    expect(small.recommended).toBeNull()
    const categorical = rows(300, (index) => ({ category_feature: ['north', 'south', 'east'][index % 3]!, other_feature: index % 7, label_result: index % 19 === 0 ? null : ['north', 'south', 'east'][index % 3]! }))
    const result = await evaluateCandidates(categorical, 'label_result', 'categorical', ['category_feature', 'other_feature'], types({ category_feature: 'categorical', other_feature: 'integer' }), { seed: 5 })
    const knn = metric(result, 'knn')
    expect(knn?.kind).toBe('categorical')
    console.log(`BENCHMARK ${JSON.stringify({ scenario: 'categorical', recommended: result.recommended, candidates: result.candidates.map((candidate) => ({ id: candidate.id, metrics: candidate.metrics })) })}`)
    if (knn?.kind === 'categorical') expect(knn.balancedAccuracy).toBeGreaterThan(0.8)
  })

  it('supports grouped validation and records real metrics', async () => {
    const data = rows(360, (index) => ({ customer_group: `g${index % 18}`, x_feature: index % 13, time_index: index, y_label: index % 11 === 0 ? null : (index % 13) * 4 + (index % 18) }))
    const result = await evaluateCandidates(data, 'y_label', 'integer', ['x_feature', 'time_index'], types({ x_feature: 'integer', time_index: 'integer' }), { seed: 9, strategy: 'group', groupColumn: 'customer_group' })
    console.log(`BENCHMARK ${JSON.stringify({ scenario: 'grouped', recommended: result.recommended, folds: result.folds, candidates: result.candidates.map((candidate) => ({ id: candidate.id, metrics: candidate.metrics })) })}`)
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.folds).toBeGreaterThan(0)
  })
})
