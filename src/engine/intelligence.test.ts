import { describe, expect, it } from 'vitest'
import { profileDataset } from '../profiler/profile'
import type { DataRow } from '../types'
import { analyzeDataset, buildEncoder, discoverFormulas, evaluateCandidates, numericMetrics, predictMissingValues, recommendMlpArchitecture, summarizeFeatures } from './intelligence'

const makeRows = (count: number, names = ['alpha_q', 'zeta_9', 'm', 'cat_2']): DataRow[] => {
  const rows: DataRow[] = []
  for (let index = 0; index < count; index++) {
    const a = index + 1
    const b = (index % 17) + 1
    rows.push({
      [names[0]!]: a,
      [names[1]!]: b,
      [names[2]!]: a * b,
      [names[3]!]: index % 2 === 0 ? 'north' : 'south',
      record_key: `row-${String(index).padStart(5, '0')}`,
    })
  }
  return rows
}

describe('universal feature understanding', () => {
  it('discovers roles without relying on column names', () => {
    const rows = makeRows(200)
    const profile = profileDataset(rows)
    const features = summarizeFeatures(profile.columns, rows.length)
    const byName = Object.fromEntries(features.map((feature) => [feature.name, feature]))
    expect(byName['alpha_q']!.role).toBe('numeric')
    expect(byName['cat_2']!.role).toBe('categorical')
    expect(byName.record_key!.role).toBe('identifier')
    expect(features.find((feature) => feature.name === 'cat_2')!.suitablePredictor).toBe(true)
    expect(features.find((feature) => feature.name === 'record_key')!.suitablePredictor).toBe(false)
  })

  it('finds an exact multiplicative relation on held-out rows', () => {
    const rows = makeRows(240)
    rows.forEach((row, index) => { if (index % 6 === 0) row.m = null })
    const profile = profileDataset(rows)
    const formulas = discoverFormulas(rows, profile.columns, { minSupport: 20 })
    const multiplicative = formulas.find((formula) => formula.target === 'm' && formula.operator === 'multiply' && [formula.left, formula.right].sort().join('|') === ['alpha_q', 'zeta_9'].sort().join('|'))
    expect(multiplicative).toBeDefined()
    expect(multiplicative!.validationSupport).toBeGreaterThan(20)
    expect(multiplicative!.exact).toBe(true)
    expect(multiplicative!.maxRelativeError).toBeLessThan(1e-9)
  })

  it('does not classify approximate or noisy relations as exact', () => {
    const rows: DataRow[] = []
    let state = 7
    for (let index = 0; index < 220; index++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      const noise = state / 0x1_0000_0000
      rows.push({ first: index + 1, second: (index % 11) + 1, noisy: index + 1 + (index % 11) + 1 + noise * 4 })
    }
    const profile = profileDataset(rows)
    const formulas = discoverFormulas(rows, profile.columns)
    expect(formulas.some((formula) => formula.target === 'noisy' && formula.exact)).toBe(false)
  })

  it('reports missingness patterns as hypotheses, and does not flag independent missingness', () => {
    const rows = makeRows(300)
    rows.forEach((row, index) => {
      if (index % 10 === 0) { row.alpha_q = null; row.zeta_9 = null }
      if (index % 13 === 0) row.cat_2 = null
    })
    const profile = profileDataset(rows)
    const analysis = analyzeDataset(rows, profile.columns)
    const linked = analysis.missingness.find((pattern) => pattern.columns.includes('alpha_q') && pattern.columns.includes('zeta_9'))
    expect(linked).toBeDefined()
    expect(linked!.lift).toBeGreaterThan(1.5)
    expect(linked!.hypothesis).toContain('not proof')
    expect(analysis.limitations.join(' ')).toContain('MCAR')
  })
})

