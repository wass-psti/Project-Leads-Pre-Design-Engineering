# Database and migration workflow

## Prisma configuration

The database package uses Prisma ORM 7.10.1, the ESM-first `prisma-client` generator and the PostgreSQL `@prisma/adapter-pg` driver adapter. Prisma 7.10+ uses `prisma7.config.ts` for its configuration file.

## Initial migration

The first main-branch CI run in `.github/workflows/foundation.yml`:

1. Resolves and commits `pnpm-lock.yaml`.
2. Generates `20261207000000_initial/migration.sql` from `prisma/schema.prisma` using `prisma migrate diff --from-empty --to-schema`.
3. Commits the generated migration directly to `main`.
4. Checks out the updated `main` tree in the verification job.
5. Applies the migration to a fresh PostgreSQL 16 service using `prisma migrate deploy`.
6. Seeds the configuration records.
7. Runs `prisma migrate diff --from-config-datasource --to-schema` with `--exit-code` to detect schema drift.

The bootstrap job's write permission is scoped to the one-time lockfile and baseline migration commit. The verification job has read-only repository permission.

## Migration rules

- Never reset a shared or production database from CI.
- Add a new forward migration for each schema change.
- Review generated SQL before production activation.
- Keep migration files committed and replayable from an empty PostgreSQL database.
- Use additive, reversible changes where practical.
- Production activation is a separate deployment decision and is not part of this foundation milestone.

## Commands

```bash
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:migrate:status
pnpm db:seed
pnpm db:check
```
