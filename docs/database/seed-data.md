# Initial configuration seed

The seed establishes configuration only. It does not create users, leads, clients, quotations, purchase orders or other operational records.

## Required launch configuration

- Four roles: Admin, Sales / estimator, Engineer and Viewer.
- Eight stages in the approved order: New, Engineering, Costing, Quoted, PO received, Handed over, Stuck and Lost.
- Seven lead types: Project, Quotation request, Technical support, Service, Site visit, Pre-bid and Telemarketing.
- Six lead sources: Email, Referral, Tender, Repeat client, Cold call and Other.
- Five launch currencies: PHP, USD, EUR, SGD and SAR. PHP is the reporting base currency.
- Global settings: `markup_pct=35`, `base_currency=PHP`, `quote_validity_days=30` and `stale_lead_days=14`.

The seed uses two minor units for each launch currency. The source prompt specifies the currency codes but does not state per-currency precision overrides.

## Configuration content intentionally deferred

The master prompt requires each lead type to have its own default checklist and required fields, but it does not enumerate those values. The foundation therefore seeds the seven lead-type definitions with empty `requiredFields` and a null `defaultChecklist`. It does not invent operational checklists or validation requirements. The exact type-specific configuration is a required deliverable of the lead-intake implementation phase.

The master prompt also lists discipline templates, lost reasons, product categories and handover checklist definitions without supplying all their detailed configuration values. Their schema structures are present; their complete operational configuration will be established with the relevant functional modules.

## Supporting configuration

The seed includes the unit and alias values explicitly listed for BOQ entry and import normalization. Unknown or additional unit aliases remain configurable in the later administration module.

The four role definitions and their capability matrix are stored as configuration data. No NestJS guard, serializer restriction, route denial or field-level authorization enforcement is added in this foundation milestone.

## Idempotency

Seed rows use unique keys and `createMany(skipDuplicates)`. Re-running the seed does not duplicate configuration or overwrite an administrator's existing global setting value. The fixed initial effective date is 7 December 2026.

Run:

```bash
pnpm db:seed
```
