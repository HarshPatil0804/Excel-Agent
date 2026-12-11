# DataCleaner / Excel-Agent — Functional Audit Report

Date: 2026-12-11
Auditor: senior data/QA/full-stack review
Scope: repository `HarshPatil0804/Excel-Agent`, branch `freebuff/b6d0402f3122c23c071ddcc3` (HEAD `7cb70c4`), and the deployed app <https://excel-agent-pi.vercel.app/>.
Method: docs and source review, automated unit/scale/build checks, and Playwright browser runs against the deployed app with generated fixtures. No application code was changed.

**Important deployment fact:** production does not match branch HEAD. `main` is `fe322c6` (3 commits behind). The deployed parser worker is byte-different from the HEAD build and lacks the task-2 profiler markers (`numeric-stored-as-text`, `unparseable-numbers`). Browser results below are for the **deployed build** unless explicitly marked as source/HEAD.

---

## 1. Current verified project status

| Check | Result |
| --- | --- |
| `npm ci` (lockfile install) | PASS |
| `npm run lint` | PASS (exit 0) |
| `npm run typecheck` (strict) | PASS (exit 0) |
| `npm test` | PASS: 15 files, 142 tests, 0 failed |
| `npm run build` | PASS: Vite production bundle, ~39 MB DuckDB WASM asset |
| `npm run test:scale` | Scenario PASS (100,000 rows × 1,000 columns, 66.64 s, peak RSS 178,855,936 B, 5 risky decisions, `restoredExactly: true`) but **process exit 1** from an unhandled Vitest error (`Timeout calling "onTaskUpdate"`). CI cannot treat this as green. |
| Browser smoke | PASS: app loads, no console errors, no failed network requests |
| Deployed app version | Stale relative to HEAD; `main` lacks tasks 1–2 |

Existing automated coverage is strong at engine level (parsing, profiling, cleaning rules, imputation validation, DuckDB parity, export round trips, diff/undo). It is weak at UI level: component coverage is one App render test; the rest of `DataWorkspace`, review dialogs, download panel, recipes and large-file flows have no component or end-to-end tests.

---

## 2. Complete feature audit matrix

Status: PASS, FAIL, PARTIAL, MISSING, UNTESTED. Priority: P0 blocker, P1 high, P2 medium, P3 low.

