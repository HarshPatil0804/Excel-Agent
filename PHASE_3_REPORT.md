# Phase 3 Report — Adaptive Data Intelligence

Date: 2026-12-11
Branch: `freebuff/b6d0402f3122c23c071ddcc3`
Base checkpoint: `d77b930` (verified Phase 2)
Release status: local only. Phase 3 changes are **not committed**, **not pushed** and **not deployed**.

## 1. What was built

Phase 3 adds a general, domain-independent analysis and imputation layer to DataCleaner:

- Automatic feature-role discovery: numeric, categorical, temporal, identifier, and unusable roles; target suitability checks.
- Association discovery: Pearson correlation for numeric pairs and Cramér's V for categorical pairs, on bounded samples.
- Exact formula hypotheses: pairwise arithmetic/concatenation relations (`a + b = c`, `a - b = c`, `a * b = c`, `a / b = c`, `concat(a,b) = c`) with holdout validation. No column names or industries are hardcoded.
- Missingness analysis: per-column missing counts, co-missing patterns, and lift between missing indicators. Output is framed as a hypothesis, not proof of MCAR/MAR/MNAR.
- Ordering signals: monotonic/temporal sequence detection used to warn about random-split leakage.
- Model comparison for one target column: median/mean/mode baselines, ridge regression, weighted KNN, and an optional adaptive neural network (MLP).
- Train-only encoding (no validation leakage), bounded feature screening, deterministic seeds for splits and weight initializers.
- Recommendation policy: prefer the simpler model unless a complex model beats the simple baseline by a required margin (5% MAE for numeric, 3 points balanced accuracy for categorical); otherwise abstain or keep the baseline.
- Adaptive TF.js MLP: architecture chosen from data size, feature count and target type; dropout and L2; early stopping; epoch progress; cancellation; WebGL with CPU fallback; explicit tensor/model disposal.
- Analyst tools: exact formula recovery and find/replace with preview, match count, scoped columns, and undo through the existing change history.
- UI: Adaptive Imputation panel (analysis, predictors, patterns, formulas, method comparison, estimate preview, accept/cancel) and a compact Find/Replace panel, both inside the existing workspace.

Missing values are still changed only after the analyst confirms a dry-run decision. Estimated cells flow through the existing risky-decision, history, and export path.

## 2. Architecture and files

New:

- `src/engine/intelligence.ts` — discovery, encoders, metrics, candidate evaluation, missing-value prediction, architecture selection.
- `src/engine/mlp.ts` — lazy TensorFlow.js import, backend selection, training loop, early stopping, cleanup.
- `src/workers/intelligence.worker.ts` — analysis, evaluation, and on-demand prediction for a selected method; progress/cancel messages.
- `src/engine/analystTools.ts` — pure find/replace preview and apply helpers.
- `src/components/imputation/AdaptiveImputationPanel.tsx` — comparison and apply UI.
- `src/components/imputation/FindReplacePanel.tsx` — find/replace UI.
- `src/engine/intelligence.test.ts` (13 tests), `src/engine/analystTools.test.ts` (4 tests).

Changed:

- `src/engine/exactDerivation.ts` — generic `formulaOperator`/`formulaTarget` derivation instead of a one-off decision type.
- `src/engine/riskyDecisions.ts`, `src/engine/riskySql.ts` — operator-aware formula recovery in both in-memory and DuckDB paths.
- `src/components/upload/DataWorkspace.tsx` — panel mounting, apply handlers, fallback clean result before Smart Clean.
- `vite.config.ts` — ES module worker output so worker code splitting builds.
- `package.json` / lockfile — `@tensorflow/tfjs@4.22.0`.

## 3. Reused code

- Profiling and type inference from Phase 1/2.
- Existing risky-decision dialog, dry-run, change history, undo, and export.
- Existing Smart Clean proposal pipeline; Phase 3 panels work with or without a Smart Clean run.
- Existing DuckDB path for profiling/cleaning; formula recovery works in both engines.
- Existing test setup and scale-test harness.

## 4. Measured results (real runs)

Browser fixtures: `audit-fixtures/adaptive.csv` (420 rows, 53 missing target cells) and `audit-fixtures/formula-recovery.csv`.

Model comparison on `score` (browser, final build, 367 observed training rows):

| Method | MAE | RMSE | R² |
|---|---:|---:|---:|
| Ridge regression | 2.988 | 3.539 | 0.949 |
| Weighted KNN | 4.274 | 5.311 | 0.885 |
| Adaptive MLP | 5.179 | 6.224 | 0.842 |
| Median baseline | 13.055 | 15.779 | -0.013 |
| Mean baseline | 13.073 | 15.703 | -0.003 |

