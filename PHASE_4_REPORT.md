# Phase 4 Report — Data Integrity and Advanced Intelligence

Date: 2026-12-11
Branch: `freebuff/b6d0402f3122c23c071ddcc3`
Phase 3 checkpoint: `125d4c9`
Release status: **not released**. Phase 4 work is uncommitted. Nothing was pushed or deployed.

## 1. Implemented features

- Missing-value provenance: original, current, retained, not-applicable, formula-recovered and model-estimated counts, derived from current column profiles.
- Single source of truth for missing counts: `profileMissingCells()` / `buildMissingValueBreakdown()`; the Overview card no longer uses a saved summary snapshot.
- Cell-level decisions: Keep missing, Confirm not applicable, Investigate, Defer, Clear decision, and Reject estimate, stored in a sparse ledger.
- Bulk model application respects cell decisions: not-applicable, deferred, kept or rejected cells are withheld from the estimate map.
- Masked denoising autoencoder for numeric targets, trained in the existing TensorFlow.js worker with artificial target masking, adaptive encoder/decoder, L2, dropout, early stopping, progress, cancellation and disposal.
- Autoencoder added to the candidate comparison and to override apply; it is not auto-preferred.
- Backward fill in memory and DuckDB; linear interpolation for numeric in-memory data. Both require explicit row-order confirmation.
- Quality dashboard with completeness, row uniqueness, validity, consistency, before/after counts, type counts, repeated-value columns and transformation history. No invented composite score.
- Large-file neural operations are explicitly disabled with a visible reason; statistical fills remain.
- CSV spreadsheet-formula neutralization on export without changing the internal dataset.
- New regression tests for missing provenance, cell decisions, benchmarks, integrity, backward fill and DuckDB parity.

## 2. Missing-value counter root cause and resolution

Root cause found in the UI contract, not in profiling math:

- `profileDataset` and the DuckDB profiler both compute `summary.nullCells` as the sum of column `nullCount`. That value is correct.
- The overview card trusted `profile.summary.nullCells`, a snapshot value, and therefore could display a stale or mixed original/current value after operations replaced profiles. A fully filled dataset legitimately has zero current missing cells while the original had 53; comparing those two numbers without provenance caused the reported contradiction.
- The Phase 3 zero value could not be reproduced on the current HEAD; a fresh browser import showed 53 immediately. The structural defect remained: no explicit original/current distinction.

Resolution:

- All displayed missing counts are now computed at render from current column profiles, never from the summary snapshot.
- The card shows current missing plus original and not-applicable counts.
- A provenance strip shows original, current, applicable retained, formula recovered, model estimated, not applicable and deferred counts.
- The dashboard reports before/after missing and completeness separately.
- Estimated cells and formula recoveries come from active change steps; rejected estimates subtract from the estimated total.

Browser proof: `adaptive.csv` showed card 53, columns `score` 53 (12.6%), and the provenance strip `53 original · 53 current · 53 applicable retained`. After a 53-cell autoencoder apply the strip changed to `53 original · 0 current · 53 model estimated`. After rejecting one estimate it showed `1 current missing` with the cell empty.

## 3. Cell-level decisions

- Sparse ledger keyed by column name plus row position in the current preview; only explicit decisions are stored.
- Clicking a missing or estimated cell opens the decision panel.
- Decisions: `keep`, `not-applicable`, `investigate`, `defer`, `reject`.
- Not-applicable cells are removed from the applicable-missing count and from completeness penalties.
- Bulk estimate application filters those cells before the dry run.
- Reject estimate restores the original observed/missing value for that cell through the normal history path and adds a change step.
- Reset and Start over clear the ledger. The ledger itself is not yet part of undo/redo snapshots; this is a documented limitation.

Browser proof: marking one of 53 cells not-applicable changed applicable retained from 53 to 52 and not-applicable to 1. Rejecting one autoencoder estimate produced an empty cell, 1 current missing cell, and a 54th changed-cell count (53 estimates plus the rejection).

## 4. Autoencoder architecture and limitations

Architecture:

- Input: train-only encoded predictors plus the scaled numeric target.
- Encoder: one or two dense ReLU layers selected from input width and row count.
- Latent: tanh bottleneck.
- Decoder: mirror dense layers and a linear numeric output.
- Artificial masking: 25% of training targets are set to the mean during training.
- Loss: mean squared error on the reconstructed target.
- Early stopping: 8 epochs of patience; epochs bounded by row count (30–120).
- Regularization: L2 and dropout.
- Cancellation through the worker flag; tensors and model disposed in `finally`.
- Validation uses masked validation targets; preprocessing is fit only on the training side of each fold.

