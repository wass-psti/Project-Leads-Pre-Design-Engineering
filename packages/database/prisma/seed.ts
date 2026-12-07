import { createPrismaClient } from "../src/client.js";

const roles = [
  { key: "admin", name: "Admin", description: "Owns configuration, users, roles and operational administration." },
  { key: "sales_estimator", name: "Sales / estimator", description: "Captures leads, prepares BOQs and quotations, and manages supplier sourcing." },
  { key: "engineer", name: "Engineer", description: "Contributes technical input, engineering notes and activity updates." },
  { key: "viewer", name: "Viewer", description: "Reads lead status and selling-price information without cost data." }
] as const;

const permissions = [
  ["lead.read", "View lead records."],
  ["lead.write", "Create and edit lead records."],
  ["lead.stage.change", "Change a lead stage within the configured workflow."],
  ["client.read", "View clients, contacts and sites."],
  ["client.write", "Create and edit clients, contacts and sites."],
  ["stage.read", "View configured pipeline stages."],
  ["assignee.read", "View lead assignees and assignment information."],
  ["cost.read", "View buying prices, cost totals and margins."],
  ["boq.read", "View bill-of-quantities lines and selling values."],
  ["boq.write", "Edit BOQ quantities, units and line details."],
  ["boq.note.write", "Edit BOQ context notes."],
  ["boq.price.write", "Edit buying prices and buying currencies."],
  ["quote.read", "View quotation records."],
  ["quote.write", "Create, send and revise quotations."],
  ["quote.selling.read", "View selling prices."],
  ["quote.total.read", "View quotation totals."],
  ["catalog.read", "View product catalog parts."],
  ["catalog.price.read", "View catalog buying prices."],
  ["catalog.write", "Edit catalog parts and product details."],
  ["catalog.price.write", "Edit catalog buying prices."],
  ["supplier.read", "View supplier records and supplier contacts."],
  ["rfq.manage", "Create, send and manage supplier requests for quotation."],
  ["activity.read", "Read lead updates, replies and attachments."],
  ["activity.write", "Post updates, reply, mention users and attach files."],
  ["handover.manage", "Complete structured lead handover."],
  ["project.code.issue", "Issue a project code after handover completion."],
  ["fx.manage", "Manage dated foreign-exchange rates."],
  ["markup.manage", "Manage the single global markup setting."],
  ["users.manage", "Manage user records."],
  ["roles.manage", "Manage role and permission configuration."],
  ["configuration.manage", "Manage application configuration lists."],
  ["audit.read", "View audit history."],
  ["data.export", "Export permitted application data."],
  ["data.export.cost", "Include protected cost fields in authorized exports."]
] as const;

const commonReadPermissions = [
  "lead.read", "client.read", "stage.read", "assignee.read", "boq.read",
  "quote.read", "quote.selling.read", "quote.total.read", "catalog.read", "activity.read"
] as const;

const rolePermissions: Record<string, readonly string[]> = {
  admin: [
    ...commonReadPermissions,
    "lead.write", "lead.stage.change", "client.write", "cost.read",
    "boq.write", "boq.note.write", "boq.price.write", "quote.write",
    "catalog.price.read", "catalog.write", "catalog.price.write",
    "supplier.read", "rfq.manage", "activity.write", "handover.manage", "project.code.issue",
    "fx.manage", "markup.manage", "users.manage", "roles.manage",
    "configuration.manage", "audit.read", "data.export", "data.export.cost"
  ],
  sales_estimator: [
    ...commonReadPermissions,
    "lead.write", "lead.stage.change", "client.write", "cost.read",
    "boq.write", "boq.note.write", "boq.price.write", "quote.write",
    "catalog.price.read", "catalog.write", "catalog.price.write",
    "supplier.read", "rfq.manage", "activity.write", "handover.manage", "project.code.issue",
    "data.export", "data.export.cost"
  ],
  engineer: [...commonReadPermissions, "boq.note.write", "activity.write"],
  viewer: [...commonReadPermissions]
};

