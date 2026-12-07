# CP-PL-PDE-01H.2 — Procurement generation foundation

The approved quotation is the historical financial baseline. Match accepted quotation lines and customer snapshot to active BOQ identities, content, quantities and units. Recompute current buying prices using the issued FX snapshot and compare against stored unit cost (four-decimal storage) and accepted aggregate budget (issued currency minor unit). Reject discrepancies rather than silently recalculate with live rates.

Supplier identity is explicitly current, not inferred historical data. Missing supplier is shown as Unassigned; inactive supplier requires reconciliation. The eventual issuance operation must require user confirmation of current supplier assignments and the existing scope/BOQ checklist approval.

PDF and XLSX use the existing pdfmake and fflate packages, with an explicit ordinary/commercial projection before rendering. The ordinary projection contains no protected budget values. Spreadsheet text uses inline strings rather than formulas and preserves long exact numeric strings.

This foundation does not yet issue documents, persist issuance evidence, change checklist state or expose new endpoints. Subsequent integration must stage, scan and store both formats for both projections; persist an attributable manifest with source revision and checksums; complete automatic checklist items transactionally; invalidate stale evidence on relevant mutations; and validate through actual HTTP and Chromium acceptance.
