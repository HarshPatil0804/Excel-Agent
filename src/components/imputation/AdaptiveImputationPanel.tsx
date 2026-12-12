import { useEffect, useMemo, useRef, useState } from 'react'
import type { ColumnProfile, DataRow, InferredType } from '../../types'
import type { CandidateResult, DatasetIntelligence, FormulaHypothesis, SelectionResult } from '../../engine/intelligence'

export interface AdaptiveEstimate { rowIndex: number; value: number | string; uncertainty?: number }

export interface AdaptiveApplyRequest {
  column: string
  estimates: AdaptiveEstimate[]
  method: string
  validation: string
  targetType: InferredType
}

interface EvaluationResult {
  analysis: DatasetIntelligence
  selection: Omit<SelectionResult, 'encoder'>
  estimates: AdaptiveEstimate[]
  architecture: { hidden: number[]; epochs: number; batchSize: number; dropout: number; reason: string } | null
  backend: string
  trainRows: number
  missingRows: number
  elapsedMs: number
  limitation: string
}

interface Props {
  rows: DataRow[]
  columns: ColumnProfile[]
  protectedColumns: string[]
  onApply: (request: AdaptiveApplyRequest) => void
  onRecover: (formula: FormulaHypothesis) => void
}

const operatorLabel: Record<FormulaHypothesis['operator'], string> = { add: '+', subtract: '−', multiply: '×', divide: '÷', ratio: '/', percent: '% of' }

const metricText = (candidate: CandidateResult): string => {
  if (candidate.metrics.kind === 'numeric') {
    return `MAE ${candidate.metrics.mae.toFixed(3)} · RMSE ${candidate.metrics.rmse.toFixed(3)} · R² ${candidate.metrics.r2 === null ? 'n/a' : candidate.metrics.r2.toFixed(3)}`
  }
  return `Accuracy ${(candidate.metrics.accuracy * 100).toFixed(1)}% · Balanced ${(candidate.metrics.balancedAccuracy * 100).toFixed(1)}% · F1 ${candidate.metrics.macroF1.toFixed(3)}`
}

