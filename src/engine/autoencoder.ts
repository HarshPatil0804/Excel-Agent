import { loadTensorFlow } from './mlp'

export interface AutoencoderArchitecture {
  encoder: number[]
  latent: number
  decoder: number[]
  epochs: number
  batchSize: number
  dropout: number
  l2: number
  learningRate: number
  note: string
}

export interface AutoencoderInput {
  trainX: number[][]
  trainY: number[]
  validationX: number[][]
  validationY: number[]
  missingX: number[][]
  seed: number
  onEpoch?: (epoch: number, epochs: number, loss: number, validationLoss: number | null, backend: string) => void
  shouldStop?: () => boolean
}

export interface AutoencoderOutput {
  validationPredictions: number[]
  missingPredictions: Array<number | null>
  epochsRun: number
  bestValidationLoss: number | null
  stoppedEarly: boolean
  backend: string
  architecture: AutoencoderArchitecture
}

/**
 * Numeric-target masked denoising autoencoder.
 * The encoded target is appended to the predictors, masked during training and
 * reconstructed by the decoder. Categorical targets are intentionally unsupported
 * in this release because a mixed-type decoder cannot be validated reliably here.
 */
export function autoencoderArchitecture(dimension: number, rows: number): AutoencoderArchitecture {
  const width = Math.max(8, Math.min(64, Math.round(dimension * 1.5)))
  const latent = Math.max(2, Math.min(16, Math.round(dimension / 2)))
  return {
    encoder: dimension <= 8 ? [width] : [width, Math.max(6, Math.round(width * 0.6))],
    latent,
    decoder: dimension <= 8 ? [width] : [Math.max(6, Math.round(width * 0.6)), width],
    epochs: Math.max(30, Math.min(120, Math.round(rows / 40) + 30)),
    batchSize: Math.max(8, Math.min(64, Math.round(rows / 16))),
    dropout: 0.1,
    l2: 1e-3,
    learningRate: 0.01,
    note: 'Encoder-decoder with artificial target masking; numeric target only.',
  }
}

function withTarget(matrix: number[][], values: number[], mean: number, spread: number): number[][] {
  return matrix.map((row, index) => [...row, ((values[index] ?? mean) - mean) / spread])
}

function maskTarget(matrix: number[][], rate: number, seed: number): number[][] {
  let state = seed >>> 0
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x1_0000_0000 }
  return matrix.map((row) => {
    const copy = row.slice()
    if (random() < rate) copy[copy.length - 1] = 0
    return copy
  })
}

function blankTarget(matrix: number[][]): number[][] {
  return matrix.map((row) => [...row.slice(0, -1), 0])
}