Recommendation: **ridge regression** (77.1% MAE reduction vs median). The MLP did not beat the baseline margin, so it was not recommended. This is the intended behavior.

Other browser checks:

- Adaptive neural training ran in the worker with the **WebGL** backend across 3 folds.
- Overriding the recommendation and applying the MLP produced 53 estimates, step label `fill-missing · mlp · MAE 5.179`; observed values were unchanged.
- Applying ridge produced 53 estimates, observed values unchanged, undo restored the data.
- Formula recovery found `total = alpha × beta` (67 held-out rows, maximum error 0) and applied the values `1, 4, 9`.
- Find/replace preview found 84 matches in `note`; apply changed only that column; undo restored it.
- Cancelling during MLP training stopped the worker, showed “Neural training cancelled. No values were changed.” and left the dataset unchanged.
- Re-import and export paths were exercised in Phase 2; Phase 3 estimates use the same change/export path. A dedicated Phase 3 export round-trip was **not** re-run.

Unit tests (synthetic, no real personal data):

- Linear and noisy numeric recovery; categorical recovery with balanced accuracy above 0.8.
- Identifier exclusion, missingness correlation detection, no-relationship abstention.
- Exact formula discovery and rejection of invalid formulas.
- Tiny dataset abstention and entirely missing target abstention.
- Group-aware validation and bounded high-dimensional screening (40 features).
- Metrics and MLP architecture bounds.

## 5. Timings and memory

- Full comparison in browser: **25.8–26.6 s** on the final build (3 MLP folds plus final fit), earlier runs 18.9–22.3 s.
- Initial main bundle: **422.69 kB** (124.82 kB gzip).
- Intelligence worker: **28.69 kB**.
- TensorFlow.js is a lazy chunk of **1.91 MB**; it is not loaded until a model comparison starts.
- Browser JS heap (Chromium `performance.memory`): 4.1 MB before load, 5.4 MB after analysis, 5.1 MB after training (GC reduced it).
- Scale harness: 100k-row estimate peak RSS ~177 MB, 1M-row streaming bundle peak RSS ~179 MB, bundle 4.39 s.
- No deep heap profile or long-running memory-leak test was done.

## 6. Tests and checks

- `npm run lint`: 0
- `npx tsc -b`: 0
- `npm test`: **173/173 passing**, 18 files
- `npm run build`: 0
- `npm run test:scale`: 0

## 7. Limitations and honest gaps

- **Large-file mode:** adaptive neural analysis is hidden for `dataset.largeFileMode`; no DuckDB neural training or neural apply. Formula recovery and find/replace are available through existing paths.
- **Cell-level decisions:** no UI yet for “investigate”, “decide later”, “confirm not applicable”, or “remove selected observations” per cell. Decisions are per column/method.
- **Type conversion and validation rules:** no dedicated UI for explicit type conversion or custom validation rules. Existing profiling issues remain read-only suggestions.
- **Duplicates/outliers:** dedicated panels were not added; existing Smart Clean proposals still handle them.
- **Statistical claims:** missingness output is a hypothesis. The app does not claim proof of MCAR, MAR or MNAR.
- **Model quality:** MLP metrics vary between runs (WebGL nondeterminism; observed MAE ~4.9–5.2). Seeds cover splits and initializers only.
- **Formula search:** bounded to pairs and simple operators; no multi-column algebra, coefficients, or expression search.
- **Neural scope:** MLP runs in memory only, with a 1.9 MB lazy download and no WebGPU/WASM backend.
- **Summary inconsistency:** the workspace summary card showed `Missing values 0` while the column profile and adaptive analysis found 53 missing cells for the same file. This was observed but not diagnosed or fixed in Phase 3.

## 8. Phase 4 tasks

1. Cell-level missing-value review queue (investigate, defer, not applicable, remove observation) with audit trail.
2. Explicit type conversion and user-defined validation rules, applied through the same dry-run/history path.
3. Dedicated duplicate and outlier review tools with accept/reject per group.
4. DuckDB-compatible neural or out-of-core imputation for large files, or a documented hard boundary in the UI.
5. Export round-trip test that proves estimated values and labels survive CSV/XLSX/JSON re-import.
6. Diagnose and fix the missing-count summary inconsistency.
7. Optional MICE/autoencoder comparison, still gated by simple-baseline margins.
8. Broader browser matrix (Firefox/Safari WebGL fallback) and a memory soak test.

## 9. Git and release status

- Phase 2 checkpoint: `d77b930`.
- Phase 3: uncommitted working-tree changes plus new untracked source and test files.
- No push, no deploy, no production data changes.
- `audit-fixtures/` and browser evidence are untracked.
