# Security Release Report — DataCleaner Phase 6

Date: 2026-12-12  
Branch: `freebuff/b6d0402f3122c23c071ddcc3`  
Exact release commit: `cfe8ee2`  
Previous release candidate: `4260442`  
Final recommendation: **GO for public release**, with the documented scope limits below.

Nothing was pushed or deployed. Production still serves the older build until an approved deployment.

## 1. Original vulnerability inventory

`npm audit` at the start of Phase 6 reported 14 affected packages: 3 production and 11 development. Production findings:

| Package | Installed | Severity | Type | Advisory | Exploitable in this app? |
|---|---|---|---:|---|---|
| `xlsx` (SheetJS) | 0.18.5 | High | Direct production | GHSA-4r6h-8v6p-xvw6, prototype pollution, CVSS 7.8 | Yes. Workbooks are untrusted input. A crafted workbook could modify object prototypes. |
| `xlsx` (SheetJS) | 0.18.5 | High | Direct production | GHSA-5pgg-2g8v-p4x9, regular-expression denial of service, CVSS 7.5 | Yes. A crafted workbook could stall the parse worker. |
| `zod` | 3.24.2 | High | Direct production | GHSA-mrhx-c7xc-m3w5, memory exhaustion on oversized constrained collections, CVSS 7.5 | Low. Schemas accept bounded objects, but arrays had no explicit maximum and the parser result is validated. |
| `echarts` | 5.6.0 | Moderate | Direct production | GHSA-fgmj-fm8m-jvvx, cross-site scripting, CVSS 6.1 | No. The package was not imported anywhere in the application. |

Development findings, not present in the production bundle:

| Package family | Severity | Type | Advisory | Exploitability |
|---|---|---|---|---|
| `vitest`, `@vitest/mocker`, `tinypool` | Moderate to critical | Direct and transitive dev | GHSA-82fw-gwwq-j7x9, GHSA-qxg6-89mg-rqv8, GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr | Test runner only. It runs trusted repository tests, not uploaded data. |
| `vite` | Moderate | Direct dev | GHSA-8g5g-mxqh-grgj | Development server only. Production uses static files. |
| `cross-spawn` | Critical and high | Transitive dev | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f | Windows command spawning in local tooling. Not shipped. |
| `ws` | High | Transitive dev | GHSA-37g9-w4hg-h9qr | Used by the test browser environment. Not shipped. |
| `minimatch`, `postcss-selector-parser`, `typescript-eslint` chain | Moderate | Transitive dev | GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4, GHSA-rj75-hqrm-r3gf | Build and lint tooling only. Not shipped. |

## 2. Advisory identifiers and affected versions

Production advisories:

- GHSA-4r6h-8v6p-xvw6: SheetJS prototype pollution; affected `<0.19.3`; fixed in SheetJS 0.19.3.
- GHSA-5pgg-2g8v-p4x9: SheetJS ReDoS; affected `<0.20.2`; fixed in SheetJS 0.20.2.
- GHSA-mrhx-c7xc-m3w5: Zod memory exhaustion; affected `<4.6.6`; fixed in Zod 4.6.6.
- GHSA-fgmj-fm8m-jvvx: Apache ECharts XSS; affected `<6.1.0`; removed because it was unused.

Development advisories are listed in section 1. All were resolved by compatible updates or the Vitest 5 upgrade.

## 3. Dependency changes

| Package | Before | After | Reason |
|---|---|---|---|
| `xlsx` | 0.18.5 from npm | 0.20.3 from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` | Official patched distribution with Apache-2.0 license |
| `zod` | 3.24.2 | 4.6.7 | Patched memory-exhaustion release |
| `echarts` | 5.6.0 | Removed | No imports or runtime use |
| `vitest` | 3.0.5 | 5.1.2 | Clears test-runner advisories |
| `vite` | 6.4.4 | 6.4.6 | Patched development-server advisory |
| `cross-spawn`, `ws`, `minimatch`, `postcss-selector-parser` | Affected ranges | Patched | `npm audit fix`, no force flag |

SheetJS authenticity: official SheetJS CDN, package version 0.20.3, license Apache-2.0, repository `https://git.sheetjs.com/SheetJS/sheetjs`. Lockfile integrity:

`sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==`

The package is not from the npm registry. Installation needs access to the official SheetJS CDN.

Zod 4 required one compatibility fix: `z.record(value)` became `z.record(key, value)` in `recipeStore.ts`.

## 4. Resolved vulnerabilities

- SheetJS prototype pollution and ReDoS: fixed by SheetJS 0.20.3.
- Zod memory exhaustion: fixed by Zod 4.6.7.
- ECharts XSS: removed the unused dependency.
- Vitest, Vite, Tinypool, Mocker, cross-spawn, ws, minimatch and PostCSS advisories: fixed by compatible updates and Vitest 5.1.2.
- Final `npm audit`: **0 vulnerabilities**.
- Final `npm audit --omit=dev`: **0 vulnerabilities**.