export function AdaptiveImputationPanel({ rows, columns, protectedColumns, onApply, onRecover }: Props) {
  const workerRef = useRef<Worker | null>(null)
  const requestRef = useRef('')
  const [analysis, setAnalysis] = useState<DatasetIntelligence | null>(null)
  const [analysePending, setAnalysePending] = useState(false)
  const [target, setTarget] = useState('')
  const [strategy, setStrategy] = useState<'random' | 'group' | 'time'>('random')
  const [groupColumn, setGroupColumn] = useState('')
  const [evaluating, setEvaluating] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<EvaluationResult | null>(null)
  const [selectedMethod, setSelectedMethod] = useState('')
  const [applying, setApplying] = useState(false)
  const pendingApplyRef = useRef<{ method: string; validation: string } | null>(null)
  const targetColumnRef = useRef<ColumnProfile | null>(null)
  const onApplyRef = useRef(onApply)
  onApplyRef.current = onApply

  useEffect(() => {
    const worker = new Worker(new URL('../../workers/intelligence.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
      const message = event.data
      if (message.requestId !== requestRef.current) return
      if (message.type === 'analysis') {
        setAnalysis(message.analysis as DatasetIntelligence); setAnalysePending(false); setError('')
        return
      }
      if (message.type === 'progress') {
        const epoch = Number(message.epoch ?? 0); const total = Number(message.totalEpochs ?? 0)
        setProgress(`${String(message.phase ?? 'working').replaceAll('-', ' ')}${epoch ? ` · epoch ${epoch}${total ? ` of ${total}` : ''}` : ''}${message.backend ? ` · ${String(message.backend)}` : ''}${message.validationLoss ? ` · validation loss ${Number(message.validationLoss).toFixed(4)}` : ''}`)
        return
      }
      if (message.type === 'result') {
        setResult(message as unknown as EvaluationResult)
        setSelectedMethod((message.selection as EvaluationResult['selection']).recommended ?? '')
        setEvaluating(false); setProgress(''); setError('')
        return
      }
      if (message.type === 'predictions') {
        const pending = pendingApplyRef.current
        pendingApplyRef.current = null
        const estimates = (message.estimates ?? []) as EvaluationResult['estimates']
        if (pending && estimates.length && targetColumnRef.current) {
          onApplyRef.current({ column: targetColumnRef.current.name, estimates, method: pending.method, validation: pending.validation, targetType: targetColumnRef.current.inferredType })
        }
        setApplying(false); setProgress('')
        return
      }
      if (message.type === 'error') { setError(String(message.message ?? 'The local analysis failed.')); setEvaluating(false); setAnalysePending(false); setApplying(false); setProgress('') }
    }
    worker.onerror = () => { setError('The local intelligence worker stopped unexpectedly.'); setEvaluating(false); setAnalysePending(false) }
    return () => { worker.terminate(); workerRef.current = null }
  }, [])

  const missingColumns = useMemo(() => (analysis?.features ?? columns.map((column) => ({ name: column.name, missingCount: column.nullCount, missingPercent: column.nullPercent, role: (column.inferredType === 'text' ? 'text' : 'numeric') as DatasetIntelligence['features'][number]['role'], suitablePredictor: false, reason: '', type: column.inferredType, uniqueCount: column.uniqueCount, uniqueRatio: 0, constant: false, nearConstant: false, highCardinality: false }))).filter((feature) => feature.missingCount > 0 && feature.role !== 'identifier' && feature.role !== 'constant'), [analysis, columns])
  const candidates = useMemo(() => (analysis?.features ?? []).filter((feature) => feature.suitablePredictor && !protectedColumns.includes(feature.name) && !columns.find((column) => column.name === feature.name)?.issues.some((issue) => issue.code === 'identifier-column')).map((feature) => feature.name), [analysis, columns, protectedColumns])
  const groupChoices = useMemo(() => (analysis?.features ?? []).filter((feature) => ['categorical', 'boolean', 'temporal'].includes(feature.role) && !protectedColumns.includes(feature.name)).map((feature) => feature.name).slice(0, 12), [analysis, protectedColumns])
  const targetColumn = columns.find((column) => column.name === target)
  targetColumnRef.current = targetColumn ?? null
  const recommendation = result?.selection.candidates.find((candidate) => candidate.id === selectedMethod) ?? null
  const chosenEstimates = result?.estimates ?? []

  const runAnalysis = () => {
    if (!workerRef.current) return
    const requestId = crypto.randomUUID(); requestRef.current = requestId
    setAnalysePending(true); setError(''); setResult(null); setTarget('')
    workerRef.current.postMessage({ type: 'analyze', requestId, rows, columns })
  }

  const runEvaluation = () => {
    if (!workerRef.current || !targetColumn) return
    if (strategy === 'group' && !groupColumn) { setError('Choose a grouping column before using group-aware validation.'); return }
    const requestId = crypto.randomUUID(); requestRef.current = requestId
    setEvaluating(true); setError(''); setResult(null); setProgress('Screening simple baselines and preparing the neural candidate…')
    workerRef.current.postMessage({ type: 'evaluate', requestId, rows, columns, target: targetColumn.name, targetType: targetColumn.inferredType, features: candidates.slice(0, 16), strategy, ...(groupColumn ? { groupColumn } : {}), seed: 20261112 })
  }

  const cancel = () => {
    if (!workerRef.current) return
    workerRef.current.postMessage({ type: 'cancel', requestId: requestRef.current })
    workerRef.current.terminate()
    const replacement = new Worker(new URL('../../workers/intelligence.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = replacement
    setEvaluating(false); setAnalysePending(false); setProgress(''); setError('Neural training cancelled. No values were changed.')
  }

  const accept = () => {
    if (!workerRef.current || !result || !recommendation || !targetColumn || !chosenEstimates.length) return
    const candidate = result.selection.candidates.find((item) => item.id === selectedMethod) ?? recommendation
    const baseline = result.selection.candidates.find((item) => item.id === 'median' || item.id === 'mode')
    const validation = candidate.metrics.kind === 'numeric'
      ? { kind: 'numeric', sampleCount: candidate.metrics.rows, repeats: 3, modelMae: candidate.metrics.mae, baselineMae: baseline?.metrics.kind === 'numeric' ? baseline.metrics.mae : Number.NaN, modelMape: null, baselineMape: null, model: candidate.id }
      : { kind: 'categorical', sampleCount: candidate.metrics.rows, repeats: 3, modelAccuracy: candidate.metrics.accuracy, baselineAccuracy: baseline?.metrics.kind === 'categorical' ? baseline.metrics.accuracy : 0, groupingColumn: null, model: candidate.id }
    if (selectedMethod !== result.selection.recommended) {
      pendingApplyRef.current = { method: selectedMethod, validation: JSON.stringify(validation) }
      const requestId = crypto.randomUUID(); requestRef.current = requestId
      setApplying(true); setProgress(`Preparing ${candidate.label} estimates…`)
      workerRef.current.postMessage({ type: 'predict', requestId, rows, columns, target: targetColumn.name, targetType: targetColumn.inferredType, features: candidates.slice(0, 16), method: selectedMethod, seed: 20261112 })
      return
    }
    onApply({ column: targetColumn.name, estimates: chosenEstimates, method: candidate.id, validation: JSON.stringify(validation), targetType: targetColumn.inferredType })
  }

  return (
    <section className="smart-clean-card" aria-label="Adaptive missing-value analysis">
      <div className="section-heading"><div><p className="eyebrow">ADAPTIVE DATA INTELLIGENCE</p><h2>Analyze missing values</h2><p>Discover feature roles, missingness patterns and candidate formulas. Compare statistical, machine-learning and neural estimates on masked observed values. Nothing is applied without your confirmation.</p></div><div className="history-actions"><button className="secondary-button" onClick={runAnalysis} disabled={analysePending || evaluating}>{analysePending ? 'Analyzing…' : analysis ? 'Refresh analysis' : 'Analyze dataset'}</button>{evaluating && <button className="secondary-button" onClick={cancel}>Cancel training</button>}</div></div>
      {error && <p className="decision-error" role="status">{error}</p>}
      {progress && <p className="operation-progress" role="status">{progress}</p>}
      {analysis && (
        <div className="adaptive-analysis">
          <p className="memory-note">Examined {analysis.examinedRows.toLocaleString()} rows. {candidates.length} candidate predictor{candidates.length === 1 ? '' : 's'}. Identifiers, constants and protected columns are excluded.</p>
          <div className="adaptive-grid">
            <div>
              <h3>Missing columns</h3>
              {missingColumns.length ? <ul className="fill-column-summary">{missingColumns.map((feature) => <li key={feature.name}><strong>{feature.name}</strong> · {feature.missingPercent.toFixed(1)}% missing ({feature.missingCount.toLocaleString()}) · {feature.role}{protectedColumns.includes(feature.name) ? ' · protected' : ''}</li>)}</ul> : <p>No missing values are eligible for analysis.</p>}
              {missingColumns.length > 0 && <div className="adaptive-controls">
                <label>Target column<select value={target} onChange={(event) => setTarget(event.target.value)}><option value="">Choose a column</option>{missingColumns.map((feature) => <option key={feature.name} value={feature.name}>{feature.name}</option>)}</select></label>
                <label>Validation strategy<select value={strategy} onChange={(event) => setStrategy(event.target.value as 'random' | 'group' | 'time')}><option value="random">Random holdouts</option><option value="group">Group-aware (confirmed groups)</option><option value="time">Time order (confirmed)</option></select></label>
                {strategy === 'group' && <label>Group column<select value={groupColumn} onChange={(event) => setGroupColumn(event.target.value)}><option value="">Choose a group</option>{groupChoices.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>}
                <button className="browse-button" onClick={runEvaluation} disabled={!target || evaluating}>{evaluating ? 'Comparing…' : 'Compare methods'}</button>
              </div>}
              {analysis.ordering.length > 0 && <p className="memory-note">Row-order signals (unconfirmed): {analysis.ordering.map((item) => item.column).join(', ')}. Sequence methods stay disabled until you confirm the order in the validation strategy.</p>}
            </div>
            <details className="advanced-details">
              <summary>Predictors, patterns and candidate formulas</summary>
              <div className="advanced-body">
              <p className="memory-note">Best associations: {analysis.associations.slice(0, 4).map((item) => `${item.left} ↔ ${item.right} (${item.measure} ${item.score.toFixed(2)})`).join(' · ') || 'none above threshold'}.</p>
              {analysis.missingness.length > 0 && <ul className="fill-column-summary">{analysis.missingness.slice(0, 4).map((pattern, index) => <li key={index}><strong>{pattern.columns.join(' + ')}</strong> · lift {pattern.lift.toFixed(2)} · {pattern.hypothesis}</li>)}</ul>}
              {analysis.formulas.length > 0 && <div><h3>Candidate exact formulas</h3><ul className="fill-column-summary">{analysis.formulas.slice(0, 4).map((formula, index) => <li key={index}><strong>{formula.target}</strong> = {formula.left} {operatorLabel[formula.operator]} {formula.right} · {formula.validationSupport} held-out rows · max error {(formula.maxRelativeError * 100).toExponential(2)}%{formula.exact ? '' : ' · not exact'}{formula.exact && <button className="secondary-button" onClick={() => onRecover(formula)}>Preview confirmed recovery</button>}<small>{formula.note}</small></li>)}</ul></div>}
              </div>
            </details>
          </div>
          <small>{analysis.limitations.join(' ')}</small>
        </div>
      )}
      {result && (
        <div className="adaptive-result">
          <h3>Model comparison for {result.selection.target}</h3>
          <p>{result.selection.explanation}</p>
          <table className="simple-table"><thead><tr><th>Method</th><th>Validation metrics</th><th>Selected</th></tr></thead><tbody>{result.selection.candidates.map((candidate) => <tr key={candidate.id}><td>{candidate.label}{candidate.id === 'mlp' ? ` (${result.architecture?.hidden.join('×') ?? 'adaptive'})` : ''}</td><td>{metricText(candidate)}</td><td><input type="radio" name="adaptive-method" checked={selectedMethod === candidate.id} onChange={() => setSelectedMethod(candidate.id)} aria-label={`Use ${candidate.label}`} />{result.selection.recommended === candidate.id ? ' Recommended' : ''}</td></tr>)}</tbody></table>
          <p className="memory-note">{result.trainRows.toLocaleString()} observed training rows · {result.missingRows.toLocaleString()} missing cells · {result.elapsedMs.toLocaleString()} ms · backend {result.backend}. {result.limitation}</p>
          {result.architecture && <p className="memory-note">Adaptive network: {result.architecture.hidden.join(' → ')} hidden units · {result.architecture.epochs} epoch budget · dropout {result.architecture.dropout} · {result.architecture.reason}</p>}
          {chosenEstimates.length > 0 ? <div><h3>Estimated values preview</h3><p className="memory-note">Showing {Math.min(10, chosenEstimates.length)} of {chosenEstimates.length.toLocaleString()} missing cells. Original observed values are never changed.</p><ul className="fill-column-summary">{chosenEstimates.slice(0, 10).map((estimate) => <li key={estimate.rowIndex}>Row {estimate.rowIndex + 1}: {String(estimate.value)}</li>)}</ul><button className="browse-button" onClick={accept} disabled={applying}>{applying ? 'Preparing estimates…' : `Review and apply ${recommendation?.label ?? 'selected method'}`}</button></div> : result.selection.recommended === null ? <p>No method has enough evidence. The system abstains and leaves values unchanged.</p> : <p>No missing values could be predicted for this target.</p>}
          <small>Validation limitation: {result.selection.validationLimitation}</small>
        </div>
      )}
      <small>Training and inference run in a local worker. TensorFlow.js is loaded only when neural comparison starts. No data leaves this browser.</small>
    </section>
  )
}
