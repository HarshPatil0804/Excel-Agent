import type { ColumnProfile, DataRow, DataValue, InferredType } from '../types'
import { parseFormattedNumber } from '../cleaners/rules'

export const isMissing = (value: DataValue | undefined): boolean =>
  value == null || (typeof value === 'string' && ['', 'n/a', 'na', 'null', 'none', '-'].includes(value.trim().toLowerCase()))

export const numericValue = (value: DataValue | undefined): number | null => {
  if (typeof value === 'bigint') { const converted = Number(value); return Number.isSafeInteger(converted) ? converted : null }
  const parsed = parseFormattedNumber(value ?? null)
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null
}

export type FeatureRole = 'numeric' | 'categorical' | 'boolean' | 'temporal' | 'text' | 'identifier' | 'constant' | 'high-cardinality'

export interface FeatureSummary {
  name: string
  type: InferredType
  role: FeatureRole
  missingCount: number
  missingPercent: number
  uniqueCount: number
  uniqueRatio: number
  constant: boolean
  nearConstant: boolean
  highCardinality: boolean
  suitablePredictor: boolean
  reason: string
}

export interface Association {
  left: string
  right: string
  measure: 'pearson' | 'cramers-v'
  score: number
  support: number
}

export interface FormulaHypothesis {
  target: string
  left: string
  right: string
  operator: 'add' | 'subtract' | 'multiply' | 'divide' | 'ratio' | 'percent'
  support: number
  validationSupport: number
  maxRelativeError: number
  exact: boolean
  note: string
}

export interface MissingnessPattern {
  columns: string[]
  support: number
  lift: number
  hypothesis: string
}

export interface OrderingCandidate {
  column: string
  reason: string
  confirmed: false
}

export interface DatasetIntelligence {
  features: FeatureSummary[]
  associations: Association[]
  formulas: FormulaHypothesis[]
  missingness: MissingnessPattern[]
  ordering: OrderingCandidate[]
  examinedRows: number
  limitations: string[]
}

const identifierName = (name: string): boolean => /(?:^|[ _-])(?:id|identifier|code|key|uuid|guid)(?:$|[ _-])/i.test(name)
const truncatedName = (name: string): string => name.length > 42 ? `${name.slice(0, 39)}…` : name

export function summarizeFeatures(columns: ColumnProfile[], rows: number): FeatureSummary[] {
  return columns.map((column) => {
    const uniqueRatio = rows ? column.uniqueCount / rows : 0
    const constant = column.uniqueCount <= 1
    const nearConstant = !constant && rows >= 100 && (column.topValues[0]?.count ?? 0) / rows >= 0.99
    const highCardinality = column.uniqueCount > Math.max(50, Math.sqrt(rows) * 4)
    const identifier = column.issues.some((issue) => issue.code === 'identifier-column') || identifierName(column.name) && uniqueRatio >= 0.8
    const temporal = column.inferredType === 'date' || column.inferredType === 'datetime'
    const role: FeatureRole = identifier ? 'identifier' : constant ? 'constant' : temporal ? 'temporal' : column.inferredType === 'integer' || column.inferredType === 'float' ? 'numeric' : column.inferredType === 'boolean' ? 'boolean' : column.inferredType === 'categorical' ? (highCardinality ? 'high-cardinality' : 'categorical') : 'text'
    const suitablePredictor = !identifier && !constant && !nearConstant && !['text', 'high-cardinality'].includes(role) && column.nullPercent < 90
    const reason = identifier ? 'Identifier-like values are excluded from prediction.' : constant ? 'Only one distinct value.' : nearConstant ? 'Near-constant values add little signal.' : highCardinality ? 'Too many categories for a reliable predictor.' : role === 'text' ? 'Free text is not used as a numeric or categorical predictor.' : column.nullPercent >= 90 ? 'At least 90% of values are missing.' : 'Usable as a predictor.'
    return { name: column.name, type: column.inferredType, role, missingCount: column.nullCount, missingPercent: column.nullPercent, uniqueCount: column.uniqueCount, uniqueRatio, constant, nearConstant, highCardinality, suitablePredictor, reason }
  })
}

function deterministicSampleIndices(length: number, maximum: number, seed: number): number[] {
  if (length <= maximum) return Array.from({ length }, (_, index) => index)
  let state = seed >>> 0
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x1_0000_0000 }
  const selected = new Set<number>()
  while (selected.size < maximum) selected.add(Math.floor(random() * length))
  return [...selected].sort((left, right) => left - right)
}

export function pearson(pairs: Array<[number, number]>): number | null {
  if (pairs.length < 3) return null
  const meanLeft = pairs.reduce((sum, [left]) => sum + left, 0) / pairs.length
  const meanRight = pairs.reduce((sum, [, right]) => sum + right, 0) / pairs.length
  let covariance = 0; let leftSpread = 0; let rightSpread = 0
  for (const [left, right] of pairs) {
    covariance += (left - meanLeft) * (right - meanRight)
    leftSpread += (left - meanLeft) ** 2
    rightSpread += (right - meanRight) ** 2
  }
  if (leftSpread <= 0 || rightSpread <= 0) return null
  return covariance / Math.sqrt(leftSpread * rightSpread)
}

