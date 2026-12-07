# Initial configuration seed

The seed establishes configuration only. It does not create users, leads, clients, quotations, purchase orders or other operational records.

## Required launch configuration

- Four roles: Admin, Sales / estimator, Engineer and Viewer.
- Eight stages in the approved order: New, Engineering, Costing, Quoted, PO received, Handed over, Stuck and Lost.
- Seven lead types: Project, Quotation request, Technical support, Service, Site visit, Pre-bid and Telemarketing.
- Six lead sources: Email, Referral, Tender, Repeat client, Cold call and Other.
- Seven initial lost reasons: Price or budget, Timing or schedule, Scope mismatch, Competitor selected, No response, Project cancelled and Other.
- Five launch currencies: PHP, USD, EUR, SGD and SAR. PHP is the reporting base currency.
- Global settings: `markup_pct=35`, `base_currency=PHP`, `quote_validity_days=30` and `stale_lead_days=14`.

## Lead type defaults

Each of the seven lead types has its own required-field list and default checklist. The required-field list contributes to the lead completeness indicator; the base lead creation requirements remain name, client, type, source and at least one assignee.

The Master Prompt requires type-specific defaults but does not enumerate their exact contents. The initial values are documented assumptions:
- Project: objectives, scope in/out and timeline.
- Quotation request: objectives and due date.
- Technical support: objectives and site.
- Service: objectives, site and due date.
- Site visit: site and start date.
- Pre-bid: due date and objectives.
- Telemarketing: due date.

The checklist text is an operational starting point and can be edited through the lead-type configuration API. Existing lead records keep their generated tasks when a lead type definition changes.

## Lost reason defaults

The Master Prompt requires a configurable lost-reason list but does not prescribe its values. The seven initial reasons above are operational defaults and remain editable.

## Supporting configuration

The seed includes the unit and alias values explicitly listed for BOQ entry and import normalization. Unknown or additional unit aliases remain configurable in the later administration module.

The four role definitions and their capability matrix are stored as configuration data. No new API guard, route denial or field-level authorization enforcement is added in this phase.

## Idempotency

Seed rows use unique keys and `createMany(skipDuplicates)`. Re-running the seed does not duplicate configuration or overwrite an administrator's existing global setting value. The fixed initial effective date is 7 December 2026.

Run:

```bash
pnpm db:seed
```
