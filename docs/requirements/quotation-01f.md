# CP-PL-PDE-01F — Quotations (open)

Certified baseline: 56c05a3cb33d4767cdcda431d10efa539e4a10e7 / 47795370812 (63 tests, 14 gates, 38 stages, 6 scenarios).

| Requirement | Implementation / outstanding scope |
|---|---|
| FR-G1 | BOQ-driven draft API, terms, letterhead and customer content snapshot; PDF/DOCX and UI pending |
| FR-G2 | Transaction-serialized annual quote numbering and revision creation; supersession on issue pending |
| FR-G3 | Separate internal FX, markup and tax snapshots; exact customer price strings and frozen client data; issuance immutability acceptance pending |
| FR-G4 | Draft default validity 30 days in Asia/Manila; remaining transitions and scheduler pending |
| FR-G5 | PDF mail, delivery evidence and lead post pending |
| FR-G6 | Optional base-currency approval threshold pending |
| FR-G7 | Explicit customer-only structured projection; document allowlist tests pending |
| FR-G8 | Scheduled follow-ups/contact log pending |
| FR-G9 | Tender tracking and native attachments pending |

R1 verbatim internal QuoteLine notes; showNotes controls customer snapshot. R2 global markup reused; no override. R3 dated FX via existing engine, valid zero prices distinguished from pending and missing FX. Section 8: line totals from existing decimal engine, tax rounded half-up at currency minor unit, default PHP VAT 12%, other currencies require configured tax rule (including explicit zero). R5 synthetic commercial context preserved; audit attribution is not authentication. Drafts only generated when BOQ and tax ready because QuoteLine selling fields are nonnullable; preview reports blockers without persisting fake amounts. Draft refresh is explicit; issuance must revalidate against current BOQ and pricing. One nullable customerSnapshot column preserves exact customer content without inventing historical data. No production changes.

Draft workspace candidate: preview, create, edit, historical customer-content view and synthetic Admin tax configuration. Added 3 domain tests, 5 PostgreSQL cases and 2 Chromium stages (target 71 tests, 40 stages, 7 scenarios). Issuance, actual documents, approval, expiry, scheduled follow-ups and tender functionality remain open.

Document generation candidate: PDFMake 0.3.16 and docx 9.16.2, resolved by read-only disposable CI workflow 47798881860. Both formats derive from one explicit customer-only document model. Draft downloads are real binary files. Issued retrieval deliberately requires the original stored bytes and is not yet implemented. Document extraction, visual layout and issuance acceptance remain open.

Workflow 47798881888 verified 71 automated tests, but the second quotation browser stage failed because the parent load callback unmounted the workspace after save. The parent now updates its quotation summary and lead version in place; assertions retained.

Issuance candidate: revalidate BOQ/client/tax/markup, configurable optional base-currency approval policy, approval evidence bound to version and policy, scanned PDF/DOCX storage with immutable signed retrieval, actual disposable Mailpit attachment receipt and checksum, revision supersession only on successful issue, lead system post and acceptance/rejection transitions. Scheduled follow-up rows created on send; actual scheduler still pending. Production transport is deliberately not activated; external-mail vs database crash reconciliation is outside synthetic certification.

Scheduler candidate: enabled explicitly in disposable CI, 1-second test interval, 60-second configured runtime interval; Manila-date expiry, cancellation of terminal quote follow-ups, idempotent due-reminder lead posts plus audited customer-contact completion. No actual production scheduler environment changed. Production activation remains separate.

Tender candidate: lead-scoped records, Manila deadline/actual submission time, bid bond status, preparing/submitted/won/lost state, versioned scanned PDF/DOCX/XLSX attachments and signed scoped retrieval. Office uploads verify matching MIME, filename and ZIP signature (not full OOXML semantic validation). No new tender database structures. Expanded acceptance pending.

Expanded acceptance candidate: six issuance/scheduler/tender PostgreSQL integration tests, real PDF text extraction using Poppler and DOCX XML extraction using Python standard library, exact mailbox/storage bytes, actual interval-triggered expiry and reminders, historical document preservation and four additional browser stages. Targets: 79 automated tests, 14 quality gates, 44 browser stages and 7 scenarios. Earlier draft/document workspace baseline 56917eafb80a5fd23e395fbe16eb95d790dbf5d5 / 47799562902 passed 73 tests, 14 gates, 40 browser stages and 7 scenarios.

Final pricing reconciliation candidate: draft binary export now revalidates current commercial/customer content using the same snapshot check as issuance. Added one foreign-currency integration case covering explicit zero tax, missing FX, base-currency threshold, approval invalidation after FX change, margin warning, rejection and frozen earlier FX snapshot. Target 80 automated tests, 44 browser stages, seven scenarios; prior acceptance assertions retained.

## CP-PL-PDE-01F.1 — Acceptance isolation

Workflow 47801505511 (ae29456bee3c4f95a0ea14a94ce1b5cd29fdf111) passed 79 tests, 14 quality gates, 44 Chromium stages and seven scenarios, including issued document, mail receipt, reminder/expiry and tender acceptance. Workflow 47802162216 (41c0a21d4ad533931575828f84aaeb80eed01b0d) passed all seven quotation issuance cases but one existing RFQ missing-SAR-rate assertion failed because parallel suites shared the active SAR rate. The foreign-currency case now uses a dedicated, disposable CAD fixture (not a production or seeded currency change) and retires it after use. All expected amounts, approval checks, stale export checks and original RFQ/BOQ assertions remain intact. Full recertification pending.

Cross-module acceptance correction: client quote metrics now select the latest non-draft/non-pending revision before applying the existing Sent/Accepted reporting filter. A replacement draft must not remove a currently issued quote from the client totals. Existing quotation integration cases additionally assert quoted-stage rejection before send, successful quoted-stage transition after send, PO-stage rejection before acceptance, successful PO-stage transition after acceptance, and client metrics before/after replacement issuance. No pipeline gate implementation or reporting formula changed. Recertification pending.

Display parity correction: the server derives a two-decimal selling-unit display string using the existing document decimal formatter for both draft preview and saved quote reads, without rounding the exact persisted price. The browser verifies 135.00 while the existing API calculation test retains the exact 135 value. No new dependency or storage field.

## Functional closure

CP-PL-PDE-01F and 01F.1 certified on 6b6b96c475d5888912023c341511fd187d8f5561 / 47803898553: 80/80 automated tests, 14/14 gates, 44/44 Chromium stages, seven scenarios. Production email and live customer/supplier delivery explicitly deferred by user. Disposable mailbox acceptance retained. Earlier candidate wording records history.
