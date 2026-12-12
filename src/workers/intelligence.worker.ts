/// <reference lib="webworker" />
import type { ColumnProfile, DataRow, InferredType } from '../types'
import { analyzeDataset, buildEncoder, evaluateCandidates, predictMissingValues, recommendMlpArchitecture, isMissing, numericValue, type CandidateId, type MlpFoldPrediction } from '../engine/intelligence'
import { trainMlp, releaseMlp } from '../engine/mlp'
import { trainMaskedAutoencoder } from '../engine/autoencoder'

type Request =
  | { type: 'analyze'; requestId: string; rows: DataRow[]; columns: ColumnProfile[] }
  | { type: 'evaluate'; requestId: string; rows: DataRow[]; columns: ColumnProfile[]; target: string; targetType: InferredType; features: string[]; strategy: 'random' | 'group' | 'time'; groupColumn?: string; seed?: number }
  | { type: 'predict'; requestId: string; rows: DataRow[]; columns: ColumnProfile[]; target: string; targetType: InferredType; features: string[]; method: CandidateId; seed?: number }
  | { type: 'cancel'; requestId: string }

const send = (message: Record<string, unknown>): void => self.postMessage(message)
let cancelled = false

function sampleRows(rows: DataRow[], maximum: number, seed: number): DataRow[] {
  if (rows.length <= maximum) return rows
  let state = seed >>> 0
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x1_0000_0000 }
  const index = new Set<number>()
  while (index.size < maximum) index.add(Math.floor(random() * rows.length))
  return [...index].sort((left, right) => left - right).map((item) => rows[item]!)
}

function categoriesOf(rows: DataRow[], target: string): string[] {
  return [...new Set(rows.filter((row) => !isMissing(row[target])).map((row) => String(row[target]).trim()))].sort()
}

interface NeuralParams { requestId: string; rows: DataRow[]; target: string; targetType: InferredType; features: string[]; types: Record<string, InferredType>; seed: number }

async function neuralPredict(params: NeuralParams): Promise<{ estimates: Array<{ rowIndex: number; value: number | string }>; backend: string; architecture: ReturnType<typeof recommendMlpArchitecture> }> {
  const missingIndexes = params.rows.flatMap((row, index) => isMissing(row[params.target]) ? [index] : [])
  const observed = params.rows.filter((row) => !isMissing(row[params.target]))
  const trainObserved = sampleRows(observed, 8_000, params.seed + 17)
  const categories = params.targetType === 'categorical' || params.targetType === 'boolean' ? categoriesOf(trainObserved, params.target) : []
  const encoder = buildEncoder(trainObserved, params.features, params.types, params.target)
  const architecture = recommendMlpArchitecture({ trainingRows: trainObserved.length, features: encoder.featureNames.length, encodedDimension: encoder.dimension, categories: categories.length, targetType: params.targetType })
  const split = Math.max(8, Math.floor(trainObserved.length * 0.9))
  const fitting = trainObserved.slice(0, split)
  const earlyStop = trainObserved.slice(split)
  const output = await trainMlp({
    trainX: fitting.map((row) => Array.from(encoder.encode(row))),
    trainY: fitting.map((row) => params.targetType === 'categorical' || params.targetType === 'boolean' ? String(row[params.target]).trim() : numericValue(row[params.target])!),
    validationX: earlyStop.map((row) => Array.from(encoder.encode(row))),
    validationY: earlyStop.map((row) => params.targetType === 'categorical' || params.targetType === 'boolean' ? String(row[params.target]).trim() : numericValue(row[params.target])!),
    missingX: missingIndexes.map((index) => Array.from(encoder.encode(params.rows[index]!))),
    targetType: params.targetType, categories, architecture, seed: params.seed + 77,
    shouldStop: () => cancelled,
    onEpoch: (epoch, epochs, loss, validationLoss, activeBackend) => send({ type: 'progress', requestId: params.requestId, phase: 'finalizing', epoch, totalEpochs: epochs, loss, validationLoss, backend: activeBackend, percent: Math.min(96, Math.round(epoch / Math.max(1, epochs) * 96)) }),
  })
  const estimates = missingIndexes.flatMap((rowIndex, index) => {
    const value = output.missingPredictions[index]
    if (value === null || value === undefined || typeof value === 'number' && !Number.isFinite(value)) return []
    return [{ rowIndex, value }]
  })
  return { estimates, backend: output.backend, architecture }
}

