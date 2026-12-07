# API module contract map

The generated NestJS document currently exposes the implemented health endpoint. The following versioned resource groups are approved module boundaries; their CRUD operations are added with their functional milestones and are not represented as working endpoints yet.

| Module | Planned resource group | Source requirements |
|---|---|---|
| A — Leads | `/api/v1/leads` | FR-A1–A7 |
| B — Clients | `/api/v1/clients`, `/contacts`, `/sites` | FR-B1–B3 |
| C — Pipeline | `/api/v1/stages`, `/leads/{id}/stage` | FR-C1–C4 |
| D — Assignment | `/api/v1/leads/{id}/assignees`, `/workload` | FR-D1–D3 |
| E — Engineering | `/api/v1/leads/{id}/engineering`, `/assumptions`, `/risks`, `/questions` | FR-E1–E6 |
| F — BOQ | `/api/v1/leads/{id}/boq-lines` | FR-F1–F9, R1–R3 |
| G — Quotes | `/api/v1/leads/{id}/quotes`, `/quotes/{id}` | FR-G1–G9 |
| H — Activity | `/api/v1/leads/{id}/posts`, `/posts/{id}` | FR-H1–H6 |
| I — Documents | `/api/v1/documents` | FR-I1–I3 |
| J — Tasks | `/api/v1/leads/{id}/tasks`, `/tasks/{id}` | FR-J1–J3 |
| K — Catalog | `/api/v1/products` | FR-K1–K5 |
| L — Suppliers | `/api/v1/suppliers` | FR-L1–L3 |
| M — RFQs | `/api/v1/rfqs` | FR-M1–M7 |
| N — Handover | `/api/v1/handovers`, `/projects` | FR-N1–N9, R4 |
| O — Reporting | `/api/v1/dashboards`, `/reports` | FR-O1–O6 |
| P — Administration | `/api/v1/admin/users`, `/config`, `/fx-rates`, `/markup`, `/audit-log`, `/import-runs` | FR-P1–P7 |

Contract conventions: JSON, `/api/v1`, decimal strings for money, currency codes on every amount, structured validation errors, version-based conditional updates, HTTP 409 for stale writes and idempotency keys for duplicate-sensitive operations.