const stages = [
  { key: "new", label: "New", sortOrder: 10, color: "blue" },
  { key: "engineering", label: "Engineering", sortOrder: 20, color: "blue" },
  { key: "costing", label: "Costing", sortOrder: 30, color: "blue" },
  { key: "quoted", label: "Quoted", sortOrder: 40, color: "green" },
  { key: "po_received", label: "PO received", sortOrder: 50, color: "green" },
  { key: "handed_over", label: "Handed over", sortOrder: 60, color: "green" },
  { key: "stuck", label: "Stuck", sortOrder: 70, color: "red", requiresStuckReason: true },
  { key: "lost", label: "Lost", sortOrder: 80, color: "blue", requiresLostReason: true }
] as const;

const leadTypes = [
  {
    key: "project", label: "Project", sortOrder: 10,
    requiredFields: ["designObjectives", "scopeIn", "scopeOut", "timelineStart", "timelineEnd"],
    defaultChecklist: [
      { key: "objectives", label: "Confirm design objectives" },
      { key: "scope", label: "Define scope in and out" },
      { key: "site", label: "Capture site conditions" },
      { key: "schedule", label: "Confirm target schedule" }
    ]
  },
  {
    key: "quotation_request", label: "Quotation request", sortOrder: 20,
    requiredFields: ["designObjectives", "dueDate"],
    defaultChecklist: [
      { key: "scope", label: "Confirm requested scope" },
      { key: "deadline", label: "Confirm quotation deadline" },
      { key: "currency", label: "Confirm quotation currency" },
      { key: "contact", label: "Confirm client contact and delivery details" }
    ]
  },
  {
    key: "technical_support", label: "Technical support", sortOrder: 30,
    requiredFields: ["designObjectives", "siteId"],
    defaultChecklist: [
      { key: "issue", label: "Capture the reported issue" },
      { key: "equipment", label: "Identify affected equipment" },
      { key: "site", label: "Confirm site access and contact" },
      { key: "urgency", label: "Record service urgency" }
    ]
  },
  {
    key: "service", label: "Service", sortOrder: 40,
    requiredFields: ["designObjectives", "siteId", "dueDate"],
    defaultChecklist: [
      { key: "service", label: "Define the requested service" },
      { key: "location", label: "Confirm service location" },
      { key: "schedule", label: "Agree the service schedule" },
      { key: "contact", label: "Confirm the responsible contact" }
    ]
  },
  {
    key: "site_visit", label: "Site visit", sortOrder: 50,
    requiredFields: ["siteId", "timelineStart"],
    defaultChecklist: [
      { key: "date", label: "Confirm visit date and participants" },
      { key: "inspection", label: "Prepare the inspection checklist" },
      { key: "access", label: "Confirm site access requirements" },
      { key: "findings", label: "Record visit findings" }
    ]
  },
  {
    key: "pre_bid", label: "Pre-bid", sortOrder: 60,
    requiredFields: ["dueDate", "designObjectives"],
    defaultChecklist: [
      { key: "reference", label: "Record tender reference" },
      { key: "deadline", label: "Confirm submission deadline" },
      { key: "documents", label: "Review tender documents" },
      { key: "decision", label: "Confirm bid or no-bid decision" }
    ]
  },
  {
    key: "telemarketing", label: "Telemarketing", sortOrder: 70,
    requiredFields: ["dueDate"],
    defaultChecklist: [
      { key: "contact", label: "Identify the target contact" },
      { key: "outcome", label: "Record the call outcome" },
      { key: "needs", label: "Capture interest and needs" },
      { key: "followup", label: "Schedule the next follow-up" }
    ]
  }
];

const lostReasons = [
  { key: "price", label: "Price or budget" },
  { key: "timing", label: "Timing or schedule" },
  { key: "scope", label: "Scope mismatch" },
  { key: "competitor", label: "Competitor selected" },
  { key: "no-response", label: "No response" },
  { key: "cancelled", label: "Project cancelled" },
  { key: "other", label: "Other" }
];

const currencies = [
  { code: "PHP", name: "Philippine peso", minorUnit: 2, isBase: true },
  { code: "USD", name: "US dollar", minorUnit: 2, isBase: false },
  { code: "EUR", name: "Euro", minorUnit: 2, isBase: false },
  { code: "SGD", name: "Singapore dollar", minorUnit: 2, isBase: false },
  { code: "SAR", name: "Saudi riyal", minorUnit: 2, isBase: false }
] as const;