export function cramersV(left: string[], right: string[]): { score: number; support: number } | null {
  const paired = left.map((value, index) => [value, right[index]!] as const).filter(([a, b]) => a !== '' && b !== '')
  if (paired.length < 10) return null
  const leftLevels = [...new Set(paired.map(([a]) => a))].slice(0, 24)
  const rightLevels = [...new Set(paired.map(([, b]) => b))].slice(0, 24)
  if (leftLevels.length < 2 || rightLevels.length < 2) return null
  const counts = new Map<string, number>()
  const leftCounts = new Map<string, number>()
  const rightCounts = new Map<string, number>()
  for (const [a, b] of paired) {
    if (!leftLevels.includes(a) || !rightLevels.includes(b)) continue
    counts.set(`${a}\u0000${b}`, (counts.get(`${a}\u0000${b}`) ?? 0) + 1)
    leftCounts.set(a, (leftCounts.get(a) ?? 0) + 1)
    rightCounts.set(b, (rightCounts.get(b) ?? 0) + 1)
  }
  let chiSquare = 0
  for (const a of leftLevels) for (const b of rightLevels) {
    const expected = (leftCounts.get(a) ?? 0) * (rightCounts.get(b) ?? 0) / paired.length
    if (expected <= 0) continue
    const observed = counts.get(`${a}\u0000${b}`) ?? 0
    chiSquare += (observed - expected) ** 2 / expected
  }
  const minimum = Math.min(leftLevels.length, rightLevels.length) - 1
  if (minimum <= 0) return null
  return { score: Math.sqrt(chiSquare / (paired.length * minimum)), support: paired.length }
}

function formulaValue(operator: FormulaHypothesis['operator'], left: number, right: number): number | null {
  if (operator === 'add') return left + right
  if (operator === 'subtract') return left - right
  if (operator === 'multiply') return left * right
  if (operator === 'ratio') return right === 0 ? null : left / right
  if (operator === 'percent') return right === 0 ? null : left / right * 100
  if (right === 0) return null
  return left / right
}

/** Discover parameter-free exact relations, then validate them on rows held out from the search. */
export function discoverFormulas(rows: DataRow[], columns: ColumnProfile[], options: { maxTargets?: number; maxFeatures?: number; minSupport?: number; tolerance?: number } = {}): FormulaHypothesis[] {
  const summary = summarizeFeatures(columns, rows.length)
  const numeric = columns.filter((column) => ['integer', 'float'].includes(column.inferredType) && summary.find((feature) => feature.name === column.name)?.role !== 'identifier').slice(0, options.maxFeatures ?? 12)
  const targets = columns.filter((column) => column.nullCount > 0 && ['integer', 'float'].includes(column.inferredType)).slice(0, options.maxTargets ?? 6)
  const sample = deterministicSampleIndices(rows.length, 3_000, 20261112)
  const results: FormulaHypothesis[] = []
  const minimum = options.minSupport ?? 20
  const tolerance = options.tolerance ?? 1e-9
  for (const target of targets) {
    const observed = sample.filter((index) => numericValue(rows[index]?.[target.name]) !== null)
    if (observed.length < minimum + 10) continue
    const split = Math.max(minimum, Math.floor(observed.length * 0.7))
    const training = observed.slice(0, split)
    const validation = observed.slice(split)
    const candidates = numeric.filter((column) => column.name !== target.name).slice(0, 10)
    for (let leftIndex = 0; leftIndex < candidates.length; leftIndex++) {
      for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex++) {
        const left = candidates[leftIndex]!; const right = candidates[rightIndex]!
        for (const operator of ['add', 'subtract', 'multiply', 'ratio', 'percent'] as const) {
          const errors: number[] = []
          let supports = 0
          for (const index of training) {
            const actual = numericValue(rows[index]?.[target.name]); const a = numericValue(rows[index]?.[left.name]); const b = numericValue(rows[index]?.[right.name])
            if (actual === null || a === null || b === null) continue
            const predicted = formulaValue(operator, a, b)
            if (predicted === null || !Number.isFinite(predicted)) continue
            supports += 1
            errors.push(Math.abs(predicted - actual) / Math.max(1, Math.abs(actual)))
          }
          if (supports < minimum || errors.length < minimum || Math.max(...errors) > 1e-6) continue
          let validationSupport = 0; let maxValidationError = 0
          for (const index of validation) {
            const actual = numericValue(rows[index]?.[target.name]); const a = numericValue(rows[index]?.[left.name]); const b = numericValue(rows[index]?.[right.name])
            if (actual === null || a === null || b === null) continue
            const predicted = formulaValue(operator, a, b)
            if (predicted === null || !Number.isFinite(predicted)) continue
            validationSupport += 1
            maxValidationError = Math.max(maxValidationError, Math.abs(predicted - actual) / Math.max(1, Math.abs(actual)))
          }
          if (validationSupport < 5) continue
          results.push({ target: target.name, left: left.name, right: right.name, operator, support: supports, validationSupport, maxRelativeError: maxValidationError, exact: maxValidationError <= tolerance, note: 'Hypothesis only. The analyst must confirm the relationship and its units before any recovery.' })
          if (results.length >= 12) return results
        }
      }
    }
  }
  return results
}

