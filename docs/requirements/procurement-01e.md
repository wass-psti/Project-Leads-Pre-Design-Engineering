# CP-PL-PDE-01E — Procurement implementation (nonproduction certified)

Baseline: 8ae2137df4b29556a99725b2d7e9d17680641f9e / 47787589212.

| Requirement | Current implementation / remaining scope |
|---|---|
| FR-K1 | Product registry API, categories, unit aliases, default supplier, prices; search UI implemented; datasheet remains pending |
| FR-K2 | Catalog-to-BOQ mutation copies product data, quantity 1, empty note; price copy uses commercial context; unknown price age stays stale |
| FR-K3 | Existing synthetic commercial access reused; protected product prices omitted in ordinary responses; supplier-product price changes audited; dedicated history UI pending |
| FR-K4 | Identity migration permits same part number under different brands, normalized duplicate detection; mapped Excel import implemented |
| FR-K5 | RFQ application and explicit catalog price synchronization pending |
| FR-L1 | Supplier and contact create/update, primary contact, terms, brands, lead time; UI implemented; acceptance pending |
| FR-L2 | Archive retains referenced records; explicit reassignment workflow pending |
| FR-L3 | Supplier scorecards pending |
| FR-M1 | RFQ selection and creation pending |
| FR-M2 | RFQ state machine, generated document and disposable email acceptance pending |
| FR-M3 | Manual and spreadsheet replies pending |
| FR-M4 | Common-currency quote comparison pending |
| FR-M5 | Transactional application through BOQ revision mechanism pending |
| FR-M6 | Overdue follow-ups pending |
| FR-M7 | Existing synthetic commercial boundary will apply to RFQ data; no trusted identity yet |

R1–R3 remain authoritative in BOQ; no individual markup. R5 does not treat audit attribution as authenticated identity. The one identity migration replaces global part number uniqueness; duplicate normalized historical identities cause migration failure rather than silent data loss. No production migration activation authorized. No new package dependencies or training mechanisms.

Initial catalog/supplier implementation acceptance adds five PostgreSQL integration tests and four Chromium stages. RFQ workflow remains open. The product identity migration passed fresh replay and drift checks in workflow 47791542028; initial OpenAPI order mismatch corrected in b7cdd17.

RFQ API candidate: draft create/update, generated CSV spreadsheet, disposable Mailpit HTTP send, SENT-only replies and mapped TSV imports, explicit finalize/cancel, FX comparison and transactional BOQ application with optional supplier-product price synchronization. Source line versions are captured in draft audit records and validated during application. No real email provider is configured. The synthetic send is an external side effect inside a bounded transaction, not an exactly-once production dispatch protocol; production transport/reconciliation requires separate authorization. Catalog/supplier initial certification: 7e958536b7007a7b03e58ba9d8da0eba557709e0 / 47792410084 (56 tests, 14 gates, 31 browser stages, 5 scenarios). RFQ UI and integration acceptance remain pending.

Native PDF datasheets now reuse certified object-storage and scanner adapters, StoredFile and Attachment with fileVersion. Product current-file pointer and optimistic version update share the same database transaction. Previous clean files remain downloadable by their product association. RFQ scorecard and UI are implemented candidates; expanded certification pending.

Expanded acceptance candidate: six RFQ/datasheet PostgreSQL integration cases and four RFQ Chromium stages; actual Mailpit inbox attachment bytes, S3 signed PDF bytes, scan rejection, source-version checks, scorecards and regression coverage. Production mail and trusted identity remain outside scope.

RFQ/datasheet implementation passed 62 automated tests, 14 gates, 35 browser stages, 6 scenarios on a9b8317322bd2323822120ab114d123cef97887c / 47794517705. Final lifecycle refinements add category rename/archive, active/inactive supplier status, explicit default-product reassignment (no historical BOQ/RFQ rewrite), protected supplier price history, mixed-currency RFQ comparison and browser datasheet/mapping/ordinary-role acceptance. Final target: 63 tests, 14 gates, 38 browser stages, 6 scenarios. Production mail, trusted identity and production storage remain outside scope.

## Functional closure

CP-PL-PDE-01E and 01E.1 closed on 56c05a3cb33d4767cdcda431d10efa539e4a10e7 / workflow 47795370812: 63/63 tests, 14/14 gates, 38/38 Chromium stages, 6/6 scenarios. Earlier candidate notes record development history. Production authentication, live mail, scheduler activation and deployment remain outside this certification.
