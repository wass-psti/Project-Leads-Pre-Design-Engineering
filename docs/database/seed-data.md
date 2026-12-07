# Initial configuration seed

The seed establishes configuration only. It does not create users, leads, clients, quotations, purchase orders or other operational records.

## Required launch configuration

- Four roles: Admin, Sales / estimator, Engineer and Viewer.
- Eight stages in the approved order: New, Engineering, Costing, Quoted, PO received, Handed over, Stuck and Lost.
- Seven lead types: Project, Quotation request, Technical support, Service, Site visit, Pre-bid and Telemarketing.
- Five launch currencies: PHP, USD, EUR, SGD and SAR. PHP is the reporting base currency.
- Global settings: `markup_pct=35`, `base_currency=PHP`, `quote_validity_days=30` and `stale_lead_days=14`.

The seed uses two minor units for each launch currency. The source prompt specifies the ISO currency codes but does not specify alternate minor-unit overrides.

## Supporting configuration

The seed also includes the six lead sources from the master prompt and the initial unit/alias list used for BOQ entry and import normalization.

Each lead type has an advisory starter checklist. Its `requiredFields` list remains empty in this foundation milestone so the seed does not introduce unapproved type-specific validation gates. Lead intake's explicitly required fields and validation are implemented with the functional lead module.

The four role definitions and their capability matrix are stored as configuration data. No NestJS guard, serializer restriction, route denial or field-level authorization enforcement is added in this milestone.

## Idempotency

Seed rows use unique keys and `createMany(skipDuplicates)`. Re-running the seed does not duplicate configuration or overwrite an administrator's existing global setting value. The fixed initial effective date is 7 December 2026.

Run:

```bash
pnpm db:seed
```