| Feature | Status | Source | Existing tests | Actual browser result (deployed) | Bugs / gaps | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| CSV upload/parse | PASS | `src/parsers/csv.ts`, `src/workers/parse.worker.ts` | `parsers.test.ts` quoted newlines, delimiters, encodings | 6 rows, 7 columns, 1 duplicate, 6 missing; UTF-8 + comma detected | None on this fixture | — |
| TSV + delimiter detection | PASS | `src/parsers/csv.ts`, `parsers.test.ts` | semicolon/tab detection | Tab detected; 6 rows parsed | None | — |
| XLSX multi-sheet + header row | PASS | `src/parsers/xlsx.ts`, worker | `parsers.test.ts`, round-trip tests | Sheet list `Sales`,`Employees`; header-row options shown; Employees parsed 2 rows × 4 cols | Sheet preview table is empty during worksheet selection (either intended or broken preview); header row > 1 not browser-tested | P2 |
| XLS (BIFF8) | PASS | `src/parsers/xlsx.ts` | none for `.xls` | `messy.xls` parsed: 2 sheets, 2 rows × 4 cols | No automated `.xls` test | P2 |
| JSON flat | PASS | `src/parsers/json.ts` | `parsers.test.ts` | Array of objects parsed | None | — |
| JSON nested/arrays | PARTIAL | `src/parsers/json.ts` | tests cover malformed/empty JSON | Flattened one level; deeper object and array kept as JSON text with a visible note | Policy is documented; no test for deep nesting | P3 |
| Encodings UTF-16 / Latin-1 | PARTIAL | `src/parsers/csv.ts` | unit test reads both fixtures | UTF-16LE detected and decoded correctly; Latin-1 only unit-tested | Latin-1 browser path unverified | P2 |
| Duplicate headers | **FAIL** | `src/parsers/csv.ts` (`safeHeaders` only trims/blank-renames) | none | `id,name,name,amount` → 4 columns but row values `B,B` (first `name` value `A` lost) | Silent data loss; duplicate names must be disambiguated or rejected | P0 |
| Empty file | PASS | parser/worker | `rejects empty…` | Clear error: “This file is empty or contains no data rows.” | None | — |
| Malformed CSV (unfinished quote) | PASS | `src/parsers/csv.ts` | parser tests | Clear error: “This CSV has an unfinished quoted field.” | None | — |
| Corrupt XLSX | **PARTIAL** | `src/parsers/xlsx.ts` | `rejects corrupt…` (unit) | Text-as-`.xlsx` accepted as a workbook (`Sheet1`), then fails with “header row but no data rows” instead of “corrupt file” | Misleading error; no corruption detection for this case | P1 |
| Ragged rows | PASS | parser | tests | Not exercised in browser; code counts/keeps them | Browser check recommended | P3 |
| Wide datasets (300 cols) | PASS | preview virtualization | 1,000-column planning test | 20 × 300 parsed in 346 ms; columns virtualized | None | — |
| 100,000-row CSV (in-memory) | PASS | worker, rules | batching tests | Parse 13.9 s; Smart Clean 10.7 s; 100,000 rows preserved | Very slow parse for 4 MB; UI blocks small-file path | P1 |
| 50 MB+ DuckDB streaming | **FAIL** | `src/workers/parse.worker.ts` | no ≥50 MB test | 56 MB / ~1.3M rows: large-file mode, row progress, ETA, Cancel work; **did not finish in ~4.5 minutes**; ETA stuck at “About 0 sec remaining”; cancel returned to upload cleanly | Completion unproven; throughput unusable; row estimate can fall behind actual rows | P0 |
| Profiling: types, stats, outliers | PARTIAL | `src/profiler/profile.ts` | 3 profiler tests + parser tests | Min/max/mean, null %, unique, IQR, issues rendered | Deployed infers currency column `categorical` (HEAD fixes this); identifier `0001` inferred `integer`; min/max shown as numbers, not original currency format | P1 |
| Missing values kept by default | PASS | `smartClean.ts`, `riskyDecisions.ts` | multiple tests | Missing cells stayed empty; “Keep all missing” present | — | — |
| Mean / median / mode / constant fill | PASS | `riskyDecisions.ts`, `riskySql.ts` | engine + SQL tests | Median fill applied 3 cells (167.5 / 3), dry run first | Column list is ignored when “Apply to all” is checked (silent) | P2 |
| Group median / group mode | PARTIAL | `riskyDecisions.ts`, `riskySql.ts` | engine + parity tests | UI offers it; not run in browser | No browser proof; grouping key validity not surfaced | P2 |
| Forward fill | PARTIAL | `riskyDecisions.ts`, `riskySql.ts` | ordered-row gate test | UI offers it with explicit order checkbox | Browser untested; no backward fill | P2 |
| Backward fill | **MISSING** | — | — | Absent from UI and engine | Add with same order gate | P1 |
| Interpolation | **MISSING** | — | — | Absent | Add linear/time interpolation with evidence and preview | P1 |
| Formula-based exact recovery | PARTIAL | `src/engine/exactDerivation.ts` | 3 tests + DuckDB parity | Not offered in the fill dialog; no formula detection/proposal | Needs UI, detection from headers/values, and confirm step | P1 |
| KNN numeric | PARTIAL | `src/engine/localImputation.ts` | validation/parity tests | “Evaluate deterministic local estimates” button present; no recommendation possible on 20-row fixture | Browser UI unverified; 100-observation floor | P2 |
| Ridge regression | PARTIAL | `localImputation.ts` | seeded linear-recovery test | Same | Browser UI unverified | P2 |
| Categorical prediction | PARTIAL | `localImputation.ts` | grouped baseline test | Not run in browser | Needs browser acceptance and group-aware validation | P1 |
| Missing-indicator columns | PASS | `riskyDecisions.ts`, `riskySql.ts`, worker | parity test | Added `revenue__was_missing`, `units__was_missing`; undo removed them | Indicator is only via model/simple fill dialog | — |
| Explicit row removal | PARTIAL | `riskyDecisions.ts`, `riskySql.ts` | drop-rows SQL test | “Drop rows with missing values” option present | Browser apply not tested | P2 |
| Explicit column removal | PARTIAL | `smartClean.ts` | empty-column tests | Only automatic empty-column removal; no user-chosen removal | Add explicit column removal with approval | P2 |
| ML validation vs baseline | PARTIAL | `localImputation.ts` | 8 tests | Not run in browser | Seeded 20% holdouts and 10% margin are good; **no group or temporal split**, so entity/period leakage is possible | P1 |
| Duplicate detection | PASS | `riskyDecisions.ts` | engine tests | Proposal shown for 1 duplicate row across 7 columns | Proposal impact (`affected columns`) is broad and not pre-filtered to keys | P2 |
| Duplicate removal | PARTIAL | `riskyDecisions.ts`, SQL | tests | Not accepted in browser | Undo/redo in browser not exercised | P2 |
| Whitespace trim | PASS | `rules.ts` | tests | 3 cells changed | — | — |
| Category normalization | PASS | `rules.ts`, `smartClean.ts` | tests | 1 cell changed; fuzzy merge stays risky | — | — |
| Date parsing/normalization | PARTIAL | `dateNormalization.ts` | 4 tests + smart-clean tests | Ambiguous dates left unchanged, one decision proposed; Excel date UI shows full ISO timestamp | Excel dates render as `2021-06-15T04:00:00.000Z` and infer `datetime`; should display/preserve date-only intent | P2 |
| Money / currency / mojibake | PARTIAL | `rules.ts`, `smartClean.ts`, `lowRiskSql.ts` | money/mojibake/parity tests | Deployed: `Amount` stays categorical, not converted (safe); HEAD fixes profiling | Production lacks task 2; HEAD has no dataset-level currency column | P1 |
| Invalid values / outliers | PARTIAL | `profile.ts`, `smartClean.ts` | flag tests | Negative quantity flagged; IQR flag-only | Negative **price** not flagged; no custom/business-rule validator | P2 |
| **Leading-zero identifiers** | **FAIL** | `rules.ts` + `profile.ts` | none | Smart Clean `ID: 0001 → 1`; 100k file `order_id` leading zeros destroyed; XLSX export writes `1` | Identifier detection is cosmetic; formatted-number conversion ignores it. Protecting the column manually prevents it | P0 |
| Find and replace | **MISSING** | — | — | Absent | Add scoped, previewed find/replace | P2 |
| Column transformations | **MISSING** | — | — | Absent | Add rename/derive/cast with approval | P2 |
| CSV export | PASS (except security) | `exportData.ts` | round-trip tests | 20 rows preserved, empty cells empty, leading zeros preserved when not cleaned, verify passed | Formula injection not neutralized | P0 (security) |
| CSV formula injection protection | **FAIL** | `csvEscape` | none | `=1+1`, `+SUM(...)`, `-2+3`, `@cmd` exported verbatim | Opening export in Excel evaluates them. Prefix dangerous cells (`'`, tab) or document sanitization | P0 |
| XLSX export | PARTIAL | `exportData.ts` | numeric/date test | After clean: numbers are numeric cells; before clean: numeric strings export as text; dates export as date-formatted serials | Type fidelity depends on cleaning; leading zeros lost when cleaned | P1 |
| JSON export | PARTIAL | `exportData.ts` | round-trip tests | Missing values export as `""`, not `null` | Null/empty distinction lost; should honor profile nulls | P1 |
| Re-import exported file | PASS | `verifyExport` | round-trip tests | “Verify download” passed (5×2 and 20×5) | UI verification works; ZIP/removed rows unverified | — |
| Change counts | PARTIAL | `smartClean.ts` | exact counts tests | 300,000 “cells changed” for 100k rows includes pure string→number coercions; totals otherwise reconcile | “Changed” overstates semantic change; document or split type-only changes | P2 |
| Undo / redo / reset | PARTIAL | `datasetStore.ts`, worker | history tests | Undo restored filled cells and removed indicators; Reset restored 0001 | Redo not clicked; large-mode history/UI unverified | P2 |
| Original immutability | PASS | store/worker | source-row tests | Reset restored original preview | — | — |
| Download ZIP / report / HTML | UNTESTED | `PhaseFivePanel`, `zip.ts`, `cleaningReport.ts` | unit tests | Buttons present | Needs browser acceptance | P2 |
| Recipes (save/import) | UNTESTED | `recipes/recipeStore.ts` | matching tests | UI present | Needs browser acceptance | P2 |
| Dashboard (score/KPIs/charts) | **MISSING** | `src/components/dashboard` (empty) | none | Absent | Build from profile data, local only | P2 |
| Large-file export/compare | UNTESTED | `duckdbExport.ts`, `duckdbCompare.ts` | DuckDB integration tests | Not reached (parse did not finish) | Needs real-browser run | P2 |
| Theme toggle / docs page | PASS | `App.tsx` | App test | Not exercised | Cosmetic | P3 |
| Accessibility of dialogs/tables | UNTESTED | components | none | Roles/aria present; keyboard not tested | Add axe/keyboard checks | P2 |