export function discoverMissingness(rows: DataRow[], names: string[], maximumRows = 4_000): MissingnessPattern[] {
  const sample = deterministicSampleIndices(rows.length, maximumRows, 7717).map((index) => rows[index]!)
  if (sample.length < 30 || names.length < 2) return []
  const flags = names.map((name) => sample.map((row) => isMissing(row[name])))
  const results: MissingnessPattern[] = []
  for (let left = 0; left < names.length; left++) {
    for (let right = left + 1; right < names.length; right++) {
      let both = 0; let leftOnly = 0; let rightOnly = 0
      for (let row = 0; row < sample.length; row++) {
        const a = flags[left]![row]!; const b = flags[right]![row]!
        if (a && b) both += 1; else if (a) leftOnly += 1; else if (b) rightOnly += 1
      }
      if (both < 10) continue
      const leftMissing = both + leftOnly; const rightMissing = both + rightOnly
      const expected = (leftMissing / sample.length) * (rightMissing / sample.length) * sample.length
      const lift = expected > 0 ? both / expected : 0
      if (lift < 1.5) continue
      results.push({ columns: [names[left]!, names[right]!], support: both, lift, hypothesis: 'These columns are missing together more often than chance alone predicts. This is a pattern, not proof of a cause or of MCAR/MAR/MNAR.' })
      if (results.length >= 20) return results.sort((a, b) => b.lift - a.lift)
    }
  }
  return results.sort((a, b) => b.lift - a.lift)
}

export function discoverAssociations(rows: DataRow[], features: FeatureSummary[], maximumRows = 3_000): Association[] {
  const sample = deterministicSampleIndices(rows.length, maximumRows, 3301).map((index) => rows[index]!)
  const numeric = features.filter((feature) => feature.role === 'numeric').slice(0, 18)
  const categorical = features.filter((feature) => feature.role === 'categorical' || feature.role === 'boolean').slice(0, 14)
  const results: Association[] = []
  for (let left = 0; left < numeric.length; left++) for (let right = left + 1; right < numeric.length; right++) {
    const pairs = sample.flatMap((row) => { const a = numericValue(row[numeric[left]!.name]); const b = numericValue(row[numeric[right]!.name]); return a === null || b === null ? [] : [[a, b] as [number, number]] })
    const score = pearson(pairs)
    if (score !== null && Math.abs(score) >= 0.35) results.push({ left: numeric[left]!.name, right: numeric[right]!.name, measure: 'pearson', score, support: pairs.length })
  }
  for (let left = 0; left < categorical.length; left++) for (let right = left + 1; right < categorical.length; right++) {
    const leftValues = sample.map((row) => isMissing(row[categorical[left]!.name]) ? '' : String(row[categorical[left]!.name]).trim())
    const rightValues = sample.map((row) => isMissing(row[categorical[right]!.name]) ? '' : String(row[categorical[right]!.name]).trim())
    const measure = cramersV(leftValues, rightValues)
    if (measure && measure.score >= 0.25) results.push({ left: categorical[left]!.name, right: categorical[right]!.name, measure: 'cramers-v', score: measure.score, support: measure.support })
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 25)
}

export function discoverOrdering(rows: DataRow[], features: FeatureSummary[]): OrderingCandidate[] {
  if (rows.length < 20) return []
  const sample = deterministicSampleIndices(rows.length, 500, 991)
  const ordered: OrderingCandidate[] = []
  for (const feature of features.filter((item) => item.role === 'numeric' || item.role === 'temporal').slice(0, 12)) {
    const values = sample.flatMap((index) => {
      const value = rows[index]?.[feature.name]
      if (feature.role === 'numeric') return numericValue(value) === null ? [] : [numericValue(value)!]
      const parsed = Date.parse(String(value ?? ''))
      return Number.isFinite(parsed) ? [parsed] : []
    })
    if (values.length < Math.min(20, sample.length * 0.8)) continue
    let increases = 0
    for (let index = 1; index < values.length; index++) if (values[index]! >= values[index - 1]!) increases += 1
    if (increases / (values.length - 1) >= 0.9) ordered.push({ column: feature.name, reason: `${truncatedName(feature.name)} is non-decreasing in file row order. File order may be meaningful, but this needs analyst confirmation before sequence methods.`, confirmed: false })
  }
  return ordered.slice(0, 3)
}

export function analyzeDataset(rows: DataRow[], columns: ColumnProfile[], options: { maxRows?: number } = {}): DatasetIntelligence {
  const sample = deterministicSampleIndices(rows.length, options.maxRows ?? 4_000, 20261112).map((index) => rows[index]!)
  const features = summarizeFeatures(columns, rows.length)
  return {
    features,
    associations: discoverAssociations(sample, features),
    formulas: discoverFormulas(sample, columns),
    missingness: discoverMissingness(sample, features.filter((feature) => feature.missingCount > 0).map((feature) => feature.name), sample.length),
    ordering: discoverOrdering(sample, features),
    examinedRows: sample.length,
    limitations: ['Observed-value masking measures pattern recovery, not the true value of a genuinely missing cell.', 'Missingness patterns and formulas are hypotheses; MCAR, MAR and MNAR cannot be confirmed from observed data alone.'],
  }
}

