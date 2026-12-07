# CP-PL-PDE-01C — Engineering workspace

Source: Master Prompt Project Leads Pre-Design Engineering Application, version 1.0, section E (FR-E1–E6).

| Requirement | Design and acceptance target |
|---|---|
| FR-E1 (M) | Existing lead objectives, scope and standards plus site conditions, four I/O counts, protocols, power ratings and environment. Persist and reload; stale versions return 409. |
| FR-E2 (S) | Seven seeded, database-backed discipline templates. Explicit apply adds nonduplicate scope questions and exposes suggested BOQ sections; repeated seed and apply preserve existing records. BOQ lines remain in phase 01D. |
| FR-E3 (M) | Lead-scoped assumptions, risks and questions; owner, status, date, resolution and audit history. |
| FR-E4 (S) | Site visit schedule, status, checklist, findings and HTTPS photo references. Native binary upload/storage remains pending document storage integration; no claim of uploaded photos. |
| FR-E5 (S) | Deliverables with kind, title, revision, due date, explicit review status, reviewer, review timestamp and notes; changed revision resets review, audit keeps prior snapshot. |
| FR-E6 (C) | Optional technical review record using a deliverable; existing costing gate is not tightened in this phase without explicit business-rule approval. |

No role/permission changes, migrations, new dependencies or training mechanisms. Default template text and suggested BOQ sections are provisional engineering defaults; administrator editing is a later configuration feature. FR-E4 native upload and mandatory FR-E6 gate remain explicitly unresolved. Existing objectives and scope use the certified lead edit form rather than duplicating validation.
