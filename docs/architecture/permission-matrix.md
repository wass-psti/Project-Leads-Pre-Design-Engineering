# Roles, permissions and protected fields

This document preserves the four roles and capability matrix from Section 4. The initial database seed stores role and permission definitions; endpoint enforcement is implemented in the later API authorization milestone.

## Role matrix

| Capability | Admin | Sales / estimator | Engineer | Viewer |
|---|---:|---:|---:|---:|
| Read leads, clients, stages and assignees | Yes | Yes | Yes | Yes |
| Create/edit leads and clients | Yes | Yes | No | No |
| Change stages within gates | Yes | Yes | No | No |
| See buying prices, costs and margins | Yes | Yes | No | No |
| Edit BOQ quantities, units and prices | Yes | Yes | No | No |
| Edit BOQ notes | Yes | Yes | Yes | No |
| Create, send and revise quotes | Yes | Yes | No | No |
| View selling prices and quote totals | Yes | Yes | Yes | Yes |
| View catalog parts | Yes | Yes | Yes, no prices | Yes, no prices |
| Edit catalog parts and prices | Yes | Yes | No | No |
| View and use suppliers and RFQs | Yes | Yes | No | No |
| Post updates, reply, mention and attach | Yes | Yes | Yes | Read only |
| Run handover and issue project code | Yes | Yes | No | No |
| Edit FX rates and markup | Yes | No | No | No |
| Manage users, roles, configuration and audit log | Yes | No | No | No |
| Export data | Yes | Yes, no cost data for others | No | No |

One user has one role. Project-manager assignment is a lead-level relationship and grants no additional access.

## Endpoint capability groups

| Endpoint group | Admin | Sales / estimator | Engineer | Viewer |
|---|---|---|---|---|
| `/api/v1/leads`, `/clients`, `/contacts`, `/sites` | Read/write | Read/write | Read | Read |
| `/api/v1/pipeline`, `/stages` | Read/change | Read/change | Read | Read |
| `/api/v1/assignments`, `/workload` | Read/manage | Read/manage | Read | Read |
| `/api/v1/engineering` | Read/write | Read/write | Read/write | Not exposed |
| `/api/v1/leads/{id}/boq` | Read/write/cost | Read/write/cost | Read and edit notes | Read selling values |
| `/api/v1/quotes` | Read/write/cost | Read/write/cost | Read selling totals | Read selling totals |
| `/api/v1/catalog` | Read/write/cost | Read/write/cost | Read without prices | Read without prices |
| `/api/v1/suppliers`, `/rfqs` | Read/write | Read/write | Not exposed | Not exposed |
| `/api/v1/activity`, `/documents` | Read/write | Read/write | Read/write | Read |
| `/api/v1/tasks` | Read/write | Read/write | Read/write | Not exposed |
| `/api/v1/handovers`, `/projects` | Read/manage | Read/manage | Not exposed | Not exposed |
| `/api/v1/reports` | All reports | Pipeline, operations and financial | Not exposed | Not exposed |
| `/api/v1/admin/users`, `/config`, `/fx-rates`, `/markup`, `/audit-log` | Read/write | No | No | No |
| `/api/v1/exports` | Export | Export without protected cost data for others | No | No |

## R5 protected fields

| Entity | Protected fields |
|---|---|
| BoqLine | `buyingPrice`, `buyingCurrencyCode` |
| Quote | `costTotal`, `marginTotal`, `marginPct` |
| QuoteLine | `unitCost` |
| Product | `listBuyingPrice`, `currencyCode` when paired with its buying price |
| SupplierProduct | `lastPrice`, `currencyCode` when paired with its buying price |
| RfqLine | `quotedPrice`, `quotedCurrencyCode`, `quotedLeadTimeDays` |

Engineer and Viewer responses must omit protected properties entirely. Unpriced lines remain visible as “Pending price”. RFQ screens and data are not exposed to Engineer or Viewer.

The same field policy must be applied to API responses, search, exports, PDFs, email notifications, dashboards and the audit-log view. Customer-facing quote documents never include buying price, cost or margin.