Measured browser result on `adaptive.csv` (`score`, 367 observed rows):

| Method | MAE | RMSE | R² |
|---|---:|---:|---:|
| Ridge regression | 2.988 | 3.539 | 0.949 |
| Masked denoising autoencoder | 3.261 | 3.912 | 0.938 |
| Weighted KNN | 4.274 | 5.311 | 0.885 |
| Adaptive MLP | 5.022 | 6.011 | 0.853 |
| Median baseline | 13.055 | 15.779 | -0.013 |

Ridge was recommended; the autoencoder was not auto-preferred. Applying the autoencoder override estimated 53 cells; the first estimate was 27.016805352196712 and observed values stayed unchanged.

Limitations:

- **Numeric targets only.** Categorical targets are rejected by design; a mixed-type decoder was not validated reliably within budget, so it was restricted rather than shipped.
- It is a masked target-reconstruction autoencoder, not a full multi-column DAE that reconstructs every column in one model.
- It is available only for in-memory datasets.
- Autoencoder cancellation was not separately browser-tested; it shares the tested MLP worker cancellation path.

## 5. Large-file neural imputation status

**Not implemented.** This is the largest remaining gap.

- The adaptive panel, autoencoder, MLP and cell selection are hidden for `largeFileMode`.
- A visible warning explains that training would need an unbounded in-memory sample, and that median, mean, mode, grouped, forward and backward fills remain available in review.
- No partial-sample model is trained without disclosure.
- The existing 100,000-row DuckDB ridge/KNN estimate path remains and passed the scale test.
- No 100,000-row MLP/autoencoder benchmark exists; claiming parity would be false.

## 6. Actual model benchmarks

Synthetic, reproducible, randomized column names; common observations per fold; no test tuning.

| Scenario | Rows | Recommended | Key metrics |
|---|---:|---|---|
| Strong linear | 400 | Ridge | Ridge MAE 0.0024, R² 1.0000; KNN MAE 1.4364; median MAE 24.1269 |
| Independent random features | 400 | Median | Median MAE 52.8168; mean 52.7020; ridge 52.8872; KNN 60.7335 |
| Categorical label | 300 | Group-mode | Group-mode and KNN accuracy 1.0000, balanced accuracy 1.0000; mode 0.3028 |
| Grouped validation | 360 | Ridge | Ridge MAE 5.3054, R² 0.8510; KNN MAE 6.1060; median MAE 13.6743 |

Browser benchmark on real synthetic fixture: ridge 2.988 vs autoencoder 3.261, KNN 4.274, MLP 5.022, median 13.055. Simple methods won in the random and grouped cases; complexity was not rewarded.

Unit tests also cover: 15-row abstention, entirely missing target, high missingness, identifiers excluded, missingness correlation, structural missingness warning, grouped and temporal split support, and 40-feature bounded screening.

## 7. Browser training and inference timings

- Full comparison with ridge, KNN, MLP and autoencoder: **62,048 ms** (3 folds each, WebGL).
- Phase 3 comparison without the autoencoder: 25.8–26.6 s.
- Autoencoder final fit and 53-cell inference: completed inside the 35-second wait window; not separately timed.
- Ridge application: seconds; autoencoder apply dry run and confirmation: under the 35-second wait window.
- Initial JS bundle: 433.85 kB (127.76 kB gzip).
- Intelligence worker: 34.47 kB.
- TensorFlow.js remains a lazy 1.91 MB chunk.

## 8. Memory and cancellation

- Prior browser heap measurement: 4.1 MB idle, 5.4 MB after analysis, 5.1 MB after neural training.
- Scale tests: 100k-row ridge estimate 1.58 s with ~174 MB peak RSS; 1M-row streamed bundle 5.1 s with ~174 MB peak RSS.
- Autoencoder memory was not separately profiled. Model and tensors are disposed after training and on release.
- MLP cancellation was verified in Phase 3: worker stopped, no values changed, UI reset.
- Autoencoder cancellation is wired to the same flag but was not browser-verified.

## 9. Dashboard verification

Browser loaded the dashboard on a 420 × 6 fixture:

