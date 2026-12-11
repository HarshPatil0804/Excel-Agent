# Phase 2 Report — Critical Data Integrity and Release Blockers

Date: 2026-12-11
Branch: `freebuff/b6d0402f3122c23c071ddcc3` (HEAD `7cb70c4`, 2 commits ahead of production `main` `fe322c6`)
Status: checks green; changes are **not committed, pushed or deployed**.

## 1. Root causes

### 1.1 Leading-zero corruption
- The profiler inferred `integer`/`float` for any column where every present value parsed as a number, so `0001` became numeric.
- Smart Clean then applied `formatted-numbers`/`fix-type-mismatches`, rewriting lexical text to canonical numbers in memory and in DuckDB.
- Large-table profiling had no leading-zero or long-integer signal, so its inference differed from the in-memory engine.
- Export typed numeric columns as numbers, making the loss permanent in CSV/XLSX/JSON.

### 1.2 Duplicate-header data loss
- Parsers passed duplicate names through to `DataRow` objects. Object keys are unique, so later columns overwrote earlier columns (`A,B` under two `name` headers became one `name`).
- The large CSV path used Papa `header: true`, which silently collapses duplicate fields.
- Blank headers and generated names (`Column 1`) could collide with real headers.

### 1.3 Spreadsheet formula injection
- CSV/XLSX export wrote text verbatim. Excel executes text starting with `=`, `+`, `-` or `@`.
- A blanket fix would have corrupted legitimate negative numbers and numeric columns, so type-aware sanitization was needed.

### 1.4 Large-file stall and zero ETA
- Large CSV ingestion built SQL `VALUES` batches. Browser measurement: ~7,000 rows/s; a 51 MB / 1.29 M-row file had loaded only 770 k rows after 111 s.
- The progress estimator was byte-based and clamped to 0 when its estimate was exhausted, so the UI showed “0 sec” indefinitely.
- Profiling ran a single per-column query containing `MEDIAN`, repeated `TRY_CAST(... AS DATE/TIMESTAMP)` over every text value (7.9 s for one 1.3 M-row text column), and the formatted-number expression for negative counts on every column. Profiling, not parsing, then became the next bottleneck.

### 1.5 Scale runner exit code
- The scale test blocked the event loop through long synchronous DuckDB steps; Vitest’s worker RPC timed out and the process exited 1 even though assertions passed.

### 1.6 Missing-value handling
- Risk existed that format/type normalization would convert empty strings or `0` while fixing numbers. No automatic imputation was added.

## 2. Files changed

Modified (14):
- `src/cleaners/rules.ts`
- `src/engine/smartClean.ts`
- `src/profiler/profile.ts`
- `src/parsers/csv.ts`
- `src/parsers/xlsx.ts`
- `src/parsers/json.ts`
- `src/workers/parse.worker.ts`
- `src/lib/exportData.ts`
- `src/components/upload/DataWorkspace.tsx`
- `src/components/export/PhaseFivePanel.tsx`
- `src/engine/scale.test.ts`
- `src/engine/duckdbParity.test.ts`
- `src/parsers/parsers.test.ts`
- `src/lib/exportData.test.ts`

New:
- `src/parsers/headers.ts`
- `src/cleaners/dataIntegrity.test.ts`
- `AUDIT_REPORT.md`, `audit-fixtures/` (audit evidence, uncommitted)

## 3. Fixes implemented

### Leading zeros and unsafe integers
- `lexicalNumberRisk`/`preservesNumericText` in `src/cleaners/rules.ts`: numeric text with leading zeros (`0001`, `-001`, `001.50`) or an integer longer than 15 digits is preserved as text.
- Profiler infers `text` for those columns, reports an `identifier-column` issue and suppresses numeric means/medians.
- Identifier detection is characteristic-based (leading zeros, long digit strings, high uniqueness + generic `id/code/identifier` token); no domain names are hardcoded.
- Smart Clean skips `formatted-numbers` and `fix-type-mismatches` for preserved-text columns unless the analyst checks “Allow numeric conversion of identifier-like columns…”. The option is passed as `allowIdentifierConversion` and is off by default.
- Large-table profiling computes `leading_zero_count` and `long_integer_count` and applies the same text inference.
- `0` and `0.00` remain numeric; `1E05` is not rewritten by Smart Clean.

