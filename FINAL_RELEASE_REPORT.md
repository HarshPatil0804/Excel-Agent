# Final Release Report — DataCleaner Phase 5

> **Phase 6 update (2026-12-12):** The security blockers in this report are resolved. Production and development dependency audits now report zero vulnerabilities. `xlsx` moved to official SheetJS 0.20.3, `zod` moved to 4.6.7, the unused ECharts dependency was removed and Vitest moved to 5.1.2. The Phase 6 [SECURITY_RELEASE_REPORT.md](./SECURITY_RELEASE_REPORT.md) supersedes the NO-GO below with a GO for public release, subject to its documented limits.

Date: 2026-12-12  
Branch: `freebuff/b6d0402f3122c23c071ddcc3`  
Release commit: `4260442`  
Previous checkpoint: Phase 4 `e864ba4`, Phase 3 `125d4c9`  
Original release recommendation: **NO-GO** (superseded by the Phase 6 security report).

Nothing was pushed or deployed. Production still runs an older build.

## 1. Final feature matrix

| Capability | Status | Notes |
|---|---|---|
| CSV / TSV import | Implemented, verified | UTF-8, UTF-16, Windows-1252 fallback, delimiter detection |
| XLS / XLSX import | Implemented, verified | Whole workbook in memory; sheet selection |
| JSON import | Implemented, verified | One-level flattening |
| CSV / TSV export | Implemented, verified | Formula leaders neutralized; BOM option |
| XLSX export | Implemented, verified | 1,048,576-row worksheet limit |
| JSON / JSON Lines export | Implemented, verified | JSON Lines for large files |
| ZIP bundle and reports | Implemented, verified | Bundle, Markdown, printable HTML |
| Local profiling and data preview | Implemented, verified | Up to 1,000 preview rows, virtualized table |
| Deterministic Smart Clean | Implemented, verified | Low-risk rules automatic; risky rules are proposals |
| Protected columns and scopes | Implemented, verified | Global protected-column path |
| Find and replace | Implemented, unit-tested | Browser flow not re-run in Phase 5 |
| Duplicate and outlier review | Implemented, tested | Dry run and confirmation |
| Missing-value preservation | Implemented, verified | Missing stays missing by default |
| Missing-value provenance | Implemented, verified | Original, current, retained, not applicable, recovered, estimated |
| Cell decisions | Implemented, verified | Keep, not applicable, investigate, defer, clear |
| Reject estimate | Implemented, verified | Returns cell to empty; one undo restores estimate |
| Statistical fills | Implemented, verified | Median, mean, mode, constant, grouped |
| Forward / backward fill | Implemented, verified | Requires row-order confirmation |
| Linear interpolation | Implemented, unit-tested | In-memory only |
| Formula recovery | Implemented, tested | Exact derivation only; estimates are not used |
| Weighted KNN | Implemented, verified | Numeric and categorical |
| Ridge regression | Implemented, verified | Numeric |
| Numeric MLP | Implemented, verified | Numeric target only |
| Masked autoencoder | Implemented, verified | Numeric target only; never auto-preferred |
| Adaptive model selection | Implemented, verified | Seeded folds, abstention, complexity penalty |
| Large-file statistical and KNN/ridge path | Implemented, verified | DuckDB-WASM |
| Large-file neural imputation | **Not implemented** | Explicitly disabled with explanation |
| Cell-level undo / redo / reset | Implemented, verified | Values and decision metadata restored together |
| Quality dashboard | Implemented, verified | No invented composite score |
| Transformation history | Implemented, verified | Includes cell decisions and rejections |
| Custom validation rules | **Not implemented** | Read-only profile checks only |
| Recipes | Implemented, tested | Local IndexedDB JSON |
| Keyboard-only full workflow | **Not fully verified** | Labels and tab order checked only |
| Formula-injection export guard | Implemented, unit-tested | Not browser-tested in Phase 5 |

## 2. Implemented and verified in Phase 5