No vulnerability was suppressed, ignored or hidden in an audit configuration.

## 5. Remaining vulnerabilities and exploitability

No known advisories remain in the installed dependency tree.

This does not prove the application is completely secure. Known residual risks:

- A future dependency advisory can appear after this report.
- The SheetJS CDN is an external build-time dependency. A compromised CDN or changed tarball is a supply-chain risk. The lockfile pins the tarball URL and integrity hash.
- No independent penetration test or third-party security audit was done.
- Browser, operating system and extension vulnerabilities are outside this review.

## 6. File-handling security verification

Added controls:

- **ZIP expansion guard before parsing XLSX:** maximum 10,000 entries, maximum 512 MB total uncompressed size, and a compression-ratio limit. ZIP64 workbooks are rejected with a clear message.
- **Legacy XLS size guard:** 128 MB maximum because XLS cannot be streamed.
- **Unsafe object keys:** `__proto__`, `prototype` and `constructor` headers are renamed before assignment. JSON parsing uses the same guard. Row prototypes stay `Object.prototype`.
- **Malformed archive handling:** incomplete ZIP directories and inconsistent entry counts produce clear errors.
- **Spreadsheet content is data, not code.** Formula text is displayed as text; macros and external links are not executed.
- **Formula-safe CSV export:** cells starting with `=`, `+`, `-` or `@` are prefixed with an apostrophe. Leading zeros, long integers, `0` and `false` are preserved.
- **No HTML rendering of cell values:** React text rendering is used; no `dangerouslySetInnerHTML` path renders uploaded data.
- **No remote fetch on import:** external workbook links were not requested.

Controlled fixtures:

- A workbook with `__proto__`, `constructor`, `=1+1`, `=HYPERLINK(...)` and an external link was imported in the production build.
- Headers became `column___proto__` and `column_constructor`.
- Formula cells stayed text. The external URL was never requested. The page prototype was not polluted.
- Leading zero `0001` survived.
- Synthetic ZIP metadata tests verify rejection at 512 MB uncompressed, at a compression ratio over 1,000, and above 10,000 entries.
- Malformed archive bytes produce an error.

Limits:

- The ZIP bomb test used synthetic central-directory metadata, not a fully expanded malicious workbook. The guard runs before SheetJS reads the workbook.
- The 128 MB XLS guard is a size limit, not a full memory sandbox.
- CSV files are still not rejected by size. A 1M-row file used about 980 MB of JavaScript heap.
- No hard per-tab memory cap exists.

## 7. Network and privacy verification

Test data included the unique marker `SENTINEL-DO-NOT-LEAK-9137` and the large-file marker `SENTINEL-LARGE-5544`.

Verified operations: import, parsing, profiling, Smart Clean, model comparison with MLP and autoencoder, analyst confirmation, export, and 59.4 MB large-file export.

Findings:

- No request URL or body contained either sentinel.
- All requests were application assets served from the app origin.
- No request went to a third-party host during the workflows.
- Production build opened no WebSocket. The development build opened only the Vite hot-reload socket; it sent `{"type":"ping"}` and no dataset content.
- No `fetch`, `XMLHttpRequest`, `sendBeacon` or WebSocket call exists in application source.
- No API keys or secrets are present in source or environment files.
- The hosting preview recorded a Cloudflare RUM request without dataset content. That is hosting telemetry, not application telemetry.

Privacy statement approved:

> "Your datasets are processed locally in your browser. Excel-Agent does not upload or store your datasets on its servers."

Why this is supported:

- Dataset bytes stayed in browser workers and memory.
- No dataset content reached any request.
- No dataset content was written to app storage during the test.

Caveats that must remain in the privacy policy:

- The hosting provider can see ordinary request metadata such as IP address, user agent and time.
- The browser or operating system may swap memory to disk.
- Exported files remain on the user's device.
- A saved recipe is stored in IndexedDB. Recipes contain column names and rule settings, not row values.

## 8. Browser storage findings

After a full import, Smart Clean, model comparison and export on the production build:

| Storage | Finding |
|---|---|
| LocalStorage | Empty |
| SessionStorage | Empty |
| IndexedDB | No databases |
| Cache Storage | No entries |
| Service workers | No registrations |
| Origin Private File System | No entries |
| DuckDB persistence | In-memory only for the tested workflow |
| Worker memory | Holds the dataset until reset, replacement or tab close |
| Download | Created on the user's device only |

Reload test: after page reload the app returned to the upload screen. The previous dataset was gone. Starting a new file replaces the old in-memory dataset. Closing the tab ends worker memory.

The app stores recipes in IndexedDB only when the user chooses to save one.

## 9. Large-file export and re-import integrity

Test file: 59.4 MB CSV, 390,000 rows, 7 columns, 19,500 intentionally missing values.

