# CP-PL-PDE-01H.1 — operational handover preparation

FR-N1–N4: the existing PO-received stage opens handover preparation. The existing commercial context is retained. GET is non-mutating; all writes require the current lead version and serialize through the lead row. PO edits additionally require the PO version. A single active PO is the normal operational path (the Project model links one PO); historical multi-PO rows are not deleted and block final readiness until reconciled. Only accepted quotes belonging to the lead are eligible. Snapshot FX conversion is authoritative; a nonzero stored variance requires a note. The existing scanned lead document library is reused, with PDF and image associations restricted to the same lead.

The six active configuration definitions are instantiated on first mutation, preserving existing completion history. Manual completion records the actor and timestamp; the procurement definition cannot be manually completed. PO edits invalidate dependent review and procurement evidence. Manager selection uses existing active personnel, not role grants.

Project conversion, actual procurement generation, evidence-driven procurement completion and FR-N7 final locking/reopening are still outside this slice; no project code is issued. Production email and external providers remain deferred. The lead stage transition remains through the existing Overview gate to preserve certified quotation behavior.

Qualification requires the retained integrated workflow plus the handover HTTP/database and browser assertions.