---

## 3. Actual automated and browser test results

### Automated

- `npm test`: 15 files passed, 142 tests passed, 0 failed (31.6 s).
- Scale run: 1 passed, 2 skipped in 68 s; 66.64 s for Clean + review + undo on 100,000×1,000 DuckDB data; peak RSS 178,855,936 B; immutable original restored. **Unhandled Vitest timeout made the process fail.**
- No browser or component coverage exists for the review dialog, fill panel, download panel, recipes, or large-file UI.

### Browser runs (Playwright, production URL, 2026-12-11)

Fixtures generated locally in `audit-fixtures/` (not committed): dirty CSV/TSV, XLSX with 2 sheets and true Excel dates, BIFF8 XLS, flat/nested JSON, duplicate headers, headers-only, empty, malformed quote, corrupt XLSX, UTF-16, Latin-1 (unit only), 300-column CSV, 100k-row CSV, 55 MB generated file, formula-injection CSV, fill fixture with IDs `0001…`.

Verified:

1. Homepage: no console errors; only local static assets requested.
2. CSV: 6 rows, 7 columns, duplicate-row count 1, missing 6, UTF-8/comma detected.
3. TSV: tab detected; 6 rows.
4. XLSX workbook: sheets listed; sheet 2 parsed 2 rows × 4 columns; header-row dropdown populated.
5. XLS: same workbook parse path works.
6. Nested JSON: flatten note shown; nested object/array kept as JSON text.
7. UTF-16 CSV: decoded correctly (`Zoë`, `李雷`).
8. Duplicate headers: values collapsed (`B,B`) — data loss.
9. Empty/malformed CSV: clear errors, no partial dataset.
10. Corrupt XLSX: accepted as a sheet, then “no data rows”.
11. Wide 300-column file: 20 rows parsed in 346 ms; virtualized table.
12. 100k CSV: 13.9 s parse; Smart Clean 10.7 s; 300,000 cells changed (including type-only coercions and order_id zeros).
13. 55 MB file: large-file mode, progress rows, ETA and Cancel work; no completion within ~4.5 min; ETA stuck at 0; cancel clean.
14. Smart Clean (6×7 dirty CSV): 10 groups, 4 decisions; `ID: 0001→1`; headers lowercased (`ID`→`id`); 21 cells changed; 6 cells flagged.
15. Missing fill: dry run 3 cells; median 167.5; indicator columns added; applied; undo restored values and schema.
16. Protected column: manually locking `order_id` prevented zero loss (workaround, not a default).
17. CSV export: leading zeros and empty cells preserved; CRLF; Verify passed.
18. XLSX export: after cleaning numbers are numeric cells; before cleaning numeric strings stay text; leading zeros lost when cleaned.
19. JSON export: missing values as `""`.
20. Formula CSV export: formulas exported verbatim (no neutralization).
21. Excel date sheet: dates display as ISO datetimes (`2021-06-15T04:00:00.000Z`); export keeps formatted date serials.
22. Reset: original values restored, but preview stayed labelled “Cleaned data”.

