# CP-PL-PDE-01H-UAT.1 — Hosted release preparation

## Boundary

The certified handover revision remains the functional baseline. The container is an unactivated, portable Node release candidate, not a publicly exposed service. No infrastructure resources, production credentials, users, roles or real lead records are provisioned or modified by this change. CI builds and inspects the image offline; the image is not pushed to a registry. The default container command starts no HTTP listener. Do not expose the application until the existing permission matrix is enforced using a genuine authenticated identity.

## Hosting and identity decision

The existing organizational CRM Worker is not a compatible drop-in runtime for the full Next.js/NestJS service with Poppler subprocess execution, PostgreSQL and ClamAV. Use a dedicated approved Node container host with separate web and API processes, PostgreSQL, a private S3-compatible root-endpoint bucket and a private scanner. Do not share the operational CRM database or storage. A separate managed database may incur additional charges. The existing storage signer rejects endpoint path prefixes, including the standard Supabase Storage S3 endpoint; use a compatible root-endpoint provider or separately qualify a path-prefix adaptation if selected. Provider account, budget, host and isolation must be confirmed before provisioning.

The current x-actor-id operator selection is audit attribution, not authentication. Synthetic commercial access is restricted to the disposable CI context. Never enable that mode in hosted UAT. Select an approved identity provider, implement provider-verified sessions and explicit issuer/subject-to-existing-user binding. Derive roles from the current local database, not editable metadata or a user-supplied actor header. Preserve the existing four roles and existing capability matrix; do not add privileges. Review all exposed API paths, including ordinary mutation paths and financial exports, before activation. Provider/client registration, redirect URLs, user mapping and credentials require separate authorized configuration. No real identity provider has been activated in this increment.

## Release artifact

The pinned Node and pnpm versions are the existing workspace versions; the image adds Poppler. Build on CI with the exact checked-out SHA as RELEASE_SHA. The OCI revision label and embedded manifest must match. NEXT_PUBLIC_API_URL is build-time configuration; default /api/v1 requires a same-origin reverse proxy to the API. The image retains the workspace build and dependencies for migration and startup; size/production minimization can be assessed after target approval. No operational environment values are baked in. Do not build with actual secrets.

## Preflight

- `node scripts/uat-preflight.mjs --inspect` inspects built artifacts, runtime and Poppler without network access. It reports operationalReady=false.
- `--check` independently reports release fingerprint, synthetic mode, database, API origin, storage, scanner, probe configuration and blocked identity. No network access.
- `--probe` additionally performs read-only migration ledger checksum comparison, a clean-byte scanner round trip, and SHA-256 verification of an explicitly supplied existing non-sensitive storage probe object. Requires the correct expected release and non-synthetic configuration. Supply UAT_STORAGE_PROBE_KEY and UAT_STORAGE_PROBE_SHA256 only for an approved isolated environment. It does not provision a bucket, upload, delete, migrate, seed or change business records. It does not print credentials or signed URLs. The commands deliberately return nonzero for operational checks until genuine identity activation is implemented. A successful dependency probe does not substitute for live identity acceptance.
- Run the existing schema drift and migration status checks using the approved database, after confirming target isolation. The ledger check does not prove schema drift or permissions by itself. Confirm private storage denies anonymous reads and scanner signature freshness in the approved environment.

## Qualification and activation sequence

1. Verify container build, manifest and preflight tests in disposable CI.
2. Confirm approved host, provider ownership and spending limits. No billing change before approval.
3. Implement and qualify genuine provider identity mapping and existing permission enforcement before opening the API.
4. Apply only approved migrations and seed to the isolated UAT database; configure private storage and ClamAV. Verify dependencies and exact deployed revision.
5. Verify genuine Admin, Sales, Engineer and Viewer contexts, including ordinary protected-field omission. Only then perform authorized real won-lead acceptance. Do not repeat intrusive concurrency or reopening against actual operational records.
6. Close the parent after genuine sign-off. Email, calendar and ERP remain deferred.
