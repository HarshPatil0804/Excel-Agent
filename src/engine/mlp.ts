import type { InferredType } from '../types'

export interface MlpArchitecture {
  hidden: number[]
  epochs: number
  batchSize: number
  dropout: number
  l2: number
  learningRate: number
  reason: string
}

export interface MlpTrainingInput {
  trainX: number[][]
  trainY: Array<number | string>
  validationX: number[][]
  validationY: Array<number | string>
  missingX: number[][]
  targetType: InferredType
  categories?: string[]
  architecture: MlpArchitecture
  seed: number
  onEpoch?: (epoch: number, epochs: number, loss: number, validationLoss: number | null, backend: string) => void
  shouldStop?: () => boolean
}

export interface MlpTrainingOutput {
  validationPredictions: Array<number | string>
  missingPredictions: Array<number | string | null>
  epochsRun: number
  bestValidationLoss: number | null
  stoppedEarly: boolean
  backend: string
}

type TensorFlow = typeof import('@tensorflow/tfjs')

let tensorFlow: TensorFlow | null = null

/** Lazy-load TensorFlow.js only when a neural estimate is requested. */
export async function loadTensorFlow(): Promise<TensorFlow> {
  if (tensorFlow) return tensorFlow
  const tf = await import('@tensorflow/tfjs')
  try {
    await tf.setBackend('webgl')
    await tf.ready()
    if (tf.getBackend() !== 'webgl') throw new Error('WebGL unavailable')
  } catch {
    await tf.setBackend('cpu')
    await tf.ready()
  }
  tensorFlow = tf
  return tf
}

const oneHot = (values: Array<number | string>, categories: string[]): number[][] =>
  values.map((value) => categories.map((category) => String(value) === category ? 1 : 0))

/**
 * Train one adaptive MLP and predict both held-out observed rows and missing target rows.
 * All tensors and the model are disposed before this function returns.
 */
export async function trainMlp(input: MlpTrainingInput): Promise<MlpTrainingOutput> {
  if (input.trainX.length < 8) throw new Error('At least 8 observed training rows are required for a neural estimate.')
  if (!input.trainX[0]?.length) throw new Error('No usable predictor columns are available.')
  const tf = await loadTensorFlow()
  const backend = tf.getBackend()
  const categorical = input.targetType === 'categorical' || input.targetType === 'boolean'
  const categories = categorical ? [...new Set([...input.categories ?? [], ...input.trainY.map(String)])].sort() : []
  if (categorical && categories.length < 2) throw new Error('The target needs at least two observed categories for a neural classifier.')
  if (categorical && categories.length > 64) throw new Error('The target has too many categories for the neural classifier (maximum 64).')
  const validationY = categorical ? input.validationY.map(String) : input.validationY as number[]
  const trainY = categorical ? input.trainY.map(String) : input.trainY as number[]
  const architecture = input.architecture
  let xs: ReturnType<TensorFlow['tensor2d']> | null = null
  let ys: ReturnType<TensorFlow['tensor2d']> | null = null
  let vxs: ReturnType<TensorFlow['tensor2d']> | null = null
  let vys: ReturnType<TensorFlow['tensor2d']> | null = null
  let model: ReturnType<TensorFlow['sequential']> | null = null
  let epochsRun = 0
  let bestValidationLoss: number | null = null
  let stoppedEarly = false
  try {
    xs = tf.tensor2d(input.trainX)
    ys = categorical ? tf.tensor2d(oneHot(trainY, categories)) : tf.tensor2d(trainY, [trainY.length, 1])
    vxs = tf.tensor2d(input.validationX)
    vys = categorical ? tf.tensor2d(oneHot(validationY, categories)) : tf.tensor2d(validationY, [validationY.length, 1])
    model = tf.sequential()
    architecture.hidden.forEach((units, level) => {
      model!.add(tf.layers.dense({
        units,
        activation: 'relu',
        ...(level === 0 ? { inputShape: [input.trainX[0]!.length] } : {}),
        kernelRegularizer: tf.regularizers.l2({ l2: architecture.l2 }),
        kernelInitializer: tf.initializers.glorotUniform({ seed: input.seed + level }),
      }))
      if (architecture.dropout > 0) model!.add(tf.layers.dropout({ rate: architecture.dropout, seed: input.seed + 100 + level }))
    })
    model.add(tf.layers.dense({
      units: categorical ? categories.length : 1,
      activation: categorical ? 'softmax' : 'linear',
      kernelInitializer: tf.initializers.glorotUniform({ seed: input.seed + 999 }),
    }))
    model.compile({
      optimizer: tf.train.adam(architecture.learningRate),
      loss: categorical ? 'categoricalCrossentropy' : 'meanSquaredError',
      metrics: categorical ? ['accuracy'] : ['mae'],
    })
    let best = Number.POSITIVE_INFINITY
    let patience = 0
    const maxPatience = 8
    await model.fit(xs, ys, {
      epochs: architecture.epochs,
      batchSize: Math.min(architecture.batchSize, input.trainX.length),
      validationData: [vxs, vys],
      shuffle: true,
      verbose: 0,
      callbacks: {
        onEpochEnd: async (epoch, logs) => {
          epochsRun = epoch + 1
          const validationLoss = typeof logs?.val_loss === 'number' ? logs.val_loss : null
          const loss = typeof logs?.loss === 'number' ? logs.loss : Number.NaN
          if (validationLoss !== null) {
            if (validationLoss < best - 1e-5) { best = validationLoss; bestValidationLoss = validationLoss; patience = 0 }
            else patience += 1
          }
          input.onEpoch?.(epochsRun, architecture.epochs, loss, validationLoss, backend)
          if (input.shouldStop?.()) { model!.stopTraining = true; stoppedEarly = true }
          else if (patience >= maxPatience) { model!.stopTraining = true; stoppedEarly = true }
        },
      },
    })
    const predict = (matrix: number[][]): Array<number | string> => {
      if (!matrix.length) return []
      const tensor = tf.tensor2d(matrix)
      try {
        const output = model!.predict(tensor) as ReturnType<TensorFlow['tensor']>
        const values = output.arraySync() as number[][] | number[][][]
        const rows = Array.isArray(values[0]) ? values as number[][] : []
        return rows.map((row) => categorical ? categories[row.indexOf(Math.max(...row))] ?? categories[0]! : row[0] ?? Number.NaN)
      } finally { tensor.dispose() }
    }
    const validationPredictions = predict(input.validationX)
    const missingPredictions = input.missingX.length ? predict(input.missingX) : []
    return { validationPredictions, missingPredictions, epochsRun, bestValidationLoss, stoppedEarly, backend }
  } finally {
    xs?.dispose(); ys?.dispose(); vxs?.dispose(); vys?.dispose(); model?.dispose()
    const tfGlobal = tf as unknown as { disposeVariables?: () => void }
    tfGlobal.disposeVariables?.()
  }
}

/** Free the cached backend and TF handles when the worker is done. */
export async function releaseMlp(): Promise<void> {
  if (!tensorFlow) return
  try { tensorFlow.disposeVariables() } finally { tensorFlow = null }
}