async function autoencoderPredict(params: NeuralParams): Promise<{ estimates: Array<{ rowIndex: number; value: number }>; backend: string; architecture: null }> {
  const missingIndexes = params.rows.flatMap((row, index) => isMissing(row[params.target]) ? [index] : [])
  const observed = params.rows.filter((row) => !isMissing(row[params.target]))
  const trainObserved = sampleRows(observed, 8_000, params.seed + 17)
  const encoder = buildEncoder(trainObserved, params.features, params.types, params.target)
  const split = Math.max(12, Math.floor(trainObserved.length * 0.9))
  const fitting = trainObserved.slice(0, split)
  const earlyStop = trainObserved.slice(split)
  const output = await trainMaskedAutoencoder({
    trainX: fitting.map((row) => Array.from(encoder.encode(row))),
    trainY: fitting.map((row) => numericValue(row[params.target])!),
    validationX: earlyStop.map((row) => Array.from(encoder.encode(row))),
    validationY: earlyStop.map((row) => numericValue(row[params.target])!),
    missingX: missingIndexes.map((index) => [...Array.from(encoder.encode(params.rows[index]!)), 0]),
    seed: params.seed + 211,
    shouldStop: () => cancelled,
    onEpoch: (epoch, epochs, loss, validationLoss, activeBackend) => send({ type: 'progress', requestId: params.requestId, phase: 'finalizing', epoch, totalEpochs: epochs, loss, validationLoss, backend: activeBackend, percent: Math.min(96, Math.round(epoch / Math.max(1, epochs) * 96)) }),
  })
  const estimates = missingIndexes.flatMap((rowIndex, index) => {
    const value = output.missingPredictions[index]
    return value === null || value === undefined || !Number.isFinite(value) ? [] : [{ rowIndex, value }]
  })
  return { estimates, backend: output.backend, architecture: null }
}

