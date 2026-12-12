# DataCleaner

DataCleaner is a local, browser-only workspace for profiling and cleaning tabular data. It parses CSV, TSV, Excel and JSON files, applies deterministic cleaning rules, reports data-quality metrics and can estimate missing values with statistical or local machine-learning models. No server receives the dataset.

Status: **release candidate for public use.** `npm audit` reports zero vulnerabilities for production and development dependencies. The Phase 6 security review approved a GO for public release with the documented scope limits. Phase 7 rebuilt the interface around a light/dark design system, a guided landing page, a collapsible workspace navigator and clearer provenance in the data grid. See [UI_UX_RELEASE_REPORT.md](./UI_UX_RELEASE_REPORT.md), [SECURITY_RELEASE_REPORT.md](./SECURITY_RELEASE_REPORT.md) and [Known limitations](#known-limitations).

## Interface

The first screen is a local-only landing page: drop a file or try a synthetic 40-row sample. After profiling, the workspace opens with Overview, Data Explorer, Data Profiling, Smart Clean, AI Imputation, Data Quality, Change History and Export Data. The sidebar collapses and becomes a drawer on narrow screens.

- **Appearance:** light, dark and system modes use the palette in `src/styles/design-system.css`. Only the non-sensitive preference key `excel-agent-theme` is stored in `localStorage`.
- **Provenance:** the preview labels empty cells, model estimates (`Est.`) and rule-filled values (`Filled`) in text as well as colour. Cell decisions add `N/A`, `?`, `Later`, `Kept` or `Rejected`.
- **Accessibility:** visible focus rings, labelled icon buttons, `aria-pressed` theme controls, keyboard-selectable cells, a focus-trapped help dialog that closes with Escape, and reduced-motion support. Full screen-reader testing is still listed as a limitation.
- **Screenshots:** the verified release scenes are in `audit-fixtures/` (landing, light and dark workspace, profiling, Smart Clean, model comparison, cell decisions, quality, history, export, tablet and mobile).

No external fonts, analytics, telemetry, external AI services or dataset uploads were added.

## Supported files

| Format | Import | Export | Notes |
|---|---|---|---|
| CSV / TSV | Yes | Yes | UTF-8, UTF-16 LE/BE with BOM, Windows-1252 fallback, delimiter detection |
| XLSX / XLS | Yes | XLSX | All sheets are read; sheet selection is available on import. Workbooks are parsed in memory, not streamed. XLSX uses SheetJS 0.20.3 from the official SheetJS distribution |
| JSON | Yes | JSON / JSON Lines | Arrays of objects, one level of nested object flattening; large files export as JSON Lines |
| ZIP and report | — | Yes | Cleaning bundle, Markdown report and printable HTML report |

Files under 50 MB use the in-memory worker path. CSV/TSV files at or above 50 MB stream into local DuckDB-WASM in batches. A 1,000,000-row file was processed on the in-memory path; the browser transfer limit for automated tests is 50 MB. Excel workbooks cannot be streamed.

## What the app does

- **Deterministic Smart Clean:** trims whitespace, normalizes missing markers, repairs mojibake, converts well-attested formatted numbers, normalizes dates and column names, removes empty rows/columns, canonicalizes category spellings and fixes obvious type mismatches. Higher-risk changes remain proposals until the analyst approves them.
- **Analyst controls:** protected columns, scoped rules, find and replace, duplicate and outlier review, individual missing-cell decisions, cell rejection, custom group fills and forward/backward fill. Every value-changing action uses a dry run and confirmation where risk requires it.
- **Missing-value provenance:** original missing, current missing, intentionally retained, not applicable, formula recovered and model estimated are separate counts. Missing values stay missing by default. Observed values are never overwritten.
- **Local estimates:** median, mean, mode, constant, grouped median/mode, forward fill, backward fill, linear interpolation (in-memory), weighted KNN, ridge regression, formula recovery, numeric MLP and a numeric masked denoising autoencoder.
- **Adaptive model selection:** seeded cross-validation compares eligible models on the same held-out observations. A complex model is recommended only when it beats the simpler baseline by a defined margin; otherwise the system abstains or recommends the simpler method. The autoencoder is never auto-recommended without validation evidence.
- **Identity protection:** identifier-like columns are detected from uniqueness, code patterns and names, kept as text and excluded from automatic imputation, numeric conversion and model predictors. Free-text columns are not filled. Analysts can protect any column explicitly.
- **Quality dashboard:** completeness, uniqueness, validity, consistency, missingness before/after, type counts, repeated-value columns and transformation history. No composite quality score is invented.
- **History:** undo, redo and reset cover data values, missing-value decisions and quality metrics. Transformation history records each step, including cell decisions and rejected estimates.
- **Privacy:** all parsing, profiling, cleaning, model training and export happen in the browser. There is no backend, telemetry or dataset upload. A sentinel-value test found no dataset content in requests, storage, WebSocket frames or caches. Recipes are stored locally only when the user saves one. Theme preference is the only UI setting persisted, and it contains no dataset data.
- **Untrusted input guards:** a 512 MB uncompressed-workbook limit, 10,000 archive-entry limit, compression-ratio check, 128 MB legacy XLS limit, unsafe column-key renaming and formula-safe CSV export.

## Model methods and target types

| Method | Numeric target | Categorical target | Large-file path |
|---|---|---|---|
| Median / mean / mode / constant | Yes | Yes | Yes (DuckDB) |
| Grouped median / mode | Yes | Yes | Yes (DuckDB) |
| Forward / backward fill | Yes | Yes | Yes (DuckDB) |
| Linear interpolation | Yes | No | Disabled with an explanation |
| Weighted KNN | Yes | Yes | Yes, sampled |
| Ridge regression | Yes | No | Yes, sampled |
| Numeric MLP | Yes | No | Disabled |
| Masked autoencoder | Yes | No | Disabled |
| Formula recovery | Exact formula only | No | Yes |

Large-file neural training is **not implemented**. The interface states this and keeps median, mean, mode, grouped, forward and backward fills available. No model is trained on a hidden partial sample.

## Installation and use

```sh
npm install
npm run dev
```

Open the printed local URL and select or drop a file. Run Smart Clean, review proposals, inspect the quality dashboard and export from the Download panel.

```sh
npm run build      # production build in dist/
npm run preview    # serve the production build locally
```

## Verification

```sh
npm run lint
npx tsc -b
npm test           # unit, worker and integration tests (195 tests)
npm run build
npm run test:scale # 100,000- and 1,000,000-row scale checks
npm audit          # 0 vulnerabilities
npm audit --omit=dev
```

Latest verified run is recorded in [FINAL_RELEASE_REPORT.md](./FINAL_RELEASE_REPORT.md). The 54 MB browser test used an in-browser generated file because the remote test browser refuses file transfers above 50 MB.

## Measured performance

Measured on the test VM and browser, not a promise for every device:

| Workload | Result |
|---|---|
| 100,000 rows × 5 columns (4.0 MB), parse and profile | 11.9 s |
| 100,000 rows, Smart Clean | 11.2 s |
| 1,000,000 rows × 6 columns (46.4 MB), parse and profile | about 158 s |
| 1,000,000 rows, Smart Clean | about 152 s; peak JS heap about 980 MB |
| 1,000,000 rows, CSV export | 4.8 s |
| 340,000 rows × 7 columns (54.3 MB), DuckDB large-file mode, Smart Clean | 25.0 s |
| 340,000 rows, DuckDB CSV export | 5.8 s |
| Ridge/KNN scale test, 100,000 rows | 1.58 s, about 174 MB RSS |
| Full browser model comparison with autoencoder | about 62 s |
| Training cancellation response | about 0.8 s |

Model benchmark results from the reproducible synthetic suite:

| Scenario | Rows scored | Recommended | Key metric |
|---|---:|---|---|
| Strong linear | 386 | Ridge | MAE 0.0024, R² 1.0000 |
| Independent random features | 382 | Median | MAE 52.82; ridge 52.89; KNN 60.73 |
| Categorical labels | 284 | Group mode | Accuracy 1.00; mode baseline 0.30 |
| Grouped validation | 327 | Ridge | MAE 5.31, R² 0.851; KNN 6.11 |

## Known limitations

- Large-file neural imputation (MLP and autoencoder) is disabled. The statistical, grouped, KNN and ridge paths support large files.
- The autoencoder is numeric-only and is a masked target-reconstruction model, not a full mixed-type multi-column autoencoder. No new neural architectures were added.
- Linear interpolation is in-memory only; the large-file path shows an unsupported message.
- Custom user-defined validation rules are not implemented. Profile checks are read-only and deterministic.
- A 1,000,000-row in-memory run used about 1 GB of JavaScript heap. Device memory is the practical limit.
- The remote browser test harness cannot upload files above 50 MB, so the 50 MB+ test generated the file inside the browser. Re-import of a 50 MB+ export was not tested.
- Autoencoder cancellation was tested through the combined comparison run, not as a separate DAE-only cancellation.
- Excel workbooks are parsed in memory and can exhaust device memory.
- Formula-like CSV cells are neutralized on export; other spreadsheet clients may still interpret unusual values.
- The app is English-only and has no user accounts or cloud sync by design.
- Full screen-reader testing with NVDA or VoiceOver was not done. Keyboard-only workflows and accessible names were verified.
- `xlsx` is installed from the official SheetJS CDN, not the npm registry. Installation needs access to `cdn.sheetjs.com`.
- The ZIP guard checks archive metadata before parsing, but a full workbook still needs memory while SheetJS reads it.

## Project structure

`src/app` shell; `src/components` UI; `src/parsers`, `src/profiler`, `src/cleaners`, `src/engine`, `src/workers` data pipeline; `src/store` Zustand state; `src/lib` utilities; `src/types` shared types. See [AGENTS.md](./AGENTS.md) for contributor rules.
