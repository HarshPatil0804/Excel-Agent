# Excel-Agent — Phase 7 UI/UX Release Report

Date: 12 December 2026

Status: **GO for public deployment**, with the limitations below.

Release commit: `7ec9a2a` (the UI, docs and screenshots in this phase).

## 1. Original interface assessment

The Phase 6 application was functionally complete but visually dense. The main findings from the browser audit and the before screenshots were:

- No landing page. A new user arrived at an upload card inside an unstyled dark workspace.
- No navigation. Every tool (preview, profiling, quality, Smart Clean, AI, history, export) appeared in one long column, so users had to scroll to discover features.
- Mixed type sizes, many labels at 8–11 px, centred utility text and inconsistent spacing between cards, tables and callouts.
- Provenance was hard to read: estimated cells and cell decisions relied heavily on colour; Smart Clean groups looked like unrelated rows.
- The AI panel had no scoped layout. Controls and comparison tables fell back to browser defaults.
- Theme control, help, local-processing status and dataset identity were missing or scattered.
- Error, progress and empty states existed but were visually weak.

The underlying engine, workers, DuckDB path, TensorFlow path, cancellation, virtualisation, memory safeguards and export semantics were already verified. The redesign did not change them.

## 2. Design decisions

- Built an additive `src/styles/design-system.css` layer after `globals.css`. This avoids destabilising the verified components while replacing tokens, type, spacing and surfaces consistently.
- Kept one `DataWorkspace` instance across the landing-to-workspace transition. The shell changes around it, so a loaded dataset is not lost when the workspace opens.
- Used the existing Zustand state and section IDs. Navigation scrolls to real implemented sections; no placeholder pages were added.
- Used system sans-serif and system monospace stacks. No external font, analytics, telemetry, AI service or dataset request was added.
- Stored only the non-sensitive `excel-agent-theme` preference. Dataset contents, decisions and recipes keep their existing storage rules.
- Preferred CSS and existing dependencies. No package was added for the UI.

### Palette

| Token | Light | Dark |
|---|---|---|
| Background | `#F8FAFC` | `#0B1220` |
| Surface | `#FFFFFF` | `#111C2E` |
| Primary | `#0891B2` | `#22D3EE` |
| AI accent | `#7C3AED` | `#8B5CF6` |
| Success | `#15803D` | `#22C55E` |
| Warning | `#B45309` | `#F59E0B` |

Primary buttons use the darker teal (`#0E7490`) with white text in light mode and cyan with dark text (`#04151D`) in dark mode, so the action label stays above 4.5:1.

## 3. Implemented improvements

### Landing and onboarding

- Brand lockup, `EXCEL-AGENT`, `BETA`, local-only indicator, theme control and help.
- “Clean data. Clear decisions.”, “Intelligent data cleaning with AI…” and “Your Data. Your Browser. Your Control.”
- Drag-and-drop panel, browse button, formats, size guidance and the verified privacy statement.
- Synthetic 40-row sample with leading-zero IDs, duplicate rows and missing revenue for a realistic first run.
- Upload → Understand → Clean → Review → Export strip and three trust cards.

### Workspace shell

- Collapsible sidebar with dataset identity, status chip and eight real sections: Overview, Data Explorer, Data Profiling, Smart Clean, AI Imputation, Data Quality, Change History, Export Data.
- Top bar with dataset name, dimensions, local-processing pill, three-way appearance control, help and Start over.
- Mobile drawer with scrim, keyboard-labelled controls and a hidden large-file AI item.
- Help dialog with workflow and privacy caveats, initial focus, focus trap, Escape close and focus return.
- Skip link, persistent local-processing reminder and compact footer.

### Overview and data grid

- Real summary cards: rows, columns, file size, duplicate rows and missing values.
- Missing-value ledger: original, current, retained, formula recovered, model estimated, not applicable and deferred.
- Sticky header and virtualised preview retained.
- Text markers for `empty`, `Est.`, `Filled`, `N/A`, `?`, `Later`, `Kept` and `Rejected`, so provenance is not colour-only.
- Original values are presented as strings. Leading zeros and long integers were verified in a live upload (`000123` stayed `000123`).
- Search, filters, column types, profiling bars and cell decisions remain available.

### Smart Clean

