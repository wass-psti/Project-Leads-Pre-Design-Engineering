# Entity relationship model

The Prisma schema is the executable source for this ERD. It covers the Section 5 entities plus the supporting records required by the functional requirements for engineering registers, site visits, design deliverables, tax rules, pre-bid tracking, follow-ups, calendar events, saved views, imports, idempotency, file metadata and per-item handover completion.

```mermaid
erDiagram
  ROLE ||--o{ USER : assigns
  ROLE ||--o{ ROLE_PERMISSION : maps
  PERMISSION ||--o{ ROLE_PERMISSION : defines
  CLIENT ||--o{ CONTACT : has
  CLIENT ||--o{ SITE : has
  CLIENT ||--o{ LEAD : owns
  CONTACT o|--o{ LEAD : contact
  SITE o|--o{ LEAD : location
  LEAD_TYPE_DEFINITION ||--o{ LEAD : classifies
  LEAD_SOURCE_DEFINITION ||--o{ LEAD : source
  STAGE_DEFINITION ||--o{ LEAD : stage
  LOST_REASON o|--o{ LEAD : reason
  USER ||--o{ LEAD_ASSIGNEE : assigned
  LEAD ||--o{ LEAD_ASSIGNEE : staffed
  LEAD ||--o{ LEAD_ASSIGNMENT_HISTORY : history
  LEAD ||--o{ STAGE_HISTORY : history
  LEAD ||--o{ ENGINEERING_REGISTER_ITEM : records
  DISCIPLINE_TEMPLATE o|--o{ LEAD : template
  LEAD ||--o{ SITE_VISIT : visits
  LEAD ||--o{ DESIGN_DELIVERABLE : tracks
  LEAD ||--o{ BOQ_LINE : contains
  UNIT ||--o{ BOQ_LINE : measures
  UNIT ||--o{ UNIT_ALIAS : normalizes
  PRODUCT_CATEGORY o|--o{ PRODUCT : classifies
  PRODUCT o|--o{ BOQ_LINE : source
  SUPPLIER o|--o{ BOQ_LINE : supplier
  LEAD ||--o{ QUOTE : produces
  CURRENCY ||--o{ QUOTE : currency
  TAX_RULE o|--o{ QUOTE : tax
  QUOTE ||--o{ QUOTE_LINE : includes
  BOQ_LINE o|--o{ QUOTE_LINE : references
  CURRENCY ||--o{ FX_RATE : from
  CURRENCY ||--o{ FX_RATE : to
  SUPPLIER ||--o{ SUPPLIER_PRODUCT : offers
  PRODUCT ||--o{ SUPPLIER_PRODUCT : sourced
  SUPPLIER ||--o{ SUPPLIER_CONTACT : has
  UNIT ||--o{ PRODUCT : measures
  LEAD ||--o{ RFQ : requests
  SUPPLIER ||--o{ RFQ : receives
  RFQ ||--o{ RFQ_LINE : contains
  BOQ_LINE o|--o{ RFQ_LINE : references
  LEAD ||--o{ POST : discusses
  POST o|--o{ POST : replies
  USER ||--o{ POST : authors
  POST ||--o{ POST_MENTION : mentions
  USER ||--o{ POST_MENTION : mentioned
  POST ||--o{ REACTION : receives
  USER ||--o{ REACTION : reacts
  STORED_FILE ||--o{ ATTACHMENT : backs
  USER ||--o{ STORED_FILE : uploads
  LEAD ||--o{ TASK : tracks
  USER ||--o{ TASK : assigned
  TASK o|--o{ TASK : parent
  TASK o|--o{ TASK : depends_on
  LEAD ||--o{ CALENDAR_EVENT : schedules
  QUOTE ||--o{ QUOTE_FOLLOW_UP : follows
  LEAD ||--o{ PRE_BID_SUBMISSION : bids
  LEAD ||--o{ PURCHASE_ORDER : receives
  QUOTE o|--o{ PURCHASE_ORDER : references
  LEAD ||--o| HANDOVER : handoff
  HANDOVER ||--o{ HANDOVER_CHECKLIST_ITEM : contains
  CHECKLIST_ITEM_DEF ||--o{ HANDOVER_CHECKLIST_ITEM : defines
  HANDOVER ||--o| PROJECT : creates
  LEAD ||--o| PROJECT : becomes
  PURCHASE_ORDER ||--o| PROJECT : transferred
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ AUDIT_LOG : acts
  USER ||--o{ SAVED_VIEW : owns
  USER ||--o{ IMPORT_RUN : starts
  IMPORT_RUN ||--o{ IMPORT_ISSUE : reports
  USER ||--o{ IDEMPOTENCY_RECORD : owns
```

## Model coverage

Core Section 5 models: User, Role, Permission, Client, Contact, Site, Lead, LeadAssignee, StageHistory, BoqLine, Unit, Quote, QuoteLine, FxRate, Product, SupplierProduct, Supplier, SupplierContact, Rfq, RfqLine, Post, Reaction, Attachment, Task, PurchaseOrder, Handover, ChecklistItemDef, Project, Notification, AuditLog and Setting.

Configuration models: RolePermission, StageDefinition, LeadTypeDefinition, LeadSourceDefinition, LostReason, UnitAlias, Currency, ProductCategory, TaxRule and DisciplineTemplate.

Functional supporting models: LeadAssignmentHistory, EngineeringRegisterItem, SiteVisit, DesignDeliverable, StoredFile, PostMention, CalendarEvent, QuoteFollowUp, PreBidSubmission, HandoverChecklistItem, SavedView, ImportRun, ImportIssue and IdempotencyRecord.