const leadSources = [
  { key: "email", label: "Email", sortOrder: 10 },
  { key: "referral", label: "Referral", sortOrder: 20 },
  { key: "tender", label: "Tender", sortOrder: 30 },
  { key: "repeat_client", label: "Repeat client", sortOrder: 40 },
  { key: "cold_call", label: "Cold call", sortOrder: 50 },
  { key: "other", label: "Other", sortOrder: 60 }
] as const;

const units = [
  { code: "pc", label: "Piece", aliases: ["pc", "pcs"] },
  { code: "set", label: "Set", aliases: ["set", "sets"] },
  { code: "length", label: "Length", aliases: ["length", "lenght"] },
  { code: "lot", label: "Lot", aliases: ["lot"] },
  { code: "roll", label: "Roll", aliases: ["roll"] },
  { code: "pack", label: "Pack", aliases: ["pack", "packs"] },
  { code: "m", label: "Meter", aliases: ["m", "meter", "meters"] }
] as const;

// FR-E2: initial editable discipline-template defaults.
const disciplineTemplates = [
  {
    "key": "vfd_panel",
    "label": "VFD panel",
    "scopeQuestions": [
      "What motor power and supply voltage are required?",
      "What speed range and overload duty are required?",
      "What enclosure, cooling and protection are required?"
    ],
    "defaultSections": [
      "Drive and protection",
      "Panel and cooling",
      "Controls and wiring"
    ]
  },
  {
    "key": "plc_upgrade",
    "label": "PLC upgrade",
    "scopeQuestions": [
      "What existing PLC and I/O must be migrated?",
      "What downtime and cutover window are available?",
      "Which networks and safety interlocks must be retained?"
    ],
    "defaultSections": [
      "PLC and I/O",
      "Communications",
      "Panel and installation"
    ]
  },
  {
    "key": "scada_monitoring",
    "label": "SCADA / monitoring",
    "scopeQuestions": [
      "Which tags, alarms and trends are required?",
      "What historian and reporting retention are needed?",
      "Which protocols and remote access interfaces are required?"
    ],
    "defaultSections": [
      "SCADA software",
      "Servers and networking",
      "Integration"
    ]
  },
  {
    "key": "flow_metering",
    "label": "Flow metering",
    "scopeQuestions": [
      "What fluid, flow range and pipe size are expected?",
      "What pressure, temperature and accuracy are required?",
      "What installation and output interfaces are available?"
    ],
    "defaultSections": [
      "Flow instruments",
      "Process fittings",
      "Signal and power"
    ]
  },
  {
    "key": "level_instrumentation",
    "label": "Level instrumentation",
    "scopeQuestions": [
      "What vessel geometry and medium are involved?",
      "What measurement range and accuracy are required?",
      "What environmental and process constraints apply?"
    ],
    "defaultSections": [
      "Level instruments",
      "Mounting accessories",
      "Signal and power"
    ]
  },
  {
    "key": "fiber_optic",
    "label": "Fiber optic",
    "scopeQuestions": [
      "What link distances and topology are required?",
      "What fiber type, termination and link budget apply?",
      "What cable routing and protection are available?"
    ],
    "defaultSections": [
      "Fiber cable",
      "Termination and patching",
      "Network equipment"
    ]
  },
  {
    "key": "bms",
    "label": "BMS",
    "scopeQuestions": [
      "Which building systems and points must be monitored?",
      "What controller protocols and integrations are required?",
      "What sequences, alarms and graphics are required?"
    ],
    "defaultSections": [
      "BMS controllers",
      "Sensors and actuators",
      "Network and software"
    ]
  }
];

const seedEffectiveFrom = new Date("2026-12-07T00:00:00.000Z");