async function runEvaluation(request: Extract<Request, { type: 'evaluate' }>): Promise<void> {
  cancelled = false
  const started = performance.now()
  const seed = request.seed ?? 20261112
  const analysis = analyzeDataset(request.rows, request.columns, { maxRows: 2_500 })
  const trainingRows = sampleRows(request.rows, 10_000, seed)
  const types = Object.fromEntries(request.columns.map((column) => [column.name, column.inferredType]))
  const missingIndexes = request.rows.flatMap((row, index) => isMissing(row[request.target]) ? [index] : [])
  const missingRows = missingIndexes.map((index) => request.rows[index]!)
  let foldNumber = 0
  const mlp = async (foldTraining: DataRow[], foldValidation: DataRow[], fold: number): Promise<MlpFoldPrediction> => {
    if (cancelled) throw new Error('The neural estimate was cancelled.')
    foldNumber = fold + 1
    const trainingObserved = foldTraining.filter((row) => !isMissing(row[request.target]))
    const validationObserved = foldValidation.filter((row) => !isMissing(row[request.target]))
    const categories = request.targetType === 'categorical' || request.targetType === 'boolean' ? categoriesOf(trainingObserved, request.target) : []
    const encoder = buildEncoder(trainingObserved, request.features, types, request.target)
    const architecture = recommendMlpArchitecture({ trainingRows: trainingObserved.length, features: encoder.featureNames.length, encodedDimension: encoder.dimension, categories: categories.length, targetType: request.targetType })
    const trainX = trainingObserved.map((row) => Array.from(encoder.encode(row)))
    const validationX = validationObserved.map((row) => Array.from(encoder.encode(row)))
    const trainY = trainingObserved.map((row) => request.targetType === 'categorical' || request.targetType === 'boolean' ? String(row[request.target]).trim() : numericValue(row[request.target])!)
    const validationY = validationObserved.map((row) => request.targetType === 'categorical' || request.targetType === 'boolean' ? String(row[request.target]).trim() : numericValue(row[request.target])!)
    const output = await trainMlp({
      trainX, trainY, validationX, validationY, missingX: [], targetType: request.targetType, categories,
      architecture, seed: seed + fold,
      shouldStop: () => cancelled,
      onEpoch: (epoch, epochs, loss, validationLoss, backend) => send({ type: 'progress', requestId: request.requestId, phase: 'training', fold: fold + 1, epochs: foldNumber, epoch, totalEpochs: epochs, loss, validationLoss, backend, percent: Math.max(4, Math.min(88, Math.round(((fold + epoch / Math.max(1, epochs)) / 3) * 84))) }),
    })
    return { predicted: output.validationPredictions, note: `${output.backend} backend, ${output.epochsRun} epochs${output.stoppedEarly ? ' (early stop)' : ''}` }
  }
  const numericTarget = request.targetType !== 'categorical' && request.targetType !== 'boolean'
  const autoencoder = numericTarget ? async (foldTraining: DataRow[], foldValidation: DataRow[], fold: number): Promise<MlpFoldPrediction> => {
    if (cancelled) throw new Error('The autoencoder estimate was cancelled.')
    const trainingObserved = foldTraining.filter((row) => !isMissing(row[request.target]))
    const validationObserved = foldValidation.filter((row) => !isMissing(row[request.target]))
    const encoder = buildEncoder(trainingObserved, request.features, types, request.target)
    const output = await trainMaskedAutoencoder({
      trainX: trainingObserved.map((row) => Array.from(encoder.encode(row))),
      trainY: trainingObserved.map((row) => numericValue(row[request.target])!),
      validationX: validationObserved.map((row) => Array.from(encoder.encode(row))),
      validationY: validationObserved.map((row) => numericValue(row[request.target])!),
      missingX: [], seed: seed + fold + 301,
      shouldStop: () => cancelled,
      onEpoch: (epoch, epochs, loss, validationLoss, backend) => send({ type: 'progress', requestId: request.requestId, phase: 'training', fold: fold + 1, epoch, totalEpochs: epochs, loss, validationLoss, backend, percent: Math.max(4, Math.min(88, Math.round(((fold + epoch / Math.max(1, epochs)) / 3) * 84))) }),
    })
    return { predicted: output.validationPredictions, note: `${output.backend} backend, ${output.epochsRun} epochs${output.stoppedEarly ? ' (early stop)' : ''}` }
  } : undefined
  const selection = await evaluateCandidates(trainingRows, request.target, request.targetType, request.features, types, {
    seed, folds: 3, strategy: request.strategy, groupColumn: request.groupColumn, mlp, ...(autoencoder ? { autoencoder } : {}),
  })
  if (cancelled) throw new Error('The neural estimate was cancelled.')
  send({ type: 'progress', requestId: request.requestId, phase: 'finalizing', percent: 92 })
  let estimates: Array<{ rowIndex: number; value: number | string; uncertainty?: number }> = []
  let backend = 'statistical'
  let architecture: ReturnType<typeof recommendMlpArchitecture> | null = null
  if (selection.recommended === 'mlp') {
    const observed = request.rows.filter((row) => !isMissing(row[request.target]))
    const trainObserved = sampleRows(observed, 8_000, seed + 17)
    const categories = request.targetType === 'categorical' || request.targetType === 'boolean' ? categoriesOf(trainObserved, request.target) : []
    const encoder = buildEncoder(trainObserved, request.features, types, request.target)
    architecture = recommendMlpArchitecture({ trainingRows: trainObserved.length, features: encoder.featureNames.length, encodedDimension: encoder.dimension, categories: categories.length, targetType: request.targetType })
    const split = Math.max(8, Math.floor(trainObserved.length * 0.9))
    const fitting = trainObserved.slice(0, split)
    const earlyStop = trainObserved.slice(split)
    const output = await trainMlp({
      trainX: fitting.map((row) => Array.from(encoder.encode(row))),
      trainY: fitting.map((row) => request.targetType === 'categorical' || request.targetType === 'boolean' ? String(row[request.target]).trim() : numericValue(row[request.target])!),
      validationX: earlyStop.map((row) => Array.from(encoder.encode(row))),
      validationY: earlyStop.map((row) => request.targetType === 'categorical' || request.targetType === 'boolean' ? String(row[request.target]).trim() : numericValue(row[request.target])!),
      missingX: missingRows.map((row) => Array.from(encoder.encode(row))),
      targetType: request.targetType, categories, architecture, seed: seed + 77,
      shouldStop: () => cancelled,
      onEpoch: (epoch, epochs, loss, validationLoss, activeBackend) => send({ type: 'progress', requestId: request.requestId, phase: 'finalizing', epoch, totalEpochs: epochs, loss, validationLoss, backend: activeBackend, percent: 92 + Math.min(6, Math.round(epoch / Math.max(1, epochs) * 6)) }),
    })
    backend = output.backend
    estimates = missingIndexes.flatMap((rowIndex, index) => {
      const value = output.missingPredictions[index]
      if (value === null || value === undefined || typeof value === 'number' && !Number.isFinite(value)) return []
      return [{ rowIndex, value }]
    })
  } else if (selection.recommended === 'autoencoder') {
    const prediction = await autoencoderPredict({ requestId: request.requestId, rows: request.rows, target: request.target, targetType: request.targetType, features: request.features, types, seed })
    estimates = prediction.estimates
    backend = prediction.backend
    architecture = null
  } else if (selection.recommended) {
    estimates = predictMissingValues(request.rows, request.target, request.targetType, request.features, types, selection.recommended)
  }
  send({
    type: 'result', requestId: request.requestId,
    analysis: { formulas: analysis.formulas.slice(0, 5), missingness: analysis.missingness.slice(0, 5), associations: analysis.associations.slice(0, 5), features: analysis.features, examinedRows: analysis.examinedRows, limitations: analysis.limitations },
    selection: { ...selection, encoder: undefined },
    estimates, architecture, backend,
    trainRows: trainingRows.filter((row) => !isMissing(row[request.target])).length,
    missingRows: missingRows.length,
    elapsedMs: Math.round(performance.now() - started),
    limitation: 'Neural and statistical scores come from masking observed values. They estimate pattern recovery, not the true accuracy on genuinely missing cells.',
  })
  await releaseMlp()
}