- Reviewed and committed all Phase 4 work as `e864ba4`.
- Added a sparse per-step `historyCellDecisions` array aligned with row and profile snapshots.
- Cell decisions now create transformation-history steps. Undo, redo and reset restore both values and decision metadata.
- Rejecting an estimate and recording the rejection is one step. One undo restores the estimated value and clears the rejection.
- Ridge estimates now expose the Reject estimate action; the previous label check only recognized autoencoder and MLP labels.
- Cancelled training now runs model disposal before reporting the error.
- Verified 189 tests in 22 files, lint, TypeScript, production build and scale tests.
- Verified a 54.3 MB, 340,000-row DuckDB large-file import, Smart Clean and CSV export.
- Verified exact 1,000,000-row completion, Smart Clean and export on the in-memory path.
- Verified ZIP, Markdown, HTML and XLSX downloads.
- Checked every visible input, select and button has an accessible name on the tested page.

## 3. Resolved release blockers

- Phase 4 work was uncommitted. It is now in `e864ba4`.
- Cell decisions were outside undo/redo. They are now in history.
- Rejecting one estimate left the rejection as a second history step. It is now atomic.
- Ridge estimates had no Reject estimate button.
- A cancelled training run left TensorFlow resources allocated until another operation. The error path now disposes the model.
- Missing-value counts came from a stale profile snapshot. Counts come from current profiles.
- CSV export allowed formula-leading cells. They are neutralized on export.
- Header collisions were not preserved. Duplicate headers are renamed and both values are kept.

## 4. Remaining limitations and blockers

1. ~~High-severity `xlsx` advisory with no npm fix.~~ Resolved in Phase 6 with SheetJS 0.20.3 from the official distribution.
2. **Large-file neural imputation is not implemented.** MLP, autoencoder, adaptive comparison and cell selection are disabled for DuckDB-backed files. The UI explains why.
3. **No custom validation-rule editor.**
4. **1,000,000-row in-memory work is memory-heavy.** Peak JavaScript heap was about 980 MB. This is not safe on low-memory devices.
5. **Autoencoder is numeric-only.** Categorical autoencoding was not validated reliably and was not shipped.
6. **The 50 MB+ browser test generated its file in the browser.** The remote harness refuses file transfers over 50 MB; re-import of a 50 MB+ export was not tested.
7. **Full keyboard-only workflow and screen-reader flow are not verified.**
8. **DAE-only cancellation was not isolated.** Cancellation was measured on the combined comparison run.
9. ~~Zod and ECharts advisories remain.~~ Resolved in Phase 6: Zod 4.6.7 installed and the unused ECharts package removed.
10. **No 50 MB+ Excel test.** Excel cannot be streamed and can exhaust memory.
11. **JSON re-import and multi-sheet parse completion were verified in Phase 4, not re-run in Phase 5.**

## 5. Actual model benchmark results

Reproducible synthetic tests. Random column names. Identical held-out observations within each scenario. Metrics are from the latest run.

| Scenario | Rows scored | Recommended | Models and metrics |
|---|---:|---|---|
| Strong linear | 386 | Ridge | Ridge MAE 0.00242, R² 0.99999999; KNN MAE 1.4364; median MAE 24.1269; mean MAE 24.1726 |
| Independent random features | 382 | Median | Median MAE 52.8168; mean 52.7020; ridge 52.8872; KNN 60.7335 |
| Categorical labels | 284 | Group mode | Group mode and KNN accuracy 1.0000; mode accuracy 0.3028 |
| Grouped validation | 327 | Ridge | Ridge MAE 5.3054, R² 0.8510; KNN MAE 6.1060; median MAE 13.6743; 3 folds |

Browser comparison on `adaptive.csv`, target `score`, 367 observed rows:

| Method | MAE | RMSE | R² |
|---|---:|---:|---:|
| Ridge regression | 2.988 | 3.539 | 0.949 |
| Masked autoencoder | 3.261 | 3.912 | 0.938 |
| Weighted KNN | 4.274 | 5.311 | 0.885 |
| Adaptive MLP | 5.022 | 6.011 | 0.853 |
| Median baseline | 13.055 | 15.779 | -0.013 |

Ridge was recommended. The system abstained or chose a simple method in the random-feature and tiny-data tests. No model was tuned on final test observations.

## 6. Large-file browser benchmarks