- Grouped review with a readable summary line, affected count and expandable columns and before → after samples.
- Explanatory copy distinguishes automatic low-risk groups from risky proposals.
- Risky proposal cards now show `Approval required` and the engine’s reason.
- Accepted, customised, skipped and deferred decisions keep their existing dry-run and confirmation path.

### AI and neural comparison

- Analysis, missing-column summary and predictor controls are grouped in a two-column card.
- Comparison table shows method, validation metric and recommendation, with observed training rows, missing cells, elapsed time and backend.
- Estimated-value preview lists row numbers and values.
- Advanced predictors, patterns and formulas are inside progressive disclosure.
- The UI states that masking measures pattern recovery, that the system can abstain, that neural models are not automatically better and that large-file neural imputation is disabled.
- No decorative training animation was added.

### Quality and history

- Quality dashboard retains completeness, uniqueness, validity, consistency, before/after metrics, type counts and repeated values. No composite score was invented.
- Review progress shows active transformation count, cells changed, estimated and flagged counts, and a 0-based progress bar when there are no proposals.
- Change history keeps operation names, scope, counts, samples, undo, redo and reset. Counts stay synchronised after each action.

### Export

- Export panel has a real summary: rows, columns, missing retained, estimated and recovered.
- Supported formats only (CSV, XLSX, JSON/JSONL), optional columns, original names, BOM, formula-injection note, progress, cancellation, verification and reports.
- Browser verification downloaded `sample-retail-orders_cleaned.csv` with no failure.

### Feedback, errors and responsiveness

- Parsing, profiling, Smart Clean, training and export progress keep their existing real data; no invented percentages were added.
- Invalid JSON surfaced “This JSON file is invalid or incomplete.” as a live alert.
- Empty states, skeleton loaders and callouts were restyled without changing behaviour.
- Layout tested at 1366, 1440 and 1920 px, tablet (834 px) and mobile (390 px). The document `scrollWidth` equalled the viewport width at every tested size; wide tables scroll inside their own container.
- Reduced motion collapses transitions to approximately `0.00001s`.

## 4. Before and after

Before:

![Before landing](audit-fixtures/before-landing.png)

![Before workspace](audit-fixtures/before-workspace.png)

After:

![Landing](audit-fixtures/after-landing-light.png)

![Light workspace](audit-fixtures/after-workspace-light.png)

![Dark workspace](audit-fixtures/after-workspace-dark.png)

![Data profiling](audit-fixtures/after-data-profiling.png)

![Smart Clean](audit-fixtures/after-smart-clean.png)

![AI model comparison](audit-fixtures/after-ai-model-comparison.png)

![Cell decisions](audit-fixtures/after-missing-value-decisions.png)

![Data quality](audit-fixtures/after-data-quality.png)

![Change history](audit-fixtures/after-change-history.png)

![Export](audit-fixtures/after-export.png)

Additional responsive evidence: [tablet](audit-fixtures/after-tablet.png) and [mobile](audit-fixtures/after-mobile.png).

## 5. Responsive and accessibility verification

| Check | Result |
|---|---|
| 1366 px | No page-level horizontal scroll; sidebar visible; 3-column detail layout |
| 1440 px | No page-level horizontal scroll; five summary cards in one row |
| 1920 px | No page-level horizontal scroll; content width constrained |
| 834 px tablet | Drawer navigation; footer removed; no overlap with the menu button |
| 390 px mobile | Drawer navigation; stacked cards; horizontal scroll confined to the table |
| Keyboard | Theme buttons, sidebar, help, Smart Clean and cell actions reachable in order |
| Focus | Visible ring measured as `solid 1.6px rgb(8, 145, 178)`; help returns focus to its trigger |
| Dialog | Help has `role="dialog"`, `aria-modal`, labelled title, initial focus, Tab trap and Escape close |
| Reduced motion | Transition duration reduced to approximately `0.00001s` |
| Contrast samples | Light nav 7.58:1, active nav 5.15:1, local pill 4.79:1; dark nav 11.51:1, active nav 9.79:1, local pill 6.54:1; primary button 5.36:1 in light mode; dark mode uses a dark label on cyan |
| Status announcements | Error alert, parsing progress and operation progress use live/status semantics |

Full screen-reader testing with NVDA or VoiceOver was not performed. The report does not claim complete WCAG conformance.