/* ----------------------------- design matrix ----------------------------- */

export interface Encoder {
  featureNames: string[]
  numeric: Array<{ name: string; mean: number; spread: number; missingRate: number }>
  categorical: Array<{ name: string; levels: string[]; missingRate: number }>
  indicators: Array<{ name: string; rate: number }>
  dimension: number
  encode: (row: DataRow) => Float32Array
}

export function buildEncoder(rows: DataRow[], featureNames: string[], types: Record<string, InferredType>, target: string): Encoder {
  const usable = featureNames.filter((name) => name !== target).slice(0, 20)
  const numeric: Encoder['numeric'] = []
  const categorical: Encoder['categorical'] = []
  const indicators: Encoder['indicators'] = []
  for (const name of usable) {
    const values = rows.map((row) => row[name])
    const missingRate = rows.length ? values.filter((value) => isMissing(value)).length / rows.length : 1
    if (missingRate > 0.95) continue
    const type = types[name]
    const numbers = values.map(numericValue).filter((value): value is number => value !== null)
    if ((type === 'integer' || type === 'float') && numbers.length >= rows.length * 0.5 && new Set(numbers).size > 1) {
      const mean = numbers.reduce((sum, value) => sum + value, 0) / numbers.length
      const spread = Math.sqrt(numbers.reduce((sum, value) => sum + (value - mean) ** 2, 0) / numbers.length) || 1
      numeric.push({ name, mean, spread, missingRate })
    } else if (type !== 'text' && type !== 'date' && type !== 'datetime') {
      const levels = [...new Set(values.filter((value) => !isMissing(value)).map((value) => String(value).trim()))].sort().slice(0, 32)
      if (levels.length >= 2 && levels.length <= 32) categorical.push({ name, levels, missingRate })
    }
    if (missingRate >= 0.02 && missingRate <= 0.9 && indicators.length < 8) indicators.push({ name, rate: missingRate })
  }
  const dimension = 1 + numeric.length + categorical.reduce((sum, feature) => sum + feature.levels.length + 1, 0) + indicators.length
  const encode = (row: DataRow): Float32Array => {
    const result = new Float32Array(dimension); result[0] = 1
    let cursor = 1
    for (const feature of numeric) {
      const value = numericValue(row[feature.name])
      result[cursor++] = value === null ? 0 : (value - feature.mean) / feature.spread
    }
    for (const feature of categorical) {
      const raw = row[feature.name]
      const value = isMissing(raw) ? null : String(raw).trim()
      for (const level of feature.levels) result[cursor++] = value === level ? 1 : 0
      result[cursor++] = value === null || !feature.levels.includes(value) ? 1 : 0
    }
    for (const indicator of indicators) result[cursor++] = isMissing(row[indicator.name]) ? 1 : 0
    return result
  }
  return { featureNames: usable, numeric, categorical, indicators, dimension, encode }
}

/* ------------------------------- metrics -------------------------------- */

export interface NumericMetrics { kind: 'numeric'; rows: number; mae: number; rmse: number; r2: number | null }
export interface CategoricalMetrics { kind: 'categorical'; rows: number; accuracy: number; balancedAccuracy: number; macroF1: number }

export function numericMetrics(actual: number[], predicted: number[]): NumericMetrics {
  const count = Math.min(actual.length, predicted.length)
  if (!count) return { kind: 'numeric', rows: 0, mae: Number.POSITIVE_INFINITY, rmse: Number.POSITIVE_INFINITY, r2: null }
  let absolute = 0; let squared = 0
  const mean = actual.slice(0, count).reduce((sum, value) => sum + value, 0) / count
  let total = 0
  for (let index = 0; index < count; index++) {
    const delta = actual[index]! - predicted[index]!
    absolute += Math.abs(delta); squared += delta * delta; total += (actual[index]! - mean) ** 2
  }
  return { kind: 'numeric', rows: count, mae: absolute / count, rmse: Math.sqrt(squared / count), r2: total > 0 ? 1 - squared / total : null }
}

export function categoricalMetrics(actual: string[], predicted: string[]): CategoricalMetrics {
  const count = Math.min(actual.length, predicted.length)
  if (!count) return { kind: 'categorical', rows: 0, accuracy: 0, balancedAccuracy: 0, macroF1: 0 }
  const levels = [...new Set(actual.slice(0, count))]
  const confusion = new Map<string, Map<string, number>>()
  let correct = 0
  for (let index = 0; index < count; index++) {
    const a = actual[index]!; const p = predicted[index]!
    if (a === p) correct += 1
    const row = confusion.get(a) ?? new Map<string, number>()
    row.set(p, (row.get(p) ?? 0) + 1); confusion.set(a, row)
  }
  let recallSum = 0; let f1Sum = 0
  for (const level of levels) {
    const row = confusion.get(level) ?? new Map()
    const support = [...row.values()].reduce((sum, value) => sum + value, 0)
    const truePositive = row.get(level) ?? 0
    const predictedCount = [...confusion.values()].reduce((sum, item) => sum + (item.get(level) ?? 0), 0)
    recallSum += support ? truePositive / support : 0
    const precision = predictedCount ? truePositive / predictedCount : 0
    const recall = support ? truePositive / support : 0
    f1Sum += precision + recall > 0 ? 2 * precision * recall / (precision + recall) : 0
  }
  return { kind: 'categorical', rows: count, accuracy: correct / count, balancedAccuracy: recallSum / levels.length, macroF1: f1Sum / levels.length }
}

