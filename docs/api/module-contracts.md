# API module contract map

The API is versioned under /api/v1. CP-PL-PDE-01B implements the first complete client and lead-management workflow in the existing NestJS modular monolith.

## Implemented in CP-PL-PDE-01B

| Module | Endpoints | Functional requirements |
|---|---|---|
| Leads | GET/POST /leads, GET/PATCH /leads/{id}, POST /leads/duplicate-check | FR-A1–A5, FR-A7 |
| Bulk lead actions | POST /leads/bulk/assign, POST /leads/bulk/stage | FR-A6 |
| Assignments | PUT /leads/{id}/assignees | FR-D1 |
| Lead checklist | PATCH /leads/{id}/tasks/{taskId} | FR-A2 |
| Pipeline | GET/POST /stages, PATCH /stages/{id}, POST /leads/{id}/stage | FR-C1–C3 |
| Lead configuration | GET/POST /lead-types, PATCH /lead-types/{id}, GET /lead-sources, GET/POST /lost-reasons, PATCH /lost-reasons/{id} | FR-A2, FR-C1–C3 |
| Clients | GET/POST /clients, GET/PATCH /clients/{id}, POST /clients/duplicate-check, POST /clients/{id}/merge | FR-B1–B3 |
| Contacts and sites | POST/PATCH/DELETE /clients/{id}/contacts/{contactId}, POST/PATCH/DELETE /clients/{id}/sites/{siteId} | FR-B1 |
| Team directory | GET/POST /users, PATCH /users/{id}, POST /users/{id}/deactivate | FR-D3 |
| Saved views | GET/POST /users/{id}/saved-views | FR-A4 |
| Workload | GET /users/workload?discipline={tag} | FR-D2 |

## CP-PL-PDE-01C candidate endpoints

| Resource | Endpoints |
|---|---|
| Workspace | GET /leads/{leadId}/engineering |
| Brief | PATCH /leads/{leadId}/engineering/brief |
| Discipline template | POST /leads/{leadId}/engineering/template |
| Register | POST /leads/{leadId}/engineering/register; PATCH /leads/{leadId}/engineering/register/{id} |
| Site visits | POST /leads/{leadId}/engineering/site-visits; PATCH /leads/{leadId}/engineering/site-visits/{id} |
| Deliverables | POST /leads/{leadId}/engineering/deliverables; PATCH /leads/{leadId}/engineering/deliverables/{id} |
| Optional technical review policy | PATCH /leads/{leadId}/engineering/review-policy |

## Later module boundaries

| Module | Planned resource group | Source requirements |
|---|---|---|
| F — BOQ | /leads/{id}/boq-lines | FR-F1–F9, R1–R3 |
| G — Quotes | /leads/{id}/quotes, /quotes/{id} | FR-G1–G9 |
| H — Activity | /leads/{id}/posts, /posts/{id} | FR-H1–H6 |
| I — Documents | /documents | FR-I1–I3 |
| J — Tasks | /leads/{id}/tasks, /tasks/{id} | FR-J1–J3 |
| K — Catalog | /products | FR-K1–K5 |
| L — Suppliers | /suppliers | FR-L1–L3 |
| M — RFQs | /rfqs | FR-M1–M7 |
| N — Handover | /handovers, /projects | FR-N1–N9, R4 |
| O — Reporting | /dashboards, /reports | FR-O1–O6 |
| P — Administration | /admin/users, /config, /fx-rates, /markup, /audit-log, /import-runs | FR-P1–P7 |

## Contract conventions

- JSON payloads and structured validation errors.
- Optimistic version values on editable client, lead, assignment and stage records.
- HTTP 409 for stale writes and stage-gate failures.
- Money remains stored as PostgreSQL numeric values and represented as decimal strings at API boundaries.
- Audit attribution is optional until a real authenticated identity provider is available.
- No additional authorization guards or role restrictions are introduced by CP-PL-PDE-01B.
### FR-E4 native site-visit photos

`GET` and multipart `POST /leads/{leadId}/engineering/site-visits/{visitId}/photos` (field `photo`); `GET /leads/{leadId}/engineering/site-visits/{visitId}/photos/{attachmentId}/download` returns an expiring signed URL. All lookups verify lead/visit/attachment association and clean scan state. Maximum 5 MiB; JPEG, PNG and WebP only.

