# CP-PL-PDE-01H — Handover to execution

Baseline: public main `9ab0df20c864c6286641b07bb61f65894d79143f`, integrated workflow `47813586064` (success). FR-N1–N7, R4 and section 7.4 are authoritative; external providers are deferred.

## Initial implementation and remaining gates

- M1: existing PurchaseOrder, Handover, ChecklistItemDef, HandoverChecklistItem and Project models are reused. OperationsModule is an empty module boundary. Project has unique lead, PO, handover and code constraints. Lead stage mutation already rejects direct transitions to handed_over. Quote acceptance and stage transition are separate operations.
- M3 (partial): deterministic PO variance helper consumes the persisted quote FX snapshot, reuses the existing direct/inverse/base conversion, and retains four fractional digits to match existing numeric(18,4) storage. A nonzero stored variance requires a nonblank note; the future write endpoint must enforce the returned readiness state. Missing rates block conversion rather than reading live FX.
- M6 (partial): six required default checklist definitions are seeded without overwriting existing configuration. Procurement list completion is reserved for system-proven generation.
- Remaining: M2 and M4–M5, complete M3 and M6, M7–M14. Wire the helper to accepted-quote-scoped purchase order writes; verify attachment association and active manager, persist checklist attribution, freeze procurement content and linked records, implement transactional handover and audited reopening, add notifications and actual API/browser coverage. Do not certify the workflow based on this foundation alone.

## Design constraints

Use the existing lead version / row-lock conventions for every competing commercial mutation. Handover requires one accepted quote and the selected PO; no project code before all requirements are complete. Transactionally create or reconcile the same project on retry, preserve historical relationships and notify the team. No role expansion, production email, or external calendar/ERP activation.