/* --------------------------- candidate models ---------------------------- */

export type CandidateId = 'median' | 'mean' | 'mode' | 'group-mode' | 'ridge' | 'knn' | 'mlp' | 'autoencoder'
export interface CandidateResult {
  id: CandidateId
  label: string
  complexity: number
  metrics: NumericMetrics | CategoricalMetrics
  eligible: boolean
  note: string
}

export interface MlpFoldPrediction { predicted: Array<number | string>; note?: string }
export type MlpFoldEvaluator = (trainingRows: DataRow[], validationRows: DataRow[], fold: number) => Promise<MlpFoldPrediction>

export interface SelectionResult {
  target: string
  targetType: InferredType
  observed: number
  missing: number
  candidates: CandidateResult[]
  recommended: CandidateId | null
  explanation: string
  validationLimitation: string
  encoder: Encoder
  folds: number
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

function mode(values: string[]): string | null {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] ?? null
}

function solveRidge(matrix: number[][], vector: number[]): number[] {
  const size = matrix.length
  const coefficients = vector.slice()
  for (let pivot = 0; pivot < size; pivot++) {
    let best = pivot
    for (let row = pivot + 1; row < size; row++) if (Math.abs(matrix[row]![pivot]!) > Math.abs(matrix[best]![pivot]!)) best = row
    if (Math.abs(matrix[best]![pivot]!) < 1e-12) continue
    ;[matrix[pivot], matrix[best]] = [matrix[best]!, matrix[pivot]!]
    ;[coefficients[pivot], coefficients[best]] = [coefficients[best]!, coefficients[pivot]!]
    const scale = matrix[pivot]![pivot]!
    for (let column = pivot; column < size; column++) matrix[pivot]![column]! /= scale
    coefficients[pivot]! /= scale
    for (let row = 0; row < size; row++) {
      if (row === pivot) continue
      const factor = matrix[row]![pivot]!
      for (let column = pivot; column < size; column++) matrix[row]![column]! -= factor * matrix[pivot]![column]!
      coefficients[row]! -= factor * coefficients[pivot]!
    }
  }
  return coefficients
}

interface RidgeModel { predict: (row: DataRow) => number }
export function fitRidge(rows: DataRow[], encoder: Encoder, values: Array<number | null>): RidgeModel | null {
  const observed = values.flatMap((value, index) => value === null ? [] : [{ index, value }])
  if (observed.length < 4) return null
  const mean = observed.reduce((sum, item) => sum + item.value, 0) / observed.length
  const spread = Math.sqrt(observed.reduce((sum, item) => sum + (item.value - mean) ** 2, 0) / observed.length) || 1
  const matrix = Array.from({ length: encoder.dimension }, () => new Array<number>(encoder.dimension).fill(0))
  const vector = new Array<number>(encoder.dimension).fill(0)
  for (const { index, value } of observed) {
    const encoded = encoder.encode(rows[index]!)
    const target = (value - mean) / spread
    for (let row = 0; row < encoder.dimension; row++) {
      vector[row]! += encoded[row]! * target
      for (let column = 0; column < encoder.dimension; column++) matrix[row]![column]! += encoded[row]! * encoded[column]!
    }
  }
  const lambda = Math.max(1e-3, observed.length * 1e-4)
  for (let index = 1; index < encoder.dimension; index++) matrix[index]![index]! += lambda
  const coefficients = solveRidge(matrix, vector)
  return { predict: (row) => mean + encoder.encode(row).reduce((sum, value, index) => sum + value * coefficients[index]!, 0) * spread }
}

export function knnPredictions(encoder: Encoder, trainingRows: DataRow[], trainingValues: Array<number | string | null>, validationRows: DataRow[], targetType: InferredType): Array<number | string | null> {
  const trainingEncoded = trainingRows.map((row) => encoder.encode(row))
  return validationRows.map((row) => {
    const target = encoder.encode(row)
    const nearest = trainingEncoded.map((other, localIndex) => {
      let distance = 0; let common = 0
      for (let feature = 1; feature < target.length; feature++) {
        const a = target[feature]!; const b = other[feature]!
        if (a === 0 && b === 0) continue
        distance += (a - b) ** 2; common += 1
      }
      return { index: localIndex, distance: common ? Math.sqrt(distance / common) : Number.POSITIVE_INFINITY }
    }).filter((item) => Number.isFinite(item.distance)).sort((left, right) => left.distance - right.distance || left.index - right.index).slice(0, 5)
    if (!nearest.length) return null
    const weights = nearest.map((item) => 1 / Math.max(item.distance, 1e-6))
    if (targetType === 'categorical' || targetType === 'boolean') {
      const votes = new Map<string, number>()
      nearest.forEach((item, position) => { const value = trainingValues[item.index]; if (value === null) return; const key = String(value); votes.set(key, (votes.get(key) ?? 0) + weights[position]!) })
      return [...votes].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] ?? null
    }
    const total = weights.reduce((sum, value) => sum + value, 0)
    return nearest.reduce((sum, item, position) => sum + Number(trainingValues[item.index] ?? 0) * weights[position]!, 0) / total
  })
}