## CP-PL-PDE-01D BOQ candidate

`GET /leads/{leadId}/boq`; `POST /boq/lines`; `PATCH /boq/lines/{lineId}`; `POST /boq/lines/{lineId}/archive`; `PUT /boq/order`; `PATCH /boq/currency`; `POST /boq/import/preview`, `/boq/import`, `/boq/clone`; `GET /boq/history`; synthetic Admin `POST /boq/fx`, `/boq/configuration` (all relative to lead). No trusted identity provider yet; protected price projections and price/config writes are available only in explicit isolated synthetic CI. No quote issuance in this phase.

## CP-PL-PDE-01E initial catalog and supplier contracts

GET/POST /products; PATCH /products/{id}; POST /products/{id}/archive and /products/categories. GET/POST /suppliers; PATCH /suppliers/{id}; POST /suppliers/{id}/archive and /suppliers/{id}/contacts; PATCH /suppliers/{id}/contacts/{contactId}. POST /leads/{leadId}/boq/catalog uses the existing BOQ aggregate transaction. Commercial price fields remain subject to the existing synthetic costing context.

RFQ candidate: GET /rfqs/access; GET/POST /rfqs; PATCH /rfqs/{id}; GET /rfqs/{id}/document; POST /rfqs/{id}/send; PATCH /rfqs/{id}/reply; POST /rfqs/{id}/reply/preview, /reply/import, /finalize, /cancel, /apply; GET /rfqs/compare/{leadId}, /rfqs/scorecards. RFQ data and supplier price comparisons are commercial-only within the existing synthetic boundary. Email is confined to the disposable Mailpit inbox.

Catalog lifecycle: PATCH /products/categories/{id}, POST /products/categories/{id}/archive, POST /suppliers/{id}/reassign-products, GET /suppliers/{id}/products/{productId}/history (commercial only). Product PDF versions: GET /products/{id}/datasheets, multipart POST /products/{id}/datasheets/{version} (field datasheet), GET /products/{id}/datasheets/{attachmentId}/download.

## CP-PL-PDE-01F quotation foundation (candidate)

GET/POST /leads/{leadId}/quotes; POST /preview, /{id}/revise, /tax-rules; PATCH /{id} relative to the quote workspace. Draft generation requires a fully priced BOQ and explicit effective tax rule (PHP default 12%). Quote rows store a customer-only content snapshot separately from internal FX and markup. No send endpoint yet.

Quotation lifecycle: GET /leads/{leadId}/quotes/{id}/document/{format}; POST /policy, /{id}/request-approval, /{id}/approve, /{id}/return-draft, /{id}/send, /{id}/decision, /follow-ups/{id}/complete (relative to lead quotes). Issued files use signed original-object access. Scheduler enabled by QUOTE_SCHEDULER_ENABLED, production activation separate. Tender tracker: GET/POST /leads/{leadId}/tenders, PATCH /{id}, multipart POST /{id}/documents/{version} field document, GET /{id}/documents/{attachmentId}/download.

## Collaboration (01G candidate)
GET/POST /leads/{leadId}/activity (optional q Unicode substring filter), PATCH /activity/{id}, POST /activity/{id}/reaction and /pin, GET /activity/{id}/summary. GET/POST /leads/{leadId}/work-tasks and PATCH /work-tasks/{id} reuse existing checklist Task records. GET /collaboration/workload, GET /collaboration/notifications, PATCH /collaboration/notifications/preferences and /{id}. Selected operator is attribution only; no production email.

Document library: GET /collaboration/documents/{type}/{id}?q=...; multipart POST /{type}/{id}/{kind}/{version} (document), GET /{type}/{id}/{attachmentId}/download and /preview; GET /post/{id}/catalog-matches, POST /post/{id}/catalog/{productId}. Timeline: GET /leads/{leadId}/timeline and /ics. Templates: GET /leads/{leadId}/templates/{kind} (scope, site-visit). Knowledge: GET /collaboration/knowledge?q=... . Calendar provider activation and production email excluded. PDF text extraction requires pdftotext in runtime; unavailable extraction is explicitly metadata-only. Due scheduler uses COLLABORATION_SCHEDULER_ENABLED.