Not tested in browser: ZIP/report/HTML downloads, recipe save/import, what-changed tab, duplicate accept, grouped fills, forward fill, ML estimate apply, 1M rows, Latin-1, header row > 1, redo, keyboard/screen reader.

---

## 4. Missing-value treatment audit

Methods present:

| Method | Status | Evidence |
| --- | --- | --- |
| Keep missing (default) | Present | Fill defaults to `leave-null`; only missing rows get proposals; “Keep all missing” |
| Decide later | Present | `decisionStates: 'later'`; unresolved count stays |
| Mean / median / mode | Present | Engine + DuckDB SQL tests; median browser-applied |
| Constant | Present | UI + SQL |
| Group-wise median / mode | Present | Engine + correlated SQL tests; UI exposes grouping |
| Forward fill | Present | Explicit ordered-rows gate in both engines |
| Backward fill | **Missing** | No option |
| Interpolation | **Missing** | No option |
| Formula-based exact recovery | Engine only | `applyProductDerivation`; no UI entry or formula discovery |
| KNN (numeric) | Present | Seeded holdouts vs median baseline |
| Ridge regression | Present | Deterministic encoder, MAE/MAPE gate |
| Categorical prediction | Present | Weighted KNN classifier vs grouped mode baseline |
| Missing-indicator columns | Present | `__was_missing`, verified in browser |
| Row removal | Present | `drop-rows` strategy + dry run |
| Column removal | Partial | Only empty columns removed automatically |
| Bulk actions | Present | “Apply to all numeric columns”, “Apply to all affected” |
| Column-level decisions | Partial | Per-column proposal only through the deferred-columns path; the fill dialog’s column list is ignored while “Apply to all” is on |