## 6. Automated verification

| Command | Result |
|---|---|
| `npm run lint` | Pass, exit 0 |
| `npx tsc -b` | Pass, exit 0 |
| `npm test` | **195 / 195 passed, 23 files** (192 baseline + 3 new shell tests) |
| `npm run build` | Pass, exit 0 |
| `npm run test:scale` | Pass, 1M-row DuckDB bundle streamed in 212 bounded chunks |
| `npm audit` | 0 vulnerabilities |
| `npm audit --omit=dev` | 0 vulnerabilities |

New tests cover the product promise and workflow, the modal help dialog with Escape close, and the accessible three-way appearance control.

## 7. Browser verification

| Workflow | Observed result |
|---|---|
| Upload | 3-row CSV parsed; `000123` preserved; 3 rows × 4 columns |
| Sample dataset | 40 rows × 7 columns; 7 missing values; duplicate rows present |
| Profiling | Column types, null bars, repeated values and issues rendered |
| Smart Clean | 6 automatic groups and 2 decisions; groups expand to show columns and samples |
| Statistical/model comparison | 33 observed rows, 7 missing cells, recommendation and alternatives shown in about 14 s on the sample |
| Apply estimates | Confirmation dialog, 7 cells estimated, missing count changed from 7 to 0 |
| Cell decisions | Estimated cell selected; Keep, Not applicable, Investigate, Defer, Reject estimate and Clear available |
| Undo / redo / reset | Missing count moved 0 → 7 → 0 → 7 with synchronised ledger and history |
| Export | `sample-retail-orders_cleaned.csv` downloaded; no download failure |
| Error state | Invalid JSON produced a live error and returned to the uploader |
| Theme | Light, dark and system modes switch; only the theme key is stored |
| Privacy network | No application-origin external requests. The preview host injects its own Cloudflare beacon; no application code references analytics or a CDN font |

## 8. Performance comparison

The redesign changed presentation only. Workers, DuckDB, TensorFlow, cancellation and the cleaning pipeline are untouched.

| Measurement | Phase 6 | Phase 7 | Note |
|---|---|---|---|
| Main application chunk | 1,913.71 kB | 1,913.71 kB | Unchanged |
| CSS bundle | — | 65.09 kB (13.52 kB gzip) | New design-system layer |
| 1M-row DuckDB bundle | 8.65 s, 174.5 MB peak RSS | 9.54 s, 179.3 MB peak RSS | Within test-VM run variance; 212 chunks unchanged |
| Sample comparison | about 62 s on the larger fixture | about 14 s on the 40-row sample | Different fixture; not a before/after claim |

No processing regression was observed. Bundle growth is limited to CSS; no new runtime dependency was added.

## 9. Security and privacy verification

- No backend, telemetry, analytics SDK, external AI call or external font request was added.
- Dataset contents are still processed locally and are not persisted by the redesign.
- Only `excel-agent-theme` is written to `localStorage`.
- Export retains formula-injection protection and the verified format semantics.
- The hosting page in this preview environment injects Cloudflare Insights. That script belongs to the preview host, not the Excel-Agent bundle; a static search of the project found no reference to it. Deployment owners should confirm their host’s own injection policy.
- Browser, hosting and saved-file caveats remain in the help dialog and README.

## 10. Remaining limitations

- Export is an inline, navigable panel rather than a modal export dialog. It carries the required summary, format, progress and cancellation controls.
- Full screen-reader testing (NVDA/VoiceOver) and automated cross-browser testing (Firefox/Safari) were not part of this phase.
- The sample is intentionally small. Very large files still inherit the Phase 6 memory limits and the disabled large-file neural path.
- The preview host’s Cloudflare beacon is outside the application bundle and must be reviewed at deployment.
- Smart Clean summaries use the engine’s existing labels (for example “repair mojibake”); no new validation rules or cleaning semantics were introduced.
- The synthetic sample and audit fixtures are test data only and are not loaded automatically.

## 11. Recommendation

**GO** for deployment of the redesign, with the Phase 6 scope limits and the limitations above. The verified data-processing behaviour is unchanged, all 195 tests pass, lint/TypeScript/build/scale pass, both audits report zero vulnerabilities, and the principal upload, cleaning, imputation, decision, history and export workflows were exercised in a real browser.
