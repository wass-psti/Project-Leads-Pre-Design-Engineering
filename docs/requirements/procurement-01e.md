# CP-PL-PDE-01E — Procurement implementation (open)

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
