# CP-PL-PDE-01C — Engineering workspace

Source: Master Prompt Project Leads Pre-Design Engineering Application, version 1.0, section E (FR-E1–E6).

| Requirement | Design and acceptance target |
|---|---|
| FR-E1 (M) | Existing lead objectives, scope and standards plus site conditions, four I/O counts, protocols, power ratings and environment. Persist and reload; stale versions return 409. |
| FR-E2 (S) | Seven seeded, database-backed discipline templates. Explicit apply adds nonduplicate scope questions and exposes suggested BOQ sections; repeated seed and apply preserve existing records. BOQ lines remain in phase 01D. |
| FR-E3 (M) | Lead-scoped assumptions, risks and questions; owner, status, date, resolution and audit history. |
| FR-E4 (S) | Site visit schedule, status, checklist, findings and HTTPS photo references. Native binary upload/storage remains pending document storage integration; no claim of uploaded photos. |
| FR-E5 (S) | Deliverables with kind, title, revision, due date, explicit review status, reviewer, review timestamp and notes; changed revision resets review, audit keeps prior snapshot. |
| FR-E6 (C) | Optional per-lead technical review policy (off by default); an approved Technical review deliverable signed by an assigned lead engineer is required only when enabled. Existing costing rules remain intact. |

No role/permission changes, migrations, new dependencies or training mechanisms. Default template text and suggested BOQ sections are provisional engineering defaults; administrator editing is a later configuration feature. FR-E4 native upload remains explicitly unresolved pending the required S3-compatible provider. FR-E6 is opt-in, not a new global restriction. Existing objectives and scope use the certified lead edit form rather than duplicating validation.

Technical-review creation, revision and approval increment the lead version in the same transaction as the deliverable write, so a stale stage transition cannot bypass a concurrent review reset. Review attribution uses the existing directory and lead-level assignment; it is not authenticated identity proof.

## CP-PL-PDE-01C.1 native photo candidate

Native multipart photo upload and download use the existing StoredFile and Attachment tables. A real ClamD INSTREAM clean result is required before object storage; rejected or unavailable scans do not create READY metadata. S3 Signature V4 grants five-minute download links; the private bucket remains private. External HTTPS references are separate. No production bucket, scanner or credentials have been provisioned. CI uses disposable RustFS 1.0.7 (official digest-pinned image, replacing the inaccessible MinIO registry image) and ClamAV with a harmless deterministic test signature; production needs maintained malware definitions, HTTPS endpoints, least-privilege credentials and operational object reconciliation.