### Duplicate and blank headers
- `src/parsers/headers.ts` implements `uniqueHeaders`: exact-match dedupe with `_2`, `_3`; case-different names stay distinct; blank headers become `Column N`; collisions with generated names are resolved; order is preserved.
- CSV, XLSX, JSON flattening and the large CSV worker all use it and return `renamedHeaders`, shown in the dataset note. The header row is never used as data.
- Internal order keys (`__dc_order`, `__dc_internal_row_order`) continue to drive profiling, cleaning, history and export.

### Spreadsheet-safe export
- `spreadsheetSafeValue` prefixes `'` to text that starts with optional control/whitespace and then `=`, `+`, `-` or `@`.
- Typed numeric columns and plain numeric text stay numeric, so valid negatives are unchanged. Currency-formatted text stays as written.
- XLSX writes typed cells (`n`, `b`, `s`, `d`); JSON exports raw values (not a spreadsheet target). Verification applies the same transformation.
- A permanent note in the download panel states that formula-like text is prefixed and the dataset itself is unchanged.

### Large files and progress
- UTF-8 CSV/TSV up to 256 MB now load through DuckDB’s native `read_csv` from a registered buffer: header row read separately, unique headers applied positionally, `all_varchar`, `null_padding`, then the existing DuckDB pipeline. Any mismatch (column count, parse error) falls back to the streaming Papa path.
- The Papa path still runs with `header: false` + manual dedupe, blank-record skipping, row-based progress and stage labels.
- Progress has stages: `reading-file`, `ingesting`, `profiling`; ETA is `null` (“Estimating remaining time…”) when no reliable estimate exists, never 0 while work remains.
- Profiling changes: median moved to the numeric quartile query; date/timestamp casts gated by a digit-leading + separator shape or a time regex and moved to separate filtered queries; text count derived instead of re-casting dates; negative-count scan only for numeric columns; casing scan skipped when all values are unique.
- Cancellation terminates the worker; measured cancel during profiling returned to the upload screen in 373 ms.

### Scale runner
- Blocking DuckDB scale work is async and yields with `tick()` after heavy steps, so Vitest RPC no longer times out. Assertions and exact-restore checks are unchanged.

### Missing values
- No default filling was added. `0`, `false`, configured empty strings and observed values survive cleaning, undo and reset; protected columns are unchanged.

## 4. Regression tests added

- `src/cleaners/dataIntegrity.test.ts` (8 tests): lexical preservation, identifier opt-in guard, missing-value/zero preservation, duplicate-header order, export re-import.
- `src/parsers/parsers.test.ts`: duplicate, blank, suffix and case-different headers; JSON key collisions; CSV/XLSX round-trips.
- `src/engine/duckdbParity.test.ts`: leading-zero parity between memory and DuckDB; explicit opt-in conversion; corrected numeric comparison.
- `src/lib/exportData.test.ts`: formula prefixes, negative numbers, multiline/delimiter values, XLSX numeric cells, JSON verification with numeric text.
- Existing scale and smart-clean regression fixtures unchanged.

## 5. Before / after behavior

| Case | Before | After |
|---|---|---|
| `0001` import | integer, displayed `1` | text, `0001` in preview, clean, CSV/XLSX/JSON |
| `001.50`, `-001` | rewritten numerically | preserved as text |
| `12345678901234567890` | precision loss | preserved text, flagged identifier |
| `name,name` headers | one column, `A` lost | `name`, `name_2`; `A` and `B` kept |
| blank header | overwritten/ambiguous | `Column N`, unique, order preserved |
| `=1+1` CSV export | executable formula | `'=1+1`; re-import shows the literal text |
| negative typed number | — | unchanged numeric cell |
| 52 MB / 1.29 M rows | >111 s still ingesting; ETA 0 or absent | 25.5 s total: ~2–3 s native load, ~19 s profiling |
| 100k × 1000 Smart Clean | 66.64 s (baseline run) | 54.25 s, exact restore (`restoredExactly: true`) |
| scale command | assertions pass, exit 1 (RPC timeout) | exit 0 |

## 6. Actual browser results (local production build)

Served `npm run build` output through `vite preview` on this chat’s reserved preview host; all results below are from that build, not stale production.