function splitIndices(observed: number[], folds: number, seed: number, strategy: 'random' | 'group' | 'time', groupValues?: string[]): number[][] {
  if (strategy === 'time') {
    const sorted = [...observed]
    const chunks = Array.from({ length: folds }, () => [] as number[])
    const size = Math.ceil(sorted.length / folds)
    sorted.forEach((index, position) => chunks[Math.min(folds - 1, Math.floor(position / size))]!.push(index))
    return chunks
  }
  if (strategy === 'group' && groupValues) {
    const groups = [...new Set(groupValues.filter(Boolean))]
    let state = seed >>> 0
    for (let index = groups.length - 1; index > 0; index--) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; const swap = state % (index + 1); [groups[index], groups[swap]] = [groups[swap]!, groups[index]!] }
    const chunks = Array.from({ length: folds }, () => [] as number[])
    groups.forEach((group, position) => { chunks[position % folds]!.push(...observed.filter((index) => groupValues[index] === group)) })
    return chunks
  }
  let state = seed >>> 0
  const shuffled = [...observed]
  for (let index = shuffled.length - 1; index > 0; index--) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; const swap = state % (index + 1); [shuffled[index], shuffled[swap]] = [shuffled[swap]!, shuffled[index]!] }
  return Array.from({ length: folds }, (_, fold) => shuffled.filter((_, position) => position % folds === fold))
}

