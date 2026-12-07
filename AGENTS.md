# Engineering instructions

## Authoritative requirements

- The Master Prompt Project Leads Pre-Design Engineering Application is the functional source of truth.
- The HTML reference is visual and interaction guidance only.
- Preserve requirement identifiers R1–R5, FR-xxx and AC-xxx in relevant code comments, tests, commits and documentation.
- Keep the UI light mode only. Do not add dark-mode styles or a theme switch.
- Treat BOQ notes as free text up to 2,000 characters. Preserve one-character x/y notes (R1).
- Use one global 35% markup setting by default. Do not add per-line, per-client or per-lead markup overrides (R2).
- Store money as PostgreSQL numeric values and use decimal arithmetic. Never use JavaScript number arithmetic as the authoritative financial calculation (R2, R3).
- Store dated FX rates and preserve issued quote snapshots (R3).
- Do not issue a project code before the required handover is complete (R4).
- Buying prices, costs and margins are protected fields. When the authorization phase is implemented, omit those fields from non-cost-role responses rather than masking them (R5).

## Architecture

- Preserve the modular monolith and one relational database.
- Keep UI, API, domain calculations, contracts and database access in their current responsibility areas.
- Prefer small, readable functions and explicit data flow.
- Do not split into microservices or add dependencies without a demonstrated requirement.

## Scope

- This foundation milestone seeds the four specified roles and their permission definitions as configuration data.
- Do not implement additional role hierarchies, access restrictions or approval gates.
- Do not treat a project-manager assignment as a role or as extra access.
- Do not invent production records or import data that was not supplied.

## Inference-only constraint

- Do not add training, retraining, fine-tuning, gradient descent, backpropagation, model-weight updates or training loops.
- Financial, FX, workflow and data integrity logic must be deterministic.
