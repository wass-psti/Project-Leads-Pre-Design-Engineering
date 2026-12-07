# CP-PL-PDE-01H.2 — Procurement generation foundation

The approved quotation is the historical financial baseline. Match accepted quotation lines and customer snapshot to active BOQ identities, content, quantities and units. Recompute current buying prices using the issued FX snapshot and compare against stored unit cost (four-decimal storage) and accepted aggregate budget (issued currency minor unit). Reject discrepancies rather than silently recalculate with live rates.

Supplier identity is explicitly current, not inferred historical data. Missing supplier is shown as Unassigned; inactive supplier requires reconciliation. The eventual issuance operation must require user confirmation of current supplier assignments and the existing scope/BOQ checklist approval.

PDF and XLSX use the existing pdfmake and fflate packages, with an explicit ordinary/commercial projection before rendering. The ordinary projection contains no protected budget values. Spreadsheet text uses inline strings rather than formulas and preserves long exact numeric strings.

The operational API and Handover workspace use the existing lead transaction claim. Four artifacts are generated, scanned and staged before persistence. A private audit manifest associates the source fingerprint, BOQ source versions, PO and quote IDs, generation attribution and SHA-256 file checksums. Current checklist readiness depends on valid evidence, and role-specific downloads are resolved server-side. BOQ/RFQ mutation and accepted-quote replacement invalidate dependent approval and generation evidence; PO edits and manual withdrawal also invalidate generation. No production email, calendar, ERP or project conversion is introduced.
