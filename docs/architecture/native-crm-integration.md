# CP-PL-PDE-01H-UAT.2 — APSYNTRACRM native foundation

## Source and scope

Retain certified standalone revision b0eadbad62614ff2e58aba4b02fa8e27358c1571. CRM integration reference 44b21ad1ff5cd0d71439dc0047439cc8391061b3. Both repositories remain public. This increment prepares the private schema and complete operation/model inventory in the standalone repository; no runtime code is replaced. Do not provision a server or a separate Supabase project. The existing shared CRM database has PostgreSQL 17.6, six matching table names across existing schemas, and no project_leads schema at read-only discovery. No actual user or operational records were read or changed.

## Migration candidate (not applied)

`native/supabase/project-leads-foundation.sql` replays the seven original immutable SQL migration blobs inside a single fresh project_leads schema. All unqualified object names resolve inside the new schema with pg_catalog and pg_temp only; the original public-schema creation is removed. The candidate refuses existing project_leads schemas rather than overwriting or merging data. No new role, user, seed, grant outside the schema, or active CRM migration is introduced. The tables stay private and unexposed, with RLS enabled and inherited direct grants removed from public/client/service roles until the intended signed boundary is qualified. No global default privilege changes. The future signed RPC boundary will be limited to the existing capability matrix, not a new role hierarchy.

The disposable qualification checks source blob identity, 55 model mappings and 156 operation mappings, original independent migration replay, schema/ACL/data collision preservation, full table/column/enum/constraint/index catalog parity, default grant removal, cross-schema foreign key absence, repeat rejection and atomic rollback. The candidate is outside active migration directories; a CRM migration version will be assigned through the existing migration process only after approval and replay. Existing data and ledger must not be altered.

## Native API and UI

The source contract inventory retains method, path, operation ID, area, four-role policy, conditional requirements and explicit deferred delivery. This is an inventory, not a native implementation or assertion of parity. All 156 operations are accounted for, with 154 unimplemented (including platform/identity adaptation) and 2 deferred. Next implement signed private services and narrowly scoped RPCs in the CRM repo, using existing Work Management membership, active session checks, native application access grant and application-local role assignment. Reuse immutable CRM auth UUIDs via explicit user mapping; never trust an actor ID in a request or email/name matching. Follow the existing INTRACOM signed repository pattern (frontend/apps/Intracom/native-repository.js and docs/intracom-native-backend-contract.md) without borrowing its authorization roles. No fake operational fallback. Reuse CRM React host and shared design system, preserve version/idempotency and financial projections, and mount only after backend and access contracts qualify.

## Runtime incompatibilities

- Keep the standalone Next/Nest and container baseline intact. Use the existing CRM Vite/React host for native presentation rather than deploying a second server. Port services in vertical slices to transactional PostgreSQL RPC and edge-compatible functions; do not split a transaction across network calls.
- Supabase private Storage and signed paths need adapter qualification (original signer rejects path prefixes). Preserve original bytes, SHA-256, scan state and commercial/ordinary variants. No public storage or raw file exposure.
- The current Poppler process and ClamAV TCP service are not provided by the ordinary Worker runtime. Evaluate an edge-compatible PDF parser and a real malware-scanning capability under existing entitlements. Do not claim a MIME check or mock scan is malware scanning; do not mark unscanned files READY. If no compatible scanner exists without new costs, report N7 blocked and do not expose document-dependent handover functionality. No external email/calendar/ERP.
- Use existing source domain decimal rules, document manifests, lifecycle locking, numbering and reopen semantics. No model training.

## Delivery sequence

1. Qualify this foundation in disposable PostgreSQL 17.6; compare exact candidate and merge only passing checks. Preserve standalone application regression.
2. Reconcile CRM actual native-access and session contracts, then implement signed directory and role-projected registry vertical slice, with no production grant/activation.
3. Port remaining transactional commands, document workflows and UI in independently qualified slices. Verify 154 retained automated test obligations and 58 functional stages / 9 browser scenarios against native implementation; add missing isolation, role and performance tests. A retained standalone pass is not native parity.
4. Obtain explicit production migration/identity/storage activation approval. Compare current CRM ledger and schema drift, test replay against disposable CRM clone/schema fixture, confirm CPU baseline and query plans. Do not add recurring polling or uncontrolled retry loops.
5. Deliver qualified native frontend through the existing Worker pipeline. Genuine role sessions and separately authorized real won-lead acceptance are required before closing parent CP-PL-PDE-01H. Do not start 01I early.
