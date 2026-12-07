# CP-PL-PDE-01G — Collaboration (open)

Baseline 6b6b96c475d5888912023c341511fd187d8f5561 / 47803898553: 80 tests, 14 gates, 44 stages, seven scenarios.

| Original requirement | Current implementation candidate / outstanding |
|---|---|
| H1 | Threaded posts, structured mentions, reactions, pin, author-attributed 15-minute edit; UI and tests pending |
| H2 | Native post attachments, preview and datasheet links pending |
| H3 | In-app mentions, replies, task assignment, stage notifications, preferences and read state API; due scheduler and UI pending; production email explicitly deferred |
| H4 | Task sourcePostId retained; conversion UI/test pending |
| H5 | Unicode normalized substring search and labeled deterministic extractive summary, no automatic writes; document search pending |
| H6 | StageHistory and selected RFQ audit actions projected without raw financial diff; existing quote/follow-up posts retained; handover deferred to 01H |
| I1 | Four entity libraries, categories and document versions pending |
| I2 | Templates pending; reuse existing quotation generation |
| I3 | Closed-lead knowledge pending |
| J1 | Existing Task model reused for CRUD, subtasks, assignment, status and workload; UI/tests pending |
| J2 | Lead-serialized relationship validation; Gantt pending (task start date not present in schema) |
| J3 | Derived events and ICS fallback pending; original section 11 external Graph/Google calendar is optional at launch and no live account connection authorized |

Everyone means active lead assignees, plus explicit selected mentions. Operator header is audit attribution, not authenticated identity; existing synthetic boundary retained. No production email, production resources, training loops, new database migration or dependency in this candidate. Native object storage remains required for uploaded files. Do not close until all applicable criteria pass.

UI candidate: lead Activity and Tasks tabs, chronological historical events and persistent discussion actions, one-click source-associated task creation with duplicate prevention, task list/board and relationship editor, personal workload on Home, dedicated notification center with unread header count and read/unread/preferences. No production email. Browser/integration acceptance pending.

Acceptance candidate: five PostgreSQL integration cases and four Chromium stages, target 85 tests / 48 stages / eight scenarios. First CI 47807379083 reported only a generated OpenAPI mismatch (optional q parameter omitted by generator); checked-in generated output reconciled without removing actual search support.

Native library candidate: isolated library_lead/client/supplier/product/post attachment owner types, existing category enum, explicit same-name/category version series with advisory-lock and expected version, scanned PDF/DOCX/XLSX/PNG/JPEG (5 MiB), signed downloads and PDF/image inline preview, explicit catalog datasheet match/link, UI on all five entity surfaces. Generic libraries never overwrite quote, tender, site photo or existing product datasheet attachments. Search is metadata-only; full document-content extraction, templates and knowledge remain outstanding. Office validation checks format signature rather than semantic OOXML parsing. No new dependency/migration.

Timeline and due-item candidate: one additive nullable Task.startDate field is necessary for genuine planned task ranges (no fabricated start dates for historical tasks). Gantt and calendar derive from existing tasks, visits, tenders, quote follow-ups and legacy CalendarEvent rows; ICS export has stable UIDs and UTF-8 folding. Original Section 11 calendar integration is optional at launch, with .ics manual fallback; live Graph/Google account activation excluded. In-app scheduler enabled explicitly in disposable CI for due/overdue tasks and quotation follow-ups, with per-user preference and same schedule deduplication. Fixed summary handler unknown catch and local AttachmentKind type after reviewing database package exports. Acceptance pending.

Document text/template/knowledge candidate: nullable StoredFile.extractedText, bounded extraction of PDF text via configured pdftotext binary (already used in disposable CI), bounded OOXML text extraction via existing locked transitive fflate promoted to direct dependency, metadata-only state for images/failed extraction. No OCR or inference. Search matches indexed content and filenames/category. Knowledge derived only from closed (lost/handed_over) leads: resolved engineering items, completed site findings and explicitly labeled lesson/solution/supplier-tip discussion posts. Scope/site visit editable DOCX templates use existing docx; quotation templates reuse certified Quotes workflow. Added explicit task-version validation to fix 47809198250 typecheck. No production binary installation or credentials change. Full acceptance pending.

Expanded acceptance candidate: 8 collaboration PostgreSQL cases (target 88 total tests), 6 browser stages (50 total, eight scenarios), actual native DOCX bytes on all five entity types, version conflicts and malware rejection, indexed Cebuano search, scheduled due-notification deduplication, real ICS output, editable templates and closed-lead knowledge. Lead assignment notifications added for initial/reassigned team members. Catalog association now uses the same series lock as upload. All prior assertions retained except expected notification totals updated to include the newly implemented lead assignment event.

01G.1: workflow 47810330781 passed all 80 prior automated tests and eight prerequisite gates; all eight new cases skipped because the Project fixture lacked four required intake fields. Complete both integration and browser fixtures with valid scope and timeline; retain application validation and every assertion. Browser lead creation explicitly attributes author to preserve intended notification recipient fixture.

01G.1 operational due-item reconciliation: assigned tasks, quotation follow-ups (assigned recipient or sender), planned site visits, preparing tenders, sent RFQs, open/monitoring engineering register items, nonapproved design deliverables and active lead deadlines. Explicit owner/sender where present; otherwise active lead assignees. Date-only deadlines use Manila dates; timed activities use actual timestamps. In-app preference, lead-scoped serialization, per-recipient/entity/due-key deduplication; no new schema or email transport. Closed leads excluded from additional operational reminders. Added due visits, tenders, risk owner, muted preference and repeat processing assertions to existing integration case. Section 11 permits manual ICS fallback; provider sync optional at launch and deferred, not certified as live synchronization.

Fixture correction fully certified on 31486154a5cf9229690783b1f3e6e95b770c66d7 / 47811556549 (88/88 tests, 14/14 gates, 50/50 browser stages, 8/8 scenarios). Expanded existing tests without increasing counts: persisted document metadata and associations, actual PDF search/inline retrieval, scanned catalog link idempotence, quotation sender fallback, RFQ sender, deliverable and lead deadlines, follow-up calendar projection and editable template text. New revision requires independent CI acceptance.

01G.1 workflow 47812815944: 87/88 automated tests, 8/14 quality gates. Expanded document case successfully reached catalog association after PDF text/inline preview and catalog match assertions; POST post/:id/catalog/:productId was shadowed by earlier generic POST :type/:id/:kind/:version, invoking ParseIntPipe on the product UUID. Specific catalog route registered first, preserving both endpoint paths, request validation and every acceptance assertion. OpenAPI path order reconciled with the generator. Operational deadline and calendar assertions passed on 56de49b. Final exact revision recertification required.