self.onmessage = (event: MessageEvent<Request>) => {
  const message = event.data
  if (message.type === 'cancel') { cancelled = true; return }
  if (message.type === 'analyze') {
    try {
      const analysis = analyzeDataset(message.rows, message.columns)
      send({ type: 'analysis', requestId: message.requestId, analysis })
    } catch (error) {
      send({ type: 'error', requestId: message.requestId, message: error instanceof Error ? error.message : String(error) })
    }
    return
  }
  if (message.type === 'evaluate') {
    void runEvaluation(message).catch(async (error: unknown) => {
      await releaseMlp()
      send({ type: 'error', requestId: message.requestId, message: error instanceof Error ? error.message : String(error) })
    })
  }
  if (message.type === 'predict') {
    cancelled = false
    const types = Object.fromEntries(message.columns.map((column) => [column.name, column.inferredType]))
    void (async () => {
      const prediction = message.method === 'mlp'
        ? await neuralPredict({ requestId: message.requestId, rows: message.rows, target: message.target, targetType: message.targetType, features: message.features, types, seed: message.seed ?? 20261112 })
        : message.method === 'autoencoder'
          ? await autoencoderPredict({ requestId: message.requestId, rows: message.rows, target: message.target, targetType: message.targetType, features: message.features, types, seed: message.seed ?? 20261112 })
          : { estimates: predictMissingValues(message.rows, message.target, message.targetType, message.features, types, message.method), backend: 'statistical', architecture: null }
      send({ type: 'predictions', requestId: message.requestId, ...prediction })
      await releaseMlp()
    })().catch((error: unknown) => {
      send({ type: 'error', requestId: message.requestId, message: error instanceof Error ? error.message : String(error) })
    })
  }
}
