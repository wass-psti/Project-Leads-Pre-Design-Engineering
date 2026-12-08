# CP-PL-PDE-01H.3 — FR-N6 / FR-N7

Project conversion claims the existing lead version and revalidates persisted PO, manager, checklist and current procurement evidence. A transaction-scoped advisory lock allocates PRJ-year-sequence only during successful conversion. Existing Project and Handover uniqueness constraints remain authoritative. The completion audit records immutable source IDs, source versions, document fingerprints and checklist attribution. Project identity remains stable during reopening and re-completion. Reopen is restricted to the existing Admin context with a reason; the project manager is notified in-app. Required conversion notices are in-app to active lead assignees and manager, including the acting manager. No production email, external calendar, ERP or new roles.

The existing lead-first mutation boundary prevents BOQ changes (including RFQ application), quote changes, scheduled quote updates and ordinary stage changes after handover. PO preparation is already stage-gated. Completed procurement uses its recorded immutable manifest rather than recalculating against changing supplier master data. Acceptance transitions to PO received within the quote decision transaction.

This backend increment requires frontend and disposable integration/browser verification before main integration.