Data semantics:

- The app does not claim reasons for missingness. Good.
- Observed values are never overwritten (verified by tests and by the observed-cell guard).
- Recovered (formula-derived) cells are counted as changed with `cellsEstimated: 0`. Estimated model cells are separately counted. Simple statistical fills are counted as changed **but not as estimated**, which blurs observed/recovered/estimated provenance.
- Uncertainty is shown for model estimates (column, ±error, class probability).
- Median-fill preview warns when more than 5% of rows are filled.

Validation gaps:

- Holdouts are random seeded row splits. There is **no group split** (same customer/patient repeated) and **no time-ordered split**, so estimates can leak information across entities or periods. No baseline for “fill with per-group median” when a group is selected.
- Predictors are capped (20 nominal levels, 16 columns in the UI); silently dropping predictors is not shown in the report.
- High-missing guard is 40% for models, but the Smart Clean fill proposal is blocked above a configurable 15% default, which on small files means 1 of 6 missing (16.7%) blocks all fills and is labelled “high-missing”.

---

## 5. Data integrity issues

1. **Leading-zero destruction** (P0). Identifier-looking values (`0001`, postal codes) parse as numbers and are typed `integer`; Smart Clean converts them to `1`. Occurs in UI, preview, 100k path and XLSX export. Manual protection works, but the default violates the stated identifier rule.
2. **Duplicate-header collapse** (P0). `safeHeaders` does not deduplicate, and row objects key by header; the second duplicate overwrites the first. Silent value loss.
3. **Formula injection** (P0). CSV export writes `=`, `+`, `-`, `@` cell leaders unchanged. Excel evaluates them on open.
4. **Large-file completion** (P0/P1). 56 MB parse did not finish in ~4.5 minutes; ETA reported 0 for minutes; causes are unproven, but the browser path cannot be called reliable.
5. **Currency typed categorical in production** (P1). Production predates task 2; ₹/$/€ values are not profiled or badged as numeric. HEAD fixes the typing but production users do not get it.
6. **XLSX numeric type fidelity** (P1). Uncleaned numeric text exports as text cells; after cleaning it exports as numbers. Consumers see different types depending on whether the user ran cleaning.
7. **JSON nulls** (P1). Missing values export as `""`, so null vs empty is lost on re-import.
8. **Change-count semantics** (P2). String→number coercion counts as a change; 100k rows report 300,000 changed cells, of which many are type-only. Counts are exact for what they measure but not “semantic edits”.
9. **Excel date display** (P2). Midnight dates show as UTC ISO datetime with a timezone shift.
10. **Reset labelling** (P3). After Reset, the preview keeps the “Cleaned data” label while showing original rows.
11. **Corrupt workbook classification** (P2). A text file renamed `.xlsx` is not identified as corrupt.
12. **Column decisions ignored** (P2). Editing “Columns included” while “Apply to all affected columns” is checked is silently overridden by the dry run.

---

## 6. Critical bugs (reproducible)

