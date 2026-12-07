# CP-PL-PDE-01B requirement traceability

| Requirement | Implementation evidence | Verification |
|---|---|---|
| FR-A1 | Lead intake API and form; required name, client, type, source and first assignee; New default | PostgreSQL integration test; inline validation |
| FR-A2 | Seven database-configured lead types, editable required fields and default checklists | Seed idempotency; dynamic required-field API tests |
| FR-A3 | Normalized client and lead duplicate checks with open-existing/continue UI | Matching unit tests and integration tests |
| FR-A4 | Table, Kanban, due-date calendar and timeline; stage/type/client/assignee/source/date/stuck/inactivity filters; per-user saved views | API filter and saved-view tests; UI build |
| FR-A5 | Search across lead/client data, BOQ descriptions, part numbers, notes and post text | PostgreSQL search integration tests; search projection excludes cost fields |
| FR-A6 | Multi-lead assignment, gated stage changes and selected-row CSV export | Bulk API integration tests and UI build |
| FR-A7 | Completeness percentage and missing-item list on each lead detail | API completeness test and lead-detail rendering |
| FR-B1 | Client/contact/site create, edit, search, retrieve and archive; duplicate detection; transactional version-checked merge | PostgreSQL integration tests, merge conflict and audit checks |
| FR-B2 | Client leads, quotes, purchase orders, last interaction and count/value win rates | Client detail API integration tests |
| FR-B3 | Client preferred language and currency; lead quote currency defaults from client preference | Migration replay and client/lead integration tests |
| FR-C1 | Configurable stages and transactional StageHistory with optional actor, timestamp and reason | Stage transition and history integration tests |
| FR-C2 | Server gates for Costing, Quoted, PO received, Handed over, Stuck and Lost | Positive and negative stage-gate integration tests |
| FR-C3 | Structured missing-item responses shown beside the stage control | API response assertions and UI error rendering |
| FR-D1 | Multiple assignees, lead-level roles and assignment history | Assignment, reassignment and stale-version integration tests |
| FR-D2 | Team workload with open lead/task counts and discipline filter | Workload endpoint integration tests and UI build |
| FR-D3 | Deactivation prompts for reassignment; open work is reassigned while history remains | PostgreSQL deactivation and attribution integration tests |

## Architecture and preservation

- Keep the existing 55 Prisma models. The only schema extension in this phase is Client.preferredLanguage.
- Preserve the four seeded roles and their permission definitions. No new authorization guards or role hierarchy are introduced in CP-PL-PDE-01B.
- Audit actor IDs remain optional. No actor is inferred when the user has not explicitly selected audit attribution.
- Core writes use PostgreSQL transactions and version-checked updates. Bulk operations report per-lead results and reuse individual workflow operations.
- Keep the modular monolith: Next.js UI, NestJS API, domain helpers and Prisma data access.
- All calculations and matching remain deterministic and inference-only. No model training, gradient descent, backpropagation or parameter-update loops are introduced.
- The repository remains public and delivery targets main.