- Duplicate CSV: headers `id, name, name_2, amount`; rows `A/B`, `C/D`, `E/F`; note “1 column header renamed… name → name_2”. Profile lists both columns separately.
- Leading zeros (20-row fixture): `order_id` inferred `text`, range `0001 – 0020`, identifier issue; Smart Clean changed only `revenue`/`units` (37 cells), left `order_id` untouched. CSV export contains `0001…`; CSV/XLSX/JSON verification passed; JSON and XLSX re-import preserved headers and blanks.
- Formula fixture CSV export: `'=1+1`, `'+SUM(A1:A2)`, `'-2+3`, `'@cmd`; plain text unchanged.
- Missing values: 3 missing cells stayed missing after clean; undo and “Reset to original” returned 0 changes with the same rows.
- Large 51 MB / 1.29 M-row CSV: stages observed at 1.0 s (start), 3.1 s (“Reading the file with the local engine”), 6.1 s (“Profiling columns”, 1,293,551 rows), done at 25.5 s. ETA was indeterminate during load, never 0.
- Large duplicate-header/zero fixture: headers `id, id_2, code`, values `00000000`, `0000` preserved through the native path.
- Cancel during profiling: returned to upload in 373 ms.
- Scale (Node): 100k×1000 Smart Clean 54.25 s, peak RSS 1.676 GB, `restoredExactly: true`; 1 M-row DuckDB bundle 5.08 s, peak RSS 179.5 MB, 212 chunks, max chunk 75,000 B.

## 7. Final checks and exit codes

| Command | Result |
|---|---|
| `npm run lint` | 0 |
| `npx tsc -b` | 0 |
| `npm test` | 0 — 16 files, 156/156 tests |
| `npm run build` | 0 — `index-7wMusmi6.js`, `parse.worker-BzXloKng.js` |
| `npm run test:scale` | 0 — 1 passed, 2 skipped by design |
| `npm run preview` on port 3000 | 200; browser tests above |

## 8. Git and deployment status

- Production `main` is `fe322c6`; this branch has `6377db7` and `7cb70c4` plus the uncommitted Phase 2 changes (14 modified, 3 new source/test files, audit artifacts).
- No commit, push or deploy was made. The intended release is **HEAD `7cb70c4` + this working tree**, after review and a single reviewed commit; there is no release commit hash yet.
- Build consistency: `dist/index.html` references the hashed main bundle, which references `parse.worker-*.js`; both come from the same build. No service worker or runtime worker cache exists. Vercel serves hashed assets as immutable and `index.html` uncached by default, so a new deploy cannot pair an old worker with a new frontend. Verify after deploy that `/assets/parse.worker-<hash>.js` returns 200 and matches the hash referenced by the served main bundle.
- Suggested deployment sequence (not executed): review diff → run the five checks → commit → push branch → open PR → preview deploy and rerun the browser matrix → merge and deploy production → confirm worker hash and cache headers.

## 9. Remaining blockers and risks

1. **Changes are uncommitted**, so the release commit does not exist; review/commit is the gating step.
2. **Production is stale** (`fe322c6`). Before/after browser evidence against production reflects the old build only; the fixed build was tested on the local preview host.
3. Native fast path limits: UTF-8 CSV/TSV only, ≤256 MB, header must fit in 1 MB, and any ragged/extra-field mismatch falls back to the slower streaming path. Larger or non-UTF-8 files still use the old path and remain slow.
4. Native load reports no incremental row count (stage + indeterminate ETA only). The streaming path still gives row-by-row progress.
5. Profiling a 1.29 M-row × 5-column file still takes ~19 s; 1000-column Smart Clean is 54 s. Wide, million-row profiling remains the next performance target (sampling or vectorized single-pass aggregates).
6. Large-mode date inference only considers values that start with a digit and contain `-`, `/`, `:` or a space; unusual formats written as words are inferred as text.
7. The 55–56 MB original audit fixture was not re-uploaded byte-for-byte (the browser cannot receive files >25 MB; large fixtures were generated in-page). The generated 51–52 MB files match the failure class and are measured above.
8. Large-file JSON/XLSX verification was exercised on small files; large streaming verification was exercised for CSV/JSON via unit tests and earlier runs, not on the 52 MB browser file.

## 10. Readiness

- Leading-zero, duplicate-header, formula-injection, missing-value and scale-runner blockers are fixed and covered by tests.
- Large-file ingestion is no longer the bottleneck (native load ~2–3 s for 52 MB); profiling is now the limiting stage.
- The platform is ready for Phase 3 work (advanced imputation / local models) after the changes are reviewed, committed and deployed, and after wide-table profiling is optimized. No neural-network code was added in this phase.