1. Import `order_id` values `0001…0020`, run Smart Clean → `order_id` becomes `1…20`; export XLSX → numeric `1`. (Also reproduced at 100k rows.)
2. Import `id,name,name,amount` with different values in the two `name` columns → both columns read the second value; first value lost.
3. Export a CSV whose cells begin with `=`, `+`, `-`, `@` → download contains them verbatim and Excel evaluates them.
4. Import a 56 MB CSV, wait 4.5 minutes → still “Working locally”, 1.4M rows counted, ETA “About 0 sec remaining”; never reaches the profile screen (Cancel works).
5. Import `messy.csv` in production → `Amount` is `categorical`, not numeric currency text.

---

## 7. Missing essential features

- Backward fill and interpolation.
- UI and discovery for formula-based exact recovery (engine exists).
- Group-aware and time-aware validation splits for ML estimates.
- Dataset-level detected currency column for mixed currencies (deferred from task 2).
- Find and replace; explicit column transforms (derive/cast/rename outside Smart Clean).
- Custom and business-rule validation.
- Dashboard (quality score, KPIs, distributions) — directory is empty.
- Duplicate-header disambiguation/rejection.
- Formula-injection-safe export option.
- Identifier-preservation policy (type detection + conversion exclusion).
- Grouped/column-level fill decisions independent of the global threshold.
- Browser end-to-end test suite.

---

## 8. Prioritized implementation plan

P0 — before release (must ship today):

1. Deploy current branch (or merge tasks 1–2 into `main`) and verify the production worker hash matches. Add a deploy assertion that fails on stale assets. ~0.5 day.
2. Preserve identifiers: infer identifier columns as text when values carry leading zeros/ID patterns; exclude them from `formatted-numbers` and `fix-type-mismatches`; add tests for `0001`, postal codes, phone-like IDs; verify export. ~1–2 days.
3. Reject or rename duplicate headers (`name`, `name_2`) before profiling; regression test and browser re-import. ~0.5–1 day.
4. Neutralize CSV/XLSX formula leaders on export (prefix `'` or tab) or offer a sanitized export mode; test `=`, `+`, `-`, `@`, tabs; add a security test. ~0.5 day.
5. Fix large-file throughput or gate the promise: cap/parallelize inserts, correct the row-count estimate and ETA, add a 55 MB completion test with a time budget, and surface a failure instead of an endless 0-second ETA. ~3–5 days.

P1 — release quality:

6. Export fidelity: honor profile types for XLSX numeric text; preserve nulls in JSON; add round-trip tests for both. ~1–2 days.
7. Missing-value parity: add backward fill and interpolation; expose formula recovery in the UI with a discovery rule and confirmation; label statistical fills as estimates with provenance. ~3–4 days.
8. Validation rigor: group-aware and time-ordered holdouts; baseline for grouped fills; report dropped predictors. ~2–3 days.
9. Make the scale test exit 0 (fix Vitest onTaskUpdate timeout or run scenario outside the reporter). ~0.5 day.
10. Add Playwright E2E for import matrix, Smart Clean, fill/undo, export/verify, and a 100k-row path. ~3–5 days.

P2/P3 — follow-ups:

11. Browser tests for ZIP/report/HTML, what-changed, recipes, grouped fills, forward fill, redo, large-mode history. ~3–4 days.
12. Dashboard, find/replace, column transforms, custom validation. ~5–8 days.
13. UX fixes: reset preview label, per-column fill selection, “high-missing” wording, Excel date display, corrupt-workbook message, grouping key validation. ~2 days.
14. Docs: update README status, test counts, and deployment version. ~0.5 day.

Estimated completion effort for a release-ready build: **~3–4 weeks for one experienced developer**, with P0 alone ~1 week including the large-file investigation.

---

## 9. Release blockers

1. Production is not built from the audited HEAD (`main` is 3 commits behind).
2. Smart Clean destroys leading zeros in identifier columns by default.
3. Duplicate headers silently lose column data.
4. CSV export allows spreadsheet formula injection.
5. 50 MB+ parsing does not complete in a reasonable browser session and reports a stuck ETA.
6. Missing-value methods required by the brief (backward fill, interpolation, exposed formula recovery) are absent.
7. ML estimate validation lacks group/temporal leakage prevention.
8. XLSX/JSON exports do not preserve numeric and null types in common cases.
9. The scale command exits non-zero despite passing its scenario.

Until items 1–5 are fixed and re-verified in a real browser, the application should not be described as production-ready for sensitive or identifier-bearing datasets.