async function seed() {
  const prisma = createPrismaClient();

  try {
    await prisma.$connect();

    await prisma.$transaction(async (tx) => {
      await tx.role.createMany({ data: roles.map((role) => ({ ...role })), skipDuplicates: true });
      await tx.permission.createMany({
        data: permissions.map(([key, description]) => ({ key, description })),
        skipDuplicates: true
      });
      await tx.currency.createMany({ data: currencies.map((currency) => ({ ...currency })), skipDuplicates: true });
      await tx.stageDefinition.createMany({ data: stages.map((stage) => ({ ...stage })), skipDuplicates: true });
      await tx.leadTypeDefinition.createMany({ data: leadTypes, skipDuplicates: true });
      // FR-N4: preserve existing customized definitions on repeated seeding.
      await tx.checklistItemDef.createMany({
        data: [
          { key: "scope_boq_approved", label: "Scope and BOQ approved", sortOrder: 10 },
          { key: "po_checked", label: "PO checked against the quote", sortOrder: 20 },
          { key: "documents_transferred", label: "Documents transferred", sortOrder: 30 },
          { key: "procurement_list_issued", label: "Procurement list issued", sortOrder: 40, autoCheckRule: "procurement_list_generated" },
          { key: "kickoff_scheduled", label: "Kick-off scheduled", sortOrder: 50 },
          { key: "client_informed", label: "Client informed", sortOrder: 60 }
        ],
        skipDuplicates: true
      });
      await tx.disciplineTemplate.createMany({ data: disciplineTemplates, skipDuplicates: true });
      await tx.lostReason.createMany({ data: lostReasons, skipDuplicates: true });
      await tx.leadSourceDefinition.createMany({
        data: leadSources.map((source) => ({ ...source, isActive: true })),
        skipDuplicates: true
      });
      await tx.unit.createMany({
        data: units.map(({ code, label }) => ({ code, label })),
        skipDuplicates: true
      });

      const roleRows = await tx.role.findMany({
        where: { key: { in: roles.map((role) => role.key) } },
        select: { id: true, key: true }
      });
      const permissionRows = await tx.permission.findMany({
        where: { key: { in: permissions.map(([key]) => key) } },
        select: { id: true, key: true }
      });
      const roleIds = new Map(roleRows.map((role) => [role.key, role.id]));
      const permissionIds = new Map(permissionRows.map((permission) => [permission.key, permission.id]));

      const links = Object.entries(rolePermissions).flatMap(([roleKey, permissionKeys]) => {
        const roleId = roleIds.get(roleKey);
        if (!roleId) throw new Error(`Missing seeded role: ${roleKey}`);
        return permissionKeys.map((permissionKey) => {
          const permissionId = permissionIds.get(permissionKey);
          if (!permissionId) throw new Error(`Missing seeded permission: ${permissionKey}`);
          return { roleId, permissionId };
        });
      });
      await tx.rolePermission.createMany({ data: links, skipDuplicates: true });

      const unitRows = await tx.unit.findMany({
        where: { code: { in: units.map((unit) => unit.code) } },
        select: { id: true, code: true }
      });
      const unitIds = new Map(unitRows.map((unit) => [unit.code, unit.id]));
      const aliases = units.flatMap((unit) => {
        const unitId = unitIds.get(unit.code);
        if (!unitId) throw new Error(`Missing seeded unit: ${unit.code}`);
        return unit.aliases.map((alias) => ({
          unitId,
          alias,
          normalizedAlias: alias.trim().toLowerCase()
        }));
      });
      await tx.unitAlias.createMany({ data: aliases, skipDuplicates: true });

      await tx.setting.createMany({
        data: [
          { key: "markup_pct", value: 35, effectiveFrom: seedEffectiveFrom },
          { key: "base_currency", value: "PHP", effectiveFrom: seedEffectiveFrom },
          { key: "quote_validity_days", value: 30, effectiveFrom: seedEffectiveFrom },
          { key: "stale_lead_days", value: 14, effectiveFrom: seedEffectiveFrom },
          { key: "boq_stale_price_days", value: 90, effectiveFrom: seedEffectiveFrom }
        ],
        skipDuplicates: true
      });
    });

    const [roleCount, stageCount, leadTypeCount, currencyCount, lostReasonCount] = await Promise.all([
      prisma.role.count(), prisma.stageDefinition.count(),
      prisma.leadTypeDefinition.count(), prisma.currency.count(), prisma.lostReason.count()
    ]);
    console.info(`Configuration seed verified: ${roleCount} roles, ${stageCount} stages, ${leadTypeCount} lead types, ${currencyCount} currencies, ${lostReasonCount} lost reasons.`);
  } finally {
    await prisma.$disconnect();
  }
}

void seed().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