| Workload | Rows | Columns | Size | Result |
|---|---:|---:|---:|---|
| In-memory parse and profile | 100,000 | 5 | 4.0 MB | 11.9 s |
| In-memory Smart Clean | 100,000 | 5 | 4.0 MB | 11.2 s |
| In-memory parse and profile | 1,000,000 | 6 | 46.4 MB | about 158 s |
| In-memory Smart Clean | 1,000,000 | 6 | 46.4 MB | about 152 s; peak JS heap about 980 MB |
| In-memory CSV export | 1,000,000 | 6 | — | 4.8 s |
| DuckDB large-file Smart Clean | 340,000 | 7 | 54.3 MB | 25.0 s |
| DuckDB CSV export | 340,000 | 7 | 54.3 MB | 5.8 s |
| Model comparison with autoencoder | 420 total, 367 observed | — | 1.2 KB fixture | about 62 s |
| Cancel training to responsive UI | — | — | — | about 0.79–0.81 s |

Exact row and column counts were confirmed: 100,000 × 5, 1,000,000 × 6, 340,000 × 7. Leading zeros survived (`0000000`, `00100000`). Duplicate headers were checked in Phase 4 (`name`, `name_2`; both values kept). Long integers have dedicated integrity tests.

The 1,000,000-row file was not large-file mode because it was 46.4 MB. The 54.3 MB file exercised DuckDB large-file mode. The machine-transfer limit prevented a >50 MB Playwright upload, so the 54.3 MB file was built in the browser and dispatched to the file input. Parsing time for that file was not isolated because it overlapped the wait between test calls.

## 7. Automated checks

Run on 2026-12-12 from commit `4260442`:

| Command | Result | Exit code |
|---|---|---:|
| `npm run lint` | No findings | 0 |
| `npx tsc -b` | No errors | 0 |
| `npm test` | 189 tests, 22 files passed | 0 |
| `npm run build` | Production build passed | 0 |
| `npm run test:scale` | 3 scenarios passed (100k estimate, 1M bundle, 1M ridge); 2 tests skipped by design per run | 0 |

Scale metrics: 100,000-row ridge/KNN estimate test about 1.58 s earlier and about 2.67 s in this run; 1,000,000-row ZIP bundle 8.65 s, 174.5 MB peak RSS, 212 chunks.

Build sizes: main application chunk 1,913.71 kB (gzip 128.31 kB for the smaller entry chunk; the large chunk is the lazy TensorFlow application chunk), parse worker 739.71 kB, DuckDB worker 844.64 kB, DuckDB WASM 39.36 MB. TensorFlow remains a lazy-loaded chunk.

## 8. Browser verification matrix

| Area | Result |
|---|---|
| CSV import and profile | Verified |
| TSV import | Verified in Phase 4 |
| XLS and XLSX import | Verified in Phase 4 |
| Multiple Excel sheets | Verified in Phase 4 |
| JSON import | Verified in Phase 4 |
| UTF-16 import | Verified in Phase 4 |
| Empty and malformed files | Verified in Phase 4; clear errors |
| 300-column wide CSV | Verified in Phase 4 |
| Duplicate headers | Verified in Phase 4 |
| 100,000 rows | Verified in Phase 5 |
| 1,000,000 rows | Verified in Phase 5; slow and memory-heavy |
| 54.3 MB / 340,000 rows, DuckDB | Verified in Phase 5 |
| Smart Clean | Verified |
| Statistical imputation | Verified |
| Ridge and autoencoder application | Verified |
| Model comparison and analyst override | Verified |
| Individual cell decisions | Verified in Phase 5 |
| Reject estimate | Verified in Phase 5 |
| Cell undo, redo and reset | Verified in Phase 5 |
| Formula recovery | Unit-tested; browser flow not re-run |
| Find and replace | Unit-tested; browser flow not re-run |
| Duplicate and outlier management | Tested; not re-run in Phase 5 |
| Recipes | Tested in earlier phases |
| CSV export and re-import | Verified in Phase 4 |
| XLSX, ZIP, Markdown, HTML export | Verified in Phase 5 |
| 50 MB+ export re-import | Blocked by the 25 MB download-copy limit |
| Keyboard tab order and accessible names | Partially verified; full keyboard workflow not tested |
| Training cancellation | Verified; no partial predictions, dataset unchanged, restart works |
| Cancellation during preprocessing, validation, prediction, preview | Not separately timed |
| Error recovery | Verified for malformed imports in Phase 4 |

