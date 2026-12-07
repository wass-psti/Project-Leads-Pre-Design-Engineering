# CP-PL-PDE-01D — BOQ and costing — certified

Baseline: 0232ca3d99a7513a37ef30bdecbb3fc9b7262101 / 47773497723.

| Requirement | Certified design |
|---|---|
| FR-F1 | Lead-scoped line CRUD/archive, reorder, section, paste mapping/preview/atomic import, append clone |
| FR-F2 / R1 | Description, part, quantity, unit, verbatim note, x/y low-information flag, buying price/currency |
| FR-F3 / R2 | Deterministic decimal engine, effective global markup default 35, never line-specific |
| FR-F4 | Distinguish zero, missing price and missing FX; readiness (issuance stays phase 01F) |
| FR-F5 | Configured active units and normalized aliases |
| FR-F6 / R3 | Active currencies, dated FX, direct/inverse/triangulation, no writes to quote snapshots |
| FR-F7 / R5 | Cost/margin projections and price writes only in explicitly disposable synthetic CI with existing Admin/Sales role selection. Default omits protected fields and disallows price writes. NOT real authenticated enforcement. Production costing activation blocked pending authorized identity integration. |
| FR-F8 | Append-only AuditLog snapshot per mutation, immutable calculated values, history comparison |
| FR-F9 | Price-specific refresh timestamp carried in revisions (not generic updatedAt), configurable 90-day default; unknown legacy age flagged stale |

Existing lead version is the aggregate optimistic concurrency token; line version protects edits, archive is non-destructive, reorder uses unused temporary slots. No migrations or application dependencies. Global setting and FX maintenance are synthetic Admin-only until trusted identity exists. No production financial data, no training mechanisms. Revision snapshots capture the calculated values at mutation time; changes to global rates/settings are separately audited, live workspace recalculates. Clone appends and preserves price age when explicitly copying prices. Source BOQ is not altered.

Nonproduction functional closure: commit `8ae2137df4b29556a99725b2d7e9d17680641f9e`, workflow `47787589212`: 51/51 automated tests, 14/14 gates, 27/27 browser stages, 4/4 scenarios. Production authentication and activation remain outside certification.