export async function evaluateCandidates(rows: DataRow[], target: string, targetType: InferredType, featureNames: string[], types: Record<string, InferredType>, options: { seed?: number; folds?: number; strategy?: 'random' | 'group' | 'time'; groupColumn?: string; mlp?: MlpFoldEvaluator; autoencoder?: MlpFoldEvaluator } = {}): Promise<SelectionResult> {
  const seed = options.seed ?? 20261112
  const folds = Math.max(2, Math.min(5, options.folds ?? 3))
  const strategy = options.strategy ?? 'random'
  const observedTargets = rows.map((row) => row[target])
  const numericTarget = targetType !== 'categorical' && targetType !== 'boolean'
  const observed = rows.flatMap((row, index) => numericTarget ? (numericValue(row[target]) === null ? [] : [index]) : isMissing(row[target]) ? [] : [index])
  const missing = rows.length - observed.length
  const typeMap = { ...types, [target]: targetType }
  const featureSet = featureNames.filter((name) => name !== target).slice(0, 16)
  const candidates: CandidateResult[] = []
  const limitation = 'Observed values were hidden to test recovery. Real missing values may follow a different pattern, so these scores do not prove accuracy on genuinely missing cells. Missingness mechanism (MCAR/MAR/MNAR) cannot be confirmed from observed data.'
  if (observed.length < 20) {
    return { target, targetType, observed: observed.length, missing, candidates: [], recommended: null, explanation: 'Fewer than 20 observed target values are available. The system abstains instead of training a model.', validationLimitation: limitation, encoder: buildEncoder(rows, featureSet, typeMap, target), folds: 0 }
  }
  const chunks = splitIndices(observed, folds, seed, strategy, options.groupColumn ? rows.map((row) => String(row[options.groupColumn!] ?? '')) : undefined)
  const aggregated = new Map<CandidateId, number[] | string[]>()
  const actualAggregated: { numeric: number[]; categorical: string[] } = { numeric: [], categorical: [] }
  for (let fold = 0; fold < chunks.length; fold++) {
    const validation = chunks[fold]!
    const heldOut = new Set(validation)
    const training = observed.filter((index) => !heldOut.has(index))
    if (training.length < 10 || validation.length < 2) continue
    const encoder = buildEncoder(training.map((index) => rows[index]!), featureSet, typeMap, target)
    const trainingRows = training.map((index) => rows[index]!)
    const validationRows = validation.map((index) => rows[index]!)
    const trainingValues = numericTarget ? training.map((index) => numericValue(rows[index]?.[target])) : training.map((index) => isMissing(rows[index]?.[target]) ? null : String(rows[index]?.[target]).trim())
    const evaluationRows = numericTarget ? validationRows.filter((row) => numericValue(row[target]) !== null) : validationRows
    const actual = numericTarget ? evaluationRows.map((row) => numericValue(row[target])!) : evaluationRows.map((row) => String(row[target]).trim())
    if (!actual.length) continue
    if (numericTarget) actualAggregated.numeric.push(...actual as number[])
    else actualAggregated.categorical.push(...actual as string[])
    const add = (id: CandidateId, predicted: Array<number | string | null>) => {
      const clean = predicted.filter((value): value is number | string => value !== null)
      if (clean.length !== actual.length) return
      const previous = aggregated.get(id) ?? []
      aggregated.set(id, [...previous, ...clean] as number[] | string[])
    }
    if (numericTarget) {
      const observedNumbers = trainingValues.filter((value): value is number => value !== null)
      const baselineMedian = median(observedNumbers)
      const baselineMean = observedNumbers.reduce((sum, value) => sum + value, 0) / observedNumbers.length
      add('median', evaluationRows.map(() => baselineMedian))
      add('mean', evaluationRows.map(() => baselineMean))
      const ridge = fitRidge(trainingRows, encoder, trainingValues as Array<number | null>)
      if (ridge) add('ridge', evaluationRows.map((row) => ridge.predict(row)))
      add('knn', knnPredictions(encoder, trainingRows, trainingValues, evaluationRows, targetType))
      if (options.mlp) {
        const prediction = await options.mlp(trainingRows, evaluationRows, fold)
        if (prediction.predicted.every((value) => typeof value === 'number')) add('mlp', prediction.predicted as number[])
      }
      if (options.autoencoder) {
        const prediction = await options.autoencoder(trainingRows, evaluationRows, fold)
        if (prediction.predicted.every((value) => typeof value === 'number')) add('autoencoder', prediction.predicted as number[])
      }
    } else {
      const observedCategories = trainingValues.filter((value): value is string => value !== null)
      const baselineMode = mode(observedCategories) ?? ''
      add('mode', evaluationRows.map(() => baselineMode))
      const groupFeature = encoder.categorical[0]
      const groupLevels = groupFeature ? new Map(groupFeature.levels.map((level) => [level, mode(trainingRows.filter((row) => String(row[groupFeature.name] ?? '').trim() === level).flatMap((row) => { const value = row[target]; return isMissing(value) ? [] : [String(value).trim()] })) ?? baselineMode])) : null
      add('group-mode', evaluationRows.map((row) => groupFeature && groupLevels ? (groupLevels.get(String(row[groupFeature.name] ?? '').trim()) ?? baselineMode) : baselineMode))
      add('knn', knnPredictions(encoder, trainingRows, trainingValues, evaluationRows, targetType))
      if (options.mlp) {
        const prediction = await options.mlp(trainingRows, evaluationRows, fold)
        if (prediction.predicted.every((value) => typeof value === 'string')) add('mlp', prediction.predicted as string[])
      }
    }
  }
  const labels: Record<CandidateId, string> = { median: 'Median baseline', mean: 'Mean baseline', mode: 'Most-frequent baseline', 'group-mode': 'Grouped most-frequent baseline', ridge: 'Ridge regression', knn: 'Weighted nearest neighbors', mlp: 'Adaptive neural network (MLP)', autoencoder: 'Masked denoising autoencoder (numeric)' }
  const complexities: Record<CandidateId, number> = { median: 0, mean: 0, mode: 0, 'group-mode': 1, ridge: 2, knn: 3, mlp: 4, autoencoder: 5 }
  for (const [id, predictions] of aggregated) {
    if (!predictions.length) continue
    const metrics = numericTarget
      ? numericMetrics(actualAggregated.numeric, predictions as number[])
      : categoricalMetrics(actualAggregated.categorical, predictions as string[])
    candidates.push({ id, label: labels[id], complexity: complexities[id], metrics, eligible: true, note: id === 'mlp' ? 'Trained on masked observed values with early stopping and adaptive width.' : id === 'autoencoder' ? 'Encoder-decoder trained with artificial target masking; numeric target only.' : id === 'ridge' || id === 'knn' ? 'Trained only on the training side of each fold.' : 'Simple statistical reference.' })
  }
  const ordered = candidates.sort((left, right) => {
    const score = (candidate: CandidateResult) => candidate.metrics.kind === 'numeric' ? candidate.metrics.mae : -candidate.metrics.balancedAccuracy
    return score(left) - score(right) || left.complexity - right.complexity
  })
  const baseline = ordered.filter((candidate) => candidate.id === 'median' || candidate.id === 'mode').sort((left, right) => left.complexity - right.complexity)[0]
  const best = ordered[0]
  let recommended: CandidateId | null = null
  let explanation = ''
  if (!best || !baseline) { explanation = 'No candidate model produced usable validation predictions.' }
  else if (best.id === baseline.id) { recommended = baseline.id; explanation = 'No model beat the simple baseline. Keep the simple fill or keep the values missing; the system does not add complexity without evidence.' }
  else if (best.metrics.kind === 'numeric' && baseline.metrics.kind === 'numeric') {
    const improvement = baseline.metrics.mae > 0 ? 1 - best.metrics.mae / baseline.metrics.mae : 0
    if (improvement >= 0.05) { recommended = best.id; explanation = `${best.label} reduced validation MAE by ${(improvement * 100).toFixed(1)}% against the ${baseline.label.toLowerCase()}.` }
    else { recommended = baseline.id; explanation = 'The best model did not improve MAE by 5% over the simple baseline, so the simpler method is preferred.' }
  } else if (best.metrics.kind === 'categorical' && baseline.metrics.kind === 'categorical') {
    const improvement = best.metrics.balancedAccuracy - baseline.metrics.balancedAccuracy
    if (improvement >= 0.03) { recommended = best.id; explanation = `${best.label} improved balanced accuracy by ${(improvement * 100).toFixed(1)} points over the ${baseline.label.toLowerCase()}.` }
    else { recommended = baseline.id; explanation = 'The best model did not improve balanced accuracy by 3 points over the simple baseline, so the simpler method is preferred.' }
  }
  const finalEncoder = buildEncoder(rows.filter((_, index) => !isMissing(observedTargets[index])), featureSet, typeMap, target)
  return { target, targetType, observed: observed.length, missing, candidates: ordered, recommended, explanation, validationLimitation: limitation, encoder: finalEncoder, folds: chunks.length }
}