describe('design matrix and validation', () => {
  it('fits scaling and categories only on training rows and encodes unknown categories', () => {
    const training: DataRow[] = [{ x: 10, colour: 'red', flag: 'a' }, { x: 20, colour: 'blue', flag: 'b' }, { x: 30, colour: 'red', flag: 'a' }]
    const encoder = buildEncoder(training, ['x', 'colour', 'flag'], { x: 'float', colour: 'categorical', flag: 'text' }, 'flag')
    expect(encoder.categorical.map((feature) => feature.name)).toContain('colour')
    const encoded = encoder.encode({ x: 100, colour: 'green', flag: 'a' })
    expect(encoded.length).toBe(encoder.dimension)
    expect(encoded.some((value) => value === 1)).toBe(true)
  })

  it('prefers a simple baseline when predictors carry no signal', async () => {
    let state = 13
    const rows: DataRow[] = []
    for (let index = 0; index < 260; index++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      rows.push({ p: index + 1, q: (index % 7) + 1, target_noise: state / 0x1_0000_0000 * 100 })
    }
    rows.forEach((row, index) => { if (index % 9 === 0) row.target_noise = null })
    const profile = profileDataset(rows)
    const types = Object.fromEntries(profile.columns.map((column) => [column.name, column.inferredType]))
    const result = await evaluateCandidates(rows, 'target_noise', 'float', ['p', 'q'], types, { seed: 5 })
    expect(result.candidates.length).toBeGreaterThan(1)
    expect(result.recommended).toBe('median')
    expect(result.explanation).toContain('simpler')
  })

  it('selects a validated regression model for a strong linear relation', async () => {
    const rows: DataRow[] = []
    for (let index = 0; index < 320; index++) {
      const first = index + 1; const second = (index % 17) + 1
      rows.push({ alpha_q: first, zeta_9: second, m: 3 * first + 2 * second })
    }
    rows.forEach((row, index) => { if (index % 11 === 0) row.m = null })
    const profile = profileDataset(rows)
    const types = Object.fromEntries(profile.columns.map((column) => [column.name, column.inferredType]))
    const result = await evaluateCandidates(rows, 'm', 'integer', ['alpha_q', 'zeta_9'], types, { seed: 11 })
    const ridge = result.candidates.find((candidate) => candidate.id === 'ridge')
    const median = result.candidates.find((candidate) => candidate.id === 'median')
    expect(ridge?.metrics.kind).toBe('numeric')
    expect(median?.metrics.kind).toBe('numeric')
    expect((ridge!.metrics as { mae: number }).mae).toBeLessThan((median!.metrics as { mae: number }).mae * 0.2)
    expect(result.recommended).toBe('ridge')
    expect(result.validationLimitation).toContain('MCAR')
  })

  it('selects a categorical model only when it beats the baseline', async () => {
    const rows: DataRow[] = []
    for (let index = 0; index < 300; index++) rows.push({ measure: index, band: index < 150 ? 'low' : 'high' })
    rows.forEach((row, index) => { if (index % 10 === 0) row.band = null })
    const result = await evaluateCandidates(rows, 'band', 'categorical', ['measure'], { measure: 'integer' }, { seed: 3 })
    const knn = result.candidates.find((candidate) => candidate.id === 'knn')
    expect(knn?.metrics.kind).toBe('categorical')
    expect((knn!.metrics as { balancedAccuracy: number }).balancedAccuracy).toBeGreaterThan(0.8)
    expect(['knn', 'mlp']).toContain(result.recommended)
  })

  it('does not fill observed values and returns only missing estimates', () => {
    const rows = makeRows(100)
    rows.forEach((row, index) => { if (index % 7 === 0) row.m = null })
    const profile = profileDataset(rows)
    const types = Object.fromEntries(profile.columns.map((column) => [column.name, column.inferredType]))
    const estimates = predictMissingValues(rows, 'm', 'integer', ['alpha_q', 'zeta_9'], types, 'ridge')
    expect(estimates.length).toBe(rows.filter((row) => row.m === null).length)
    for (const estimate of estimates) expect(rows[estimate.rowIndex]!.m).toBeNull()
    expect(estimates.every((estimate) => typeof estimate.value === 'number' && Number.isFinite(estimate.value))).toBe(true)
  })

  it('changes network width and budget with dataset size and target type', () => {
    const small = recommendMlpArchitecture({ trainingRows: 80, features: 3, encodedDimension: 12, categories: 2, targetType: 'float' })
    const large = recommendMlpArchitecture({ trainingRows: 9_000, features: 12, encodedDimension: 80, categories: 9, targetType: 'categorical' })
    expect(small.hidden.length).toBe(1)
    expect(large.hidden.length).toBeGreaterThanOrEqual(2)
    expect(large.epochs).not.toBe(small.epochs)
    expect(large.hidden.reduce((sum, value) => sum + value, 0)).toBeGreaterThan(small.hidden.reduce((sum, value) => sum + value, 0))
  })

  it('abstains on tiny or entirely missing targets', async () => {
    const tiny: DataRow[] = Array.from({ length: 12 }, (_, index) => ({ p: index, target: index }))
    tiny[0]!.target = null
    const tinyResult = await evaluateCandidates(tiny, 'target', 'float', ['p'], { p: 'integer' }, { seed: 1 })
    expect(tinyResult.recommended).toBeNull()
    expect(tinyResult.explanation).toContain('abstains')
    const empty: DataRow[] = Array.from({ length: 60 }, () => ({ p: 1, target: null }))
    const emptyResult = await evaluateCandidates(empty, 'target', 'float', ['p'], { p: 'integer' }, { seed: 1 })
    expect(emptyResult.recommended).toBeNull()
  })

  it('supports group-aware validation and high-dimensional bounded screening', async () => {
    const rows: DataRow[] = []
    for (let index = 0; index < 240; index++) {
      const row: DataRow = { group_key: `g${index % 12}`, target: (index % 12) * 3 + (index % 5) }
      for (let feature = 0; feature < 40; feature++) row[`f_${feature}`] = (index * (feature + 3)) % 17
      if (index % 9 === 0) row.target = null
      rows.push(row)
    }
    const features = Array.from({ length: 40 }, (_, index) => `f_${index}`)
    const types = Object.fromEntries([...features, 'group_key'].map((name) => [name, name === 'group_key' ? 'categorical' : 'integer'])) as Record<string, 'integer' | 'categorical'>
    const result = await evaluateCandidates(rows, 'target', 'integer', features, types, { seed: 4, strategy: 'group', groupColumn: 'group_key' })
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.encoder.featureNames.length).toBeLessThanOrEqual(20)
    expect(result.explanation.length).toBeGreaterThan(10)
  })

  it('computes comparable numeric metrics', () => {
    const metrics = numericMetrics([1, 2, 3], [1, 2, 5])
    expect(metrics.mae).toBeCloseTo(2 / 3)
    expect(metrics.r2).toBeLessThan(0)
    const perfect = numericMetrics([1, 2, 3], [1, 2, 3])
    expect(perfect.r2).toBe(1)
  })
})