- Completeness 97.9% (53 applicable missing of 2,520 cells).
- Uniqueness 100.0%, 0 duplicate rows.
- Validity and consistency issues derived from profile issue codes.
- Before/after rows, missing, completeness, duplicate rows, estimated and recovered cells.
- Type counts and repeated-value columns.
- Active transformation history.

No composite accuracy or timeliness score is shown.

## 10. Automated test counts and exit codes

- `npm run lint`: **exit 0**
- `npx tsc -b`: **exit 0**
- `npm test`: **exit 0 — 21 files, 185 tests**
- `npm run build`: **exit 0**
- `npm run test:scale`: **exit 0**

## 11. Browser test matrix

Production-style local dev build; real browser; fixtures in `audit-fixtures/`.

| Case | Result |
|---|---|
| CSV | 6 rows × 7 columns parsed |
| TSV | 6 × 7 parsed |
| XLS (two sheets) | Worksheet options shown |
| XLSX (two sheets) | Worksheet options, header rows and preview shown |
| Flat JSON | 6 × 7 parsed |
| UTF-16 CSV | 2 rows decoded with non-ASCII names |
| Wide CSV | 20 × 300 parsed and virtualized |
| Malformed CSV | Clear unfinished-quote error |
| Empty CSV | Clear empty-file error |
| Duplicate headers | Renamed `name_2`; both values `A` and `B` preserved |
| Leading zeros after Smart Clean | `0001` preserved in preview and CSV export |
| Missing summary | 53 shown on card, ledger and column profile |
| Not-applicable cell | Counts updated, value unchanged |
| Autoencoder compare/apply | 53 estimates applied; step and estimate count shown |
| Reject estimate | Cell restored to empty; 1 current missing |
| CSV export | Downloaded, 0001/0 preserved, re-import matched |
| Duplicate-header integrity | Note disclosed the rename |
| Corpus/import errors | Clear messages, no partial dataset |

Not browser-tested: multi-sheet parse completion for both sheets, 50 MB+ completion, formula-injection CSV export, keyboard-only flow, autoencoder cancellation, XLSX/JSON re-import in this phase, undo/redo after cell rejection, 100k-row adaptive path.

## 12. Remaining bugs and limitations

- Large-file neural imputation is disabled, not implemented.
- Autoencoder is numeric-target only and target-only, not a full multi-column mixed-type DAE.
- Interpolation is in-memory only; DuckDB throws a clear unsupported message.
- Cell decision ledger is not included in undo/redo snapshots; Reset clears it.
- Reverting an estimate adds a normal history step, but the ledger still records a rejection afterwards.
- No custom validation-rule editor.
- No dedicated duplicate/outlier panel beyond existing review proposals.
- No keyboard end-to-end or screen-reader test.
- Large-file completion and 0-second ETA issue from the audit remain unverified.
- Summary "candidate duplicate keys" is approximated by columns with repeated values, not by a key-combination search.
- Autoencoder metrics vary slightly between runs due to WebGL execution.

## 13. Git status

- HEAD: `125d4c9` (Phase 3 checkpoint).
- Phase 4 changes are modified/untracked in the working tree.
- `audit-fixtures/` remains untracked.
- No push, no deploy, no production data change.

## 14. Release blockers

1. Large-file adaptive neural imputation is disabled; the brief asked for it. Either implement sampled, disclosed training or approve the explicit boundary.
2. Autoencoder supports numeric targets only and was not validated on mixed-type targets.
3. Cell decisions need undo/redo integration and a browser test for rejection plus reset.
4. 50 MB+ browser completion and cancellation still need a real test.
5. No keyboard/accessibility end-to-end run.

## 15. Exact deployment procedure

Prerequisites: Node 20+, npm, Vercel account linked to the repository. No environment variables, backend or database are required.

1. `npm ci`
2. `npm run lint && npx tsc -b && npm test && npm run build && npm run test:scale`
3. Commit the reviewed Phase 4 files. Do not add `audit-fixtures/` unless intended.
4. Push the branch and open a pull request into `main`.
5. After review and merge, Vercel deploys `main`, or run `npx vercel --prod` from the repository root with the linked project.
6. Verify the production asset hash matches the local `dist` build and confirm the deployed page shows the Phase 4 provenance strip and quality dashboard.
7. Run the browser matrix in section 11 against production before announcing release.

Do not push or deploy until the blockers in section 14 are accepted or fixed.