export function predictMissingValues(rows: DataRow[], target: string, targetType: InferredType, featureNames: string[], types: Record<string, InferredType>, model: CandidateId): Array<{ rowIndex: number; value: number | string }> {
  const numericTarget = targetType !== 'categorical' && targetType !== 'boolean'
  const observedRows = rows.filter((row) => numericTarget ? numericValue(row[target]) !== null : !isMissing(row[target]))
  const missingRows = rows.flatMap((row, index) => (numericTarget ? numericValue(row[target]) === null : isMissing(row[target])) ? [{ row, index }] : [])
  if (!observedRows.length || !missingRows.length) return []
  const encoder = buildEncoder(observedRows, featureNames, { ...types, [target]: targetType }, target)
  const values: Array<number | string | null> = observedRows.map((row) => numericTarget ? numericValue(row[target]) : String(row[target]).trim())
  if (model === 'median' || model === 'mean' || model === 'mode' || model === 'group-mode') {
    const numeric = values.filter((value): value is number => typeof value === 'number')
    const constant = model === 'median' ? median(numeric) : model === 'mean' ? numeric.reduce((sum, value) => sum + value, 0) / numeric.length : mode(values.filter((value): value is string => typeof value === 'string')) ?? ''
    return missingRows.map(({ row, index }) => {
      if (model === 'group-mode') {
        const group = encoder.categorical[0]
        if (group) {
          const level = String(row[group.name] ?? '').trim()
          const grouped = observedRows.filter((candidate) => String(candidate[group.name] ?? '').trim() === level).map((candidate) => numericTarget ? numericValue(candidate[target]) : String(candidate[target]).trim()).filter((value) => value !== null)
          const groupedMode = numericTarget ? median(grouped as number[]) : mode(grouped as string[])
          if (groupedMode !== null && groupedMode !== '') return { rowIndex: index, value: groupedMode as number | string }
        }
      }
      return { rowIndex: index, value: model === 'group-mode' ? constant : constant }
    })
  }
  if (model === 'ridge') {
    const fit = fitRidge(observedRows, encoder, numericTarget ? values as Array<number | null> : values.map((value) => numericValue(value as DataValue)))
    if (!fit) return []
    return missingRows.flatMap(({ row, index }) => { const value = fit.predict(row); return Number.isFinite(value) ? [{ rowIndex: index, value }] : [] })
  }
  const predictions = knnPredictions(encoder, observedRows, values, missingRows.map((item) => item.row), targetType)
  return missingRows.flatMap(({ index }, position) => {
    const value = predictions[position]
    return value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value)) ? [] : [{ rowIndex: index, value }]
  })
}

/** Adaptive width, regularisation and budget. No fixed architecture is reused across datasets. */
export function recommendMlpArchitecture(input: { trainingRows: number; features: number; encodedDimension: number; categories: number; targetType: InferredType; memoryMb?: number }): { hidden: number[]; epochs: number; batchSize: number; dropout: number; l2: number; learningRate: number; reason: string } {
  const rows = Math.max(1, input.trainingRows)
  const depth = rows < 200 ? 1 : rows < 3_000 ? 2 : input.encodedDimension > 64 ? 3 : 2
  const width = Math.max(4, Math.min(64, Math.round(Math.sqrt(rows) + input.features * 2 + input.categories)))
  const hidden = Array.from({ length: depth }, (_, level) => Math.max(4, Math.round(width / 2 ** level)))
  const epochs = Math.max(12, Math.min(120, Math.round(24 + Math.sqrt(rows) / 4)))
  const batchSize = Math.max(8, Math.min(256, 2 ** Math.floor(Math.log2(Math.max(8, rows / 16)))))
  const dropout = rows < 500 ? 0.1 : 0.2
  const l2 = input.encodedDimension > 40 ? 1e-3 : 1e-4
  const memoryMb = input.memoryMb ?? 0
  return { hidden, epochs: memoryMb && memoryMb < 300 ? Math.min(epochs, 30) : epochs, batchSize, dropout, l2, learningRate: 0.01, reason: `${rows.toLocaleString()} training rows, ${input.features} features, ${input.encodedDimension} encoded inputs, ${input.categories} target levels.` }
}
