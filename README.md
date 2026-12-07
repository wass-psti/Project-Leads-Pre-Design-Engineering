# Project Leads Pre-Design Engineering

A modular-monolith application for industrial project lead intake, pre-design engineering, BOQ costing, quotations and handover.

## Technology

- Web: Next.js 16, React 19, TypeScript 6, Tailwind CSS 4, shadcn/ui conventions and Lucide React
- API: NestJS 12, REST and OpenAPI 3.1
- Data: PostgreSQL 15+ and Prisma ORM 7
- Financial calculations: decimal.js
- Tests: Vitest, PostgreSQL integration tests and Playwright foundation
- Workspace: pnpm

## Repository layout

```text
apps/
  api/                 NestJS API and OpenAPI generation
  web/                 Next.js App Router application
packages/
  contracts/           Shared API contracts
  database/            Prisma schema, migrations and seed data
  domain/              Deterministic business calculations
docs/                  Architecture, API, database and quality guidance
scripts/               Repository quality checks
```

## Current implementation boundary

CP-PL-PDE-01A established the repository, application shells, module boundaries, shared contracts, the 55-model database foundation, configuration seeds and deterministic pricing foundation.

CP-PL-PDE-01B implements client/contact/site management, duplicate checks, configurable lead intake, lead registry views and filters, saved views, bulk actions, pipeline gates, assignment history and team workload. CP-PL-PDE-01C adds the lead engineering workspace, discipline templates, engineering register, site visit records and design deliverable review. CP-PL-PDE-01C.1 adds native site-visit photo uploads and signed retrieval; production storage configuration remains external. The optional technical-review gate is per-lead and disabled by default. BOQ, quotes, suppliers and handover remain subsequent functional modules.

## Commands

Node.js 24 or newer and pnpm 12 are used by CI.

```bash
pnpm install
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm check:inference-only
```

Set `DATABASE_URL` using `.env.example` before database commands. Never commit a real connection string.

## Database

The initial migration is generated from the reviewed Prisma schema by `.github/workflows/foundation.yml`, committed to `main`, then replayed against a clean PostgreSQL 16 CI database. The configuration seed is idempotent and preserves existing setting values. The workflow checks that the migrated database and Prisma schema agree.

## Requirements

The master prompt is authoritative. R1–R5, FR identifiers and AC identifiers remain traceable in the engineering documentation and tests. The UI is light mode only and follows the exact section 9.2 tokens.

## Delivery policy

- The canonical repository is public.
- The delivery branch is `main`.
- No local development setup is required from the user.
- No model training, fine-tuning, gradient descent or backpropagation paths are part of this application.
- No additional roles or authorization restrictions are introduced by CP-PL-PDE-01B.

CP-PL-PDE-01D adds the BOQ workspace and server-authoritative pricing candidate. Synthetic costing verification requires the disposable CI database and explicit PLPDE_SYNTHETIC_COSTING=true. Production commercial costing access is not enabled by audit attribution; authenticated identity integration is required.