Cancellation details: three repeated comparison runs cancelled after 2.5 s each returned control in 791–802 ms. No result was applied. Starting a new comparison after cancellation worked. JS heap rose from 14.60 MB to 15.81 MB over three cycles before the disposal patch; after the patch, models are released on the error path, but a fresh heap measurement was not repeated.

## 9. Security and privacy review

- **No back end and no dataset transmission.** Source search found no `fetch`, `XMLHttpRequest`, `sendBeacon` or `WebSocket`.
- There are no API keys or secrets in the source or environment files.
- The preview host records a Cloudflare RUM request without dataset content; this is hosting telemetry, not application telemetry.
- React escapes cell text; no `dangerouslySetInnerHTML` path renders uploaded values.
- CSV export prefixes formula leaders (`=`, `+`, `-`, `@`, tab, carriage return) with an apostrophe. It preserves leading zeros, zero and `false`. Unit-tested, not browser-tested in Phase 5.
- Parsers run in workers with schema validation. Malformed imports produce errors rather than crashes in tested cases.
- The application never rejects a file by size. Memory exhaustion remains possible, especially for Excel and 1M+ in-memory datasets.
- `.xlsx` parsing is exposed to two high-severity SheetJS advisories with no npm fix. This is the main security blocker.
- Zod is now 4.6.7 and the unused ECharts dependency was removed. Both advisories are resolved; production audit is clean.
- Undo history retains row snapshots. For 1M rows this adds substantial memory; no hard memory cap exists.

## 10. Git commit history

```
4260442 Make cell decisions undoable and document verified limits
e864ba4 Add Phase 4 integrity, provenance and masked autoencoder
125d4c9 Add adaptive intelligence, formula recovery and analyst tools
d77b930 task 3: phase 2 data integrity checkpoint
7cb70c4 task 2: money and mojibake
```

Phase 4 was reviewed as a 19-file, 876-insertion change and committed before Phase 5 edits. Phase 5 adds 5 files and 225 insertions.

## 11. Exact release commit

`4260442` — `Make cell decisions undoable and document verified limits`

This report is a documentation commit after the release commit. The source tree at `4260442` is the candidate release. No tag was created.

## 12. Deployment and rollback

This is a static Vite application. No server, database or environment variable is required.

Deploy:

1. Check out `4260442`.
2. Run `npm ci`.
3. Run `npm run lint`, `npx tsc -b`, `npm test`, `npm run build` and `npm run test:scale`. All must exit 0.
4. Serve `dist/` as static files over HTTPS.
5. Set long-lived caching for hashed assets and no-cache for `index.html`.
6. Confirm the app loads in a private window, imports a small CSV and downloads a cleaned CSV.
7. Deploy only after the Phase 6 checks pass: zero audit findings, ZIP guard tests, privacy sentinel test and 50 MB+ export round trip.

Rollback:

1. Serve the previous known-good build. The previous checkpoint is `e864ba4`; the earlier stable Phase 3 checkpoint is `125d4c9`.
2. Because storage is local to each browser, no server data rollback is needed.
3. Users should keep downloads and recipes before switching builds. IndexedDB recipes are versioned JSON and are not migrated automatically.

No deploy or push was performed in this phase.

## 13. GO / NO-GO recommendation

**NO-GO for a full public release.**

Reasons:

1. The Excel parser has two high-severity advisories and no npm fix. Public upload of untrusted workbooks is not safe to promise.
2. Large-file neural imputation is still absent, so the product claim would be incomplete for large datasets.
3. Custom validation rules are absent.
4. One million rows can consume about 1 GB of JavaScript heap, with no hard protection for low-memory devices.
5. Full keyboard and screen-reader workflows are unverified.
6. A 50 MB+ export was not re-imported.

A **limited private beta** is reasonable for CSV/TSV/JSON data with these conditions:

- Excel import is disabled or restricted to trusted files.
- Datasets stay well below one million rows.
- Users are told that large-file neural imputation is unavailable.
- The security advisories are accepted in writing for that limited group.

The release can move to GO after: replacing or patching the Excel parser, completing large-file neural support or explicitly removing that claim from the release scope, adding custom validation or removing it from scope, adding a memory guard, and finishing keyboard and 50 MB+ round-trip tests.
