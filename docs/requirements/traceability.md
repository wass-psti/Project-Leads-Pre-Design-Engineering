# CP-PL-PDE-01A traceability

| Milestone | Implementation evidence | Automated verification |
|---|---|---|
| M1 — Repository | Public repository, `main`, GitHub write access | Repository metadata and main ref |
| M2 — Frontend | `apps/web` Next.js App Router, React, TypeScript and Tailwind v4 | Web typecheck and production build |
| M3 — Components | `components.json`, shadcn/ui-compatible Button/Card, Lucide React | Web build and lint |
| M4 — Backend | NestJS modules, health endpoint and OpenAPI 3.1 generator | API build and OpenAPI generation |
| M5 — Database | `packages/database/prisma/schema.prisma` | Prisma validation, client generation and 55-model UUID/audit schema contract test |
| M6 — Migrations | Generated baseline migration committed by bootstrap workflow | Fresh PostgreSQL 16 replay, repeat deploy and drift check |
| M7 — Configuration | `prisma/seed.ts` | Idempotent role, stage, lead type, source, currency and global-setting seed tests; unspecified type-specific checklists/required fields explicitly deferred |
| M8 — Financial foundation | `packages/domain/src/pricing.ts` | Decimal pricing and FX golden tests |
| M9 — Data integrity | Foreign keys, unique indexes and version columns | PostgreSQL FK, uniqueness and concurrent optimistic-version tests |
| M10 — Quality | GitHub Actions workflow | Typecheck, lint, tests and production build |
| M11 — Inference-only | No model training dependencies or training scripts | `pnpm check:inference-only` |
| M12 — Documentation | `docs/architecture`, `docs/api`, `docs/database` | Documentation committed with source |

## Requirement anchors

- R1: `BoqLine.note` and `noteFlag` preserve x/y context notes.
- R2: `Setting` stores global markup and `Quote.markupPctSnapshot` preserves issued quote rate.
- R3: `Currency`, `FxRate`, currency-specific money fields and `Quote.fxSnapshot`.
- R4: `Handover`, `HandoverChecklistItem` and `Project`.
- R5: protected cost and margin fields are identified in the permission matrix. Enforcement is not expanded in this foundation milestone.