| Check | Result |
|---|---|
| Large-file mode | Yes (DuckDB-WASM) |
| Parsed rows | 390,000 |
| Columns | 7 |
| Original missing | 19,500 |
| After Smart Clean | 370,500 cells changed; 0 estimated; 0 rows removed |
| Undo | Returned to 0 changed cells |
| Redo | Restored 370,500 changed cells |
| Export bytes | 62,334,240 |
| Export chunks | 78 |
| Export time | 6.5 s |
| Rows in export | 390,000 plus header |
| Missing values in export | 19,500 |
| Leading-zero code | `00100000` preserved |
| Sentinel row | `SENTINEL-LARGE-5544` preserved |
| Observed values | Preserved; whitespace trimmed by Smart Clean |
| Re-import | 390,000 rows, 7 columns, 19,500 missing values |
| Re-import mode | Large-file mode, 59.4 MB |

The export was captured from the application's writable stream and re-imported as a new file. This verifies the exact bytes produced by the production code path.

Cell rejection is not available in large-file mode. Cell-level decisions are disabled for DuckDB-backed files by design. Rejection and undo were verified on in-memory data in Phase 5 and in the 192-test suite.

## 10. Accessibility verification

Keyboard-only checks on the production build:

- Tab reached the upload controls, review controls, preview region and export controls.
- Tab from the preview region entered the first selectable missing cell.
- Enter on the cell opened the decision panel and moved focus to "Keep missing".
- Tab then Enter selected "Confirm not applicable". The ledger changed from 53 applicable missing to 52 and 1 not applicable.
- Shift+Tab reached "Undo cell step"; Enter restored 53 applicable missing.
- Tab then Enter on "Redo cell step" restored the not-applicable decision.
- Tab reached "Download cleaned data"; Enter downloaded `adaptive_cleaned.csv` and announced the export status.
- No keyboard trap was found in the tested path.
- Every visible input, select and button had an accessible name.
- Parse, clean and export status messages use live regions or `role="status"`.

Not verified:

- Native file-chooser operation with the keyboard only. The test injected the file through the browser automation API.
- Full screen-reader testing with NVDA, JAWS or VoiceOver.
- Focus behavior after every asynchronous re-render. Focus moved to the document body after the redo test.
- Mobile screen readers and touch access.
- A complete keyboard path for every modal and advanced panel.

## 11. Automated regression results

Run from `cfe8ee2`:

| Command | Result | Exit code |
|---|---|---:|
| `npm run lint` | No findings | 0 |
| `npx tsc -b` | No errors | 0 |
| `npm test` | 192 tests in 23 files passed | 0 |
| `npm run build` | Production build passed | 0 |
| `npm run test:scale` | 3 scenarios passed as separate runs; 2 skips are intentional per run | 0 |
| `npm audit` | 0 vulnerabilities | 0 |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 |

New tests cover unsafe column keys, JSON prototype protection, valid XLSX archives, expansion bombs, excessive archive entries, malformed archives and compression-ratio rejection.

## 12. Approved public privacy statement

> "Your datasets are processed locally in your browser. Excel-Agent does not upload or store your datasets on its servers."

Approved for use with the caveats in section 7. Do not claim "zero storage" or "completely private". The browser, operating system and hosting provider still process ordinary device and request metadata.

## 13. Known limitations

- Large-file neural imputation remains unimplemented and disabled. This is a future enhancement, not part of this release.
- Custom validation rules remain unimplemented.
- The autoencoder remains numeric-only.
- The 1M-row path used about 980 MB of JavaScript heap.
- The ZIP guard has a synthetic bomb test, not a full real-world bomb sample.
- No independent security audit or penetration test.
- Full screen-reader compatibility is untested.
- `xlsx` installs from the official SheetJS CDN, not npm. Builds need access to that host.
- Excel workbooks are parsed in memory.
- There is no hard cap for CSV size or total tab memory.

## 14. Exact release commit

`cfe8ee2` — `Harden dependencies and untrusted spreadsheet handling`

This report is committed after the release commit. The source and dependency tree at `cfe8ee2` is the release candidate. No tag was created.

## 15. Final GO or NO-GO recommendation

**GO for public release**, subject to these conditions:

1. Deploy only the static production build from `cfe8ee2`.
2. Keep the approved privacy statement and its caveats in the privacy policy.
3. State that large-file neural imputation and custom validation rules are not available.
4. Keep `npm audit --omit=dev` at zero and review advisories before each release.
5. Use HTTPS and standard static-host security headers.
6. Keep the Excel size and archive guards enabled.
7. Do not claim complete security, zero storage or zero metadata.

The previous NO-GO reasons are resolved: the Excel advisories are fixed, the production audit is clean, privacy was verified with sentinel data, the 50 MB+ export round trip passed, and essential keyboard operations work. The remaining limits are documented scope exclusions and residual risks, not release blockers for a local browser product.