export async function trainMaskedAutoencoder(input: AutoencoderInput): Promise<AutoencoderOutput> {
  if (input.trainX.length < 20) throw new Error('At least 20 observed rows are required for an autoencoder estimate.')
  if (!input.trainX[0]?.length) throw new Error('No usable predictor columns are available for the autoencoder.')
  if (input.trainY.length !== input.trainX.length) throw new Error('Autoencoder target and predictor counts do not match.')
  const tf = await loadTensorFlow()
  const backend = tf.getBackend()
  const mean = input.trainY.reduce((sum, value) => sum + value, 0) / input.trainY.length
  const spread = Math.sqrt(input.trainY.reduce((sum, value) => sum + (value - mean) ** 2, 0) / input.trainY.length) || 1
  const architecture = autoencoderArchitecture(input.trainX[0].length + 1, input.trainX.length)
  const trainMatrix = withTarget(input.trainX, input.trainY, mean, spread)
  const validationMatrix = withTarget(input.validationX, input.validationY, mean, spread)
  const missingMatrix = blankTarget(input.missingX)
  let xs: ReturnType<typeof tf.tensor2d> | null = null
  let ys: ReturnType<typeof tf.tensor2d> | null = null
  let vxs: ReturnType<typeof tf.tensor2d> | null = null
  let vys: ReturnType<typeof tf.tensor2d> | null = null
  let model: ReturnType<typeof tf.sequential> | null = null
  let epochsRun = 0
  try {
    xs = tf.tensor2d(maskTarget(trainMatrix, 0.25, input.seed))
    ys = tf.tensor2d(input.trainY.map((value) => (value - mean) / spread), [input.trainY.length, 1])
    vxs = tf.tensor2d(blankTarget(validationMatrix))
    vys = tf.tensor2d(input.validationY.map((value) => (value - mean) / spread), [input.validationY.length, 1])
    model = tf.sequential()
    let first = true
    for (const units of architecture.encoder) {
      model.add(tf.layers.dense({ units, activation: 'relu', ...(first ? { inputShape: [trainMatrix[0]!.length] } : {}), kernelRegularizer: tf.regularizers.l2({ l2: architecture.l2 }), kernelInitializer: tf.initializers.glorotUniform({ seed: input.seed + units }) }))
      if (architecture.dropout > 0) model.add(tf.layers.dropout({ rate: architecture.dropout, seed: input.seed + units + 7 }))
      first = false
    }
    model.add(tf.layers.dense({ units: architecture.latent, activation: 'tanh', kernelInitializer: tf.initializers.glorotUniform({ seed: input.seed + 31 }) }))
    for (const units of architecture.decoder) {
      model.add(tf.layers.dense({ units, activation: 'relu', kernelRegularizer: tf.regularizers.l2({ l2: architecture.l2 }), kernelInitializer: tf.initializers.glorotUniform({ seed: input.seed + units + 51 }) }))
    }
    model.add(tf.layers.dense({ units: 1, activation: 'linear', kernelInitializer: tf.initializers.glorotUniform({ seed: input.seed + 77 }) }))
    model.compile({ optimizer: tf.train.adam(architecture.learningRate), loss: 'meanSquaredError', metrics: ['mae'] })
    let best = Number.POSITIVE_INFINITY
    let patience = 0
    let stoppedEarly = false
    await model.fit(xs, ys, {
      epochs: architecture.epochs,
      batchSize: Math.min(architecture.batchSize, input.trainY.length),
      validationData: [vxs, vys],
      shuffle: true,
      verbose: 0,
      callbacks: {
        onEpochEnd: async (epoch, logs) => {
          epochsRun = epoch + 1
          const validationLoss = typeof logs?.val_loss === 'number' ? logs.val_loss : null
          const loss = typeof logs?.loss === 'number' ? logs.loss : Number.NaN
          if (validationLoss !== null) {
            if (validationLoss < best - 1e-5) { best = validationLoss; patience = 0 }
            else patience += 1
          }
          input.onEpoch?.(epochsRun, architecture.epochs, loss, validationLoss, backend)
          if (input.shouldStop?.()) { model!.stopTraining = true; stoppedEarly = true }
          else if (patience >= 8) { model!.stopTraining = true; stoppedEarly = true }
        },
      },
    })
    const predict = (matrix: number[][]): number[] => {
      if (!matrix.length) return []
      const tensor = tf.tensor2d(matrix)
      try {
        const output = model!.predict(tensor) as ReturnType<typeof tf.tensor>
        const values = output.arraySync() as number[][]
        return values.map((row) => (row[0] ?? Number.NaN) * spread + mean)
      } finally { tensor.dispose() }
    }
    return {
      validationPredictions: predict(blankTarget(validationMatrix)),
      missingPredictions: missingMatrix.length ? predict(missingMatrix).map((value) => Number.isFinite(value) ? value : null) : [],
      epochsRun, bestValidationLoss: Number.isFinite(best) ? best : null, stoppedEarly, backend, architecture,
    }
  } finally {
    xs?.dispose(); ys?.dispose(); vxs?.dispose(); vys?.dispose(); model?.dispose()
    const tfGlobal = tf as unknown as { disposeVariables?: () => void }
    tfGlobal.disposeVariables?.()
  }
}
