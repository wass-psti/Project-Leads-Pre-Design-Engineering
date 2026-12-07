# Architecture baseline — CP-PL-PDE-01A

## Decision

Use a modular monolith with one PostgreSQL database. The web application, REST API and future background worker can be deployed as separate processes from the same repository. Do not split business modules into microservices without measured load or deployment evidence.

## Runtime boundaries

| Component | Responsibility |
|---|---|
| `apps/web` | Next.js App Router, React UI, light-theme design system |
| `apps/api` | NestJS REST API, DTO validation, OpenAPI 3.1 and business orchestration |
| `packages/contracts` | Shared request and response types |
| `packages/domain` | Deterministic pricing, FX and calculation rules |
| `packages/database` | Prisma schema, migrations, seed data and PostgreSQL client |
| Redis/BullMQ | Introduce when PDF, email, FX sync, import or scheduled jobs are implemented |
| S3-compatible storage | Required production file provider; this milestone establishes file metadata and ownership records |

## Technology versions pinned in the workspace

- Node.js 24.22.3
- Next.js 16.5.0 and React 19.3.1
- TypeScript 6.0.3
- Tailwind CSS 4.3.5
- NestJS 12.6.3 and Swagger 12.1.3
- Prisma ORM 7.10.1 with the PostgreSQL driver adapter
- PostgreSQL 16 in CI; compatible with the required PostgreSQL 15+
- decimal.js 10.6.0
- pnpm 12.26.0

Prisma 7 uses an ESM client and requires a PostgreSQL driver adapter. Prisma 7.10+ configuration is held in `prisma7.config.ts`.

## Financial invariants

- Monetary database columns use `numeric(18,4)`.
- API money values are decimal strings with an explicit currency code.
- `decimal.js` is the authoritative arithmetic library.
- Markup is read from the single global `Setting` record, seeded at 35%; callers do not supply lead- or line-specific overrides.
- Quote FX, markup and tax snapshots are stored with issued quotes.
- The default reporting currency is stored as PHP in configuration.
- FX selection uses the latest effective rate on or before the calculation date, then inverse, then triangulation through the configured base currency.

## Persistence and integrity

- UUID primary keys.
- Foreign keys and unique constraints for relational integrity.
- `version` fields for optimistic concurrency.
- Append-only stage, assignment and audit history.
- UTC timestamps; Asia/Manila is the default display time zone.
- Archive fields instead of hard deletion for business records.
- Idempotency records support duplicate-safe operations in later API milestones.

## Scope boundaries

This milestone creates the application and data foundation. It does not implement the full authorization engine, workflow gates, lead CRUD, BOQ editor, quote sending, RFQ processing or handover actions. The four role definitions and permission keys are seeded as configuration data only. Do not add extra roles, role hierarchies or project-manager privileges.

## UI constraints

Use the supplied HTML only as visual reference. The master prompt controls the requirements. Use the exact section 9.2 design tokens, Barlow typography, 4 px spacing grid, 210 px desktop sidebar, horizontal mobile navigation and light mode only. No gradients, no dark theme and no theme switch.
