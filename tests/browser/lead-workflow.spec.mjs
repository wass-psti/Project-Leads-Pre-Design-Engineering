import { test, expect } from "@playwright/test";

const web = "http://localhost:3000";
const api = "http://localhost:4000/api/v1";

// Bound each interaction so an incorrect locator cannot consume the whole suite.
test.use({ actionTimeout: 10_000 });

test("client intake, lead workflow and persistence against real PostgreSQL", async ({ page, request }) => {
  test.setTimeout(240_000);
  const member = "Browser Acceptance Engineer";
  const client = "Browser Acceptance Industrial Client";
  const lead = "Browser Acceptance PLC Project";
  const renamed = "Browser Acceptance PLC Project Revised";
  const replacement = "Browser Acceptance Replacement";
  const secondLead = "Motor starter redesign";
  let clientId;
  let secondLeadId;

  await test.step("Create a team member and select audit attribution", async () => {
    await page.goto(web + "/settings/users");
    await page.getByLabel("Full name *").fill(member);
    await page.getByLabel("Work email *").fill("browser-acceptance@example.test");
    await page.getByRole("button", { name: "Add team member" }).click();
    await expect(page.locator("div.font-semibold.text-ink").filter({ hasText: member })).toBeVisible();
    await page.reload();
    await page.getByLabel("Current operator for audit attribution").selectOption({ label: member + " · Engineer" });
  });

  await test.step("Create a client through the browser", async () => {
    await page.goto(web + "/clients");
    await page.getByRole("button", { name: "Add client" }).click();
    const dialog = page.getByRole("dialog", { name: "Add client" });
    await dialog.getByLabel("Client name *").fill(client);
    await dialog.getByLabel("Industry").fill("Industrial automation");
    await dialog.getByRole("button", { name: "Create client" }).click();
    await expect(page.getByRole("heading", { name: client, exact: true })).toBeVisible();
    clientId = new URL(page.url()).pathname.split("/").pop();
    expect(clientId).toBeTruthy();
    await page.reload();
    await expect(page.getByRole("heading", { name: client, exact: true })).toBeVisible();
  });

  let leadId;
  await test.step("Create a project lead with configured fields and assignment", async () => {
    await page.goto(web + "/leads");
    await page.getByRole("button", { name: "Add lead" }).click();
    const dialog = page.getByRole("dialog", { name: "Add lead" });
    await dialog.getByLabel("Lead name *").fill(lead);
    await dialog.getByLabel("Client *").selectOption({ label: client });
    await dialog.getByLabel("Lead type *").selectOption("project");
    await dialog.getByLabel("Lead source *").selectOption("email");
    await dialog.getByLabel("First assignee *").selectOption({ label: member });
    await dialog.getByLabel("Design objectives *").fill("Confirm PLC upgrade objectives");
    await dialog.getByLabel("Scope in *").fill("PLC and panel");
    await dialog.getByLabel("Scope out *").fill("Civil works");
    await dialog.getByLabel("Timeline start *").fill("2026-12-15");
    await dialog.getByLabel("Timeline end *").fill("2027-01-15");
    await dialog.getByRole("button", { name: "Create lead" }).click();
    await expect(page.getByRole("heading", { name: lead, exact: true })).toBeVisible();
    leadId = new URL(page.url()).pathname.split("/").pop();
    expect(leadId).toBeTruthy();
    await expect(page.getByText("100% complete", { exact: true })).toBeVisible();
  });

  await test.step("Edit, advance stage and verify history after reload", async () => {
    await page.getByLabel("Lead name *").fill(renamed);
    await page.getByRole("button", { name: "Save lead" }).click();
    await expect(page.getByRole("heading", { name: renamed, exact: true })).toBeVisible();
    await page.getByLabel("Move to stage").selectOption("costing");
    await page.getByLabel("Change reason").fill("Browser acceptance costing");
    await page.getByRole("button", { name: "Update stage" }).click();
    await expect(page.getByText("Stage updated.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: renamed, exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "History" }).click();
    await expect(page.getByText("Browser acceptance costing", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Assignment history" })).toBeVisible();
    await page.getByRole("tab", { name: /Checklist/ }).click();
    await expect(page.getByRole("heading", { name: "Lead checklist" })).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(4);
  });

  await test.step("Verify persisted API state and registry search", async () => {
    const response = await request.get(api + "/leads/" + leadId);
    expect(response.ok()).toBeTruthy();
    const record = await response.json();
    expect(record.name).toBe(renamed);
    expect(record.stage.key).toBe("costing");
    expect(record.assignees.some((assignment) => assignment.user.name === member)).toBe(true);
    expect(record.designObjectives).toBe("Confirm PLC upgrade objectives");
    await page.goto(web + "/leads");
    await page.getByPlaceholder("Search the registry").fill(renamed);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByRole("link", { name: renamed, exact: true })).toBeVisible();
    for (const name of ["Kanban", "Calendar", "Timeline", "Table"]) {
      const tab = page.getByRole("tab", { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
    }
  });

  await test.step("Create, edit and reload contacts and sites", async () => {
    await page.goto(web + "/clients/" + clientId);
    await page.getByRole("tab", { name: /^Contacts/ }).click();
    await page.getByRole("button", { name: "Add contact" }).click();
    await page.getByLabel("Name *", { exact: true }).fill("Browser Operations Contact");
    await page.getByLabel("Role", { exact: true }).fill("Plant engineer");
    await page.getByRole("button", { name: "Save contact" }).click();
    const contact = page.getByRole("row").filter({ hasText: "Browser Operations Contact" });
    await expect(contact).toBeVisible();
    await contact.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Email", { exact: true }).fill("operations-browser@example.test");
    await page.getByRole("button", { name: "Save contact" }).click();
    await expect(contact).toContainText("operations-browser@example.test");
    await page.getByRole("tab", { name: /^Sites/ }).click();
    await page.getByRole("button", { name: "Add site" }).click();
    await page.getByLabel("Site name *").fill("Browser Plant");
    await page.getByLabel("Address *").fill("Test site address");
    await page.getByRole("button", { name: "Save site" }).click();
    const site = page.getByRole("row").filter({ hasText: "Browser Plant" });
    await expect(site).toBeVisible();
    await site.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Address *").fill("Revised test site address");
    await page.getByRole("button", { name: "Save site" }).click();
    await expect(site).toContainText("Revised test site address");
    await page.reload();
    await page.getByRole("tab", { name: /^Contacts/ }).click();
    await expect(contact).toContainText("operations-browser@example.test");
    await page.getByRole("tab", { name: /^Sites/ }).click();
    await expect(site).toContainText("Revised test site address");
  });

  await test.step("Detect duplicate client and lead before creating additional records", async () => {
    await page.goto(web + "/clients");
    await page.getByRole("button", { name: "Add client" }).click();
    const dialog = page.getByRole("dialog", { name: "Add client" });
    await dialog.getByLabel("Client name *").fill(client);
    await dialog.getByRole("button", { name: "Create client" }).click();
    await expect(dialog.getByText("Similar clients were found")).toBeVisible();
    await expect(dialog.getByRole("link", { name: client, exact: true })).toHaveAttribute("href", "/clients/" + clientId);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await page.goto(web + "/leads");
    await page.getByRole("button", { name: "Add lead" }).click();
    const leadDialog = page.getByRole("dialog", { name: "Add lead" });
    await leadDialog.getByLabel("Lead name *").fill(renamed);
    await leadDialog.getByLabel("Client *").selectOption({ label: client });
    await leadDialog.getByLabel("Lead type *").selectOption("project");
    await leadDialog.getByLabel("Lead source *").selectOption("email");
    await leadDialog.getByLabel("First assignee *").selectOption({ label: member });
    await leadDialog.getByLabel("Design objectives *").fill("Confirm objectives");
    await leadDialog.getByLabel("Scope in *").fill("PLC");
    await leadDialog.getByLabel("Scope out *").fill("Civil");
    await leadDialog.getByLabel("Timeline start *").fill("2026-12-15");
    await leadDialog.getByLabel("Timeline end *").fill("2027-01-15");
    await leadDialog.getByRole("button", { name: "Create lead" }).click();
    await expect(leadDialog.getByText("Similar leads were found")).toBeVisible();
    await expect(leadDialog.getByRole("link", { name: renamed, exact: true })).toHaveAttribute("href", "/leads/" + leadId);
    await leadDialog.getByRole("button", { name: "Cancel" }).click();
    const leadsResponse = await request.get(api + "/leads?clientId=" + clientId);
    expect(leadsResponse.ok()).toBeTruthy();
    expect((await leadsResponse.json()).items.map((item) => item.id)).toEqual([leadId]);
  });

  await test.step("Save and restore a filtered personal view", async () => {
    await page.getByPlaceholder("Search the registry").fill(renamed);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByRole("link", { name: renamed, exact: true })).toBeVisible();
    await page.getByLabel("Saved view name").fill("Browser saved view");
    await page.getByRole("button", { name: "Save view" }).click();
    const saved = page.getByLabel("Apply saved view");
    await expect(saved.locator("option").filter({ hasText: "Browser saved view" })).toHaveCount(1);
    await page.reload();
    await saved.selectOption({ label: "Browser saved view" });
    await expect(page.getByPlaceholder("Search the registry")).toHaveValue(renamed);
    await expect(page.getByRole("link", { name: renamed, exact: true })).toBeVisible();
  });

  await test.step("Create second lead and replacement team member", async () => {
    await page.goto(web + "/settings/users");
    await page.getByLabel("Full name *").fill(replacement);
    await page.getByLabel("Work email *").fill("browser-replacement@example.test");
    await page.getByLabel("Discipline tags").fill("Browser PLC");
    await page.getByRole("button", { name: "Add team member" }).click();
    await expect(page.locator("div.font-semibold.text-ink").filter({ hasText: replacement })).toBeVisible();
    await page.goto(web + "/leads");
    await page.getByRole("button", { name: "Add lead" }).click();
    const dialog = page.getByRole("dialog", { name: "Add lead" });
    await dialog.getByLabel("Lead name *").fill(secondLead);
    await dialog.getByLabel("Client *").selectOption({ label: client });
    await dialog.getByLabel("Lead type *").selectOption("project");
    await dialog.getByLabel("Lead source *").selectOption("email");
    await dialog.getByLabel("First assignee *").selectOption({ label: member });
    await dialog.getByLabel("Design objectives *").fill("Redesign starter controls");
    await dialog.getByLabel("Scope in *").fill("Motor starter");
    await dialog.getByLabel("Scope out *").fill("Civil works");
    await dialog.getByLabel("Timeline start *").fill("2026-12-15");
    await dialog.getByLabel("Timeline end *").fill("2027-01-15");
    await dialog.getByRole("button", { name: "Create lead" }).click();
    await expect(page.getByRole("heading", { name: secondLead, exact: true })).toBeVisible();
    secondLeadId = new URL(page.url()).pathname.split("/").pop();
    expect(secondLeadId).toBeTruthy();
    expect(secondLeadId).not.toBe(leadId);
  });

  await test.step("Bulk assignment, stage transition and gated rejection", async () => {
    await page.goto(web + "/leads");
    const clientFilter = page.locator("select").filter({
      has: page.getByRole("option", { name: "All clients", exact: true })
    });
    await clientFilter.selectOption({ label: client });
    await expect(clientFilter).toHaveValue(clientId);
    await expect(page.getByRole("link", { name: renamed, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: secondLead, exact: true })).toBeVisible();
    async function selectBoth() {
      // A completed bulk refresh clears selection and reloads current record versions.
      await expect(page.getByText("0 lead(s) selected from the current result page", { exact: true })).toBeVisible();
      await page.getByRole("checkbox", { name: "Select " + renamed, exact: true }).check();
      await page.getByRole("checkbox", { name: "Select " + secondLead, exact: true }).check();
    }
    const assignment = page.locator("section").filter({ has: page.getByRole("heading", { name: "Assign selected leads", exact: true }) }).filter({ hasNot: page.getByRole("heading", { name: "Bulk actions", exact: true }) });
    await selectBoth();
    await assignment.getByRole("combobox").filter({ has: page.getByRole("option", { name: "Select team member", exact: true }) }).selectOption({ label: replacement });
    await assignment.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "2 lead(s) updated; 0 failed." })).toBeVisible();
    await selectBoth();
    const stages = page.locator("section").filter({ has: page.getByRole("heading", { name: "Change selected stages", exact: true }) }).filter({ hasNot: page.getByRole("heading", { name: "Bulk actions", exact: true }) });
    await stages.getByRole("combobox").selectOption("engineering");
    await stages.getByRole("button", { name: "Apply stage change" }).click();
    await expect(page.getByRole("status").filter({ hasText: "2 lead(s) updated; 0 failed." })).toBeVisible();
    await selectBoth();
    await stages.getByRole("combobox").selectOption("quoted");
    await stages.getByRole("button", { name: "Apply stage change" }).click();
    await expect(page.getByRole("status").filter({ hasText: "0 lead(s) updated; 2 failed." })).toBeVisible();
    for (const id of [leadId, secondLeadId]) {
      const response = await request.get(api + "/leads/" + id);
      expect(response.ok()).toBeTruthy();
      const item = await response.json();
      expect(item.stage.key).toBe("engineering");
      expect(item.assignees.map((entry) => entry.user.name)).toEqual(expect.arrayContaining([member, replacement]));
    }
  });

  await test.step("Reassign open workload during deactivation and preserve history", async () => {
    // The checklist UI does not assign tasks. Seed one existing task only in the disposable CI database.
    const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
    if (process.env.CI !== "true" || !["localhost", "127.0.0.1"].includes(databaseUrl.hostname) || databaseUrl.pathname !== "/plpde") {
      throw new Error("Browser workload fixture requires the disposable CI database.");
    }
    const directoryResponse = await request.get(api + "/users");
    expect(directoryResponse.ok()).toBeTruthy();
    const directory = await directoryResponse.json();
    const former = directory.find((item) => item.name === member);
    const successor = directory.find((item) => item.name === replacement);
    expect(former).toBeTruthy();
    expect(successor).toBeTruthy();
    const { createPrismaClient } = await import("../../packages/database/dist/src/index.js");
    const prisma = createPrismaClient();
    let task;
    try {
      task = await prisma.task.findFirstOrThrow({ where: { leadId, assignedToId: null, status: "OPEN", archivedAt: null } });
      const seeded = await prisma.task.updateMany({ where: { id: task.id, assignedToId: null, status: "OPEN" }, data: { assignedToId: former.id, version: { increment: 1 } } });
      expect(seeded.count).toBe(1);
    } finally {
      await prisma.$disconnect();
    }
    await page.goto(web + "/workload");
    const oldCard = page.locator("section").filter({ has: page.getByRole("heading", { name: member, exact: true }) });
    await expect(oldCard.getByRole("link", { name: task.title, exact: true })).toBeVisible();
    await page.goto(web + "/settings/users");
    const reassign = page.getByLabel("Reassign open work for " + member, { exact: true });
    const deactivate = reassign.locator("..").getByRole("button", { name: "Deactivate" });
    await deactivate.click();
    const reassignmentWarning = page.getByRole("alert").filter({
      hasText: "Reassign open leads and tasks before deactivating this team member."
    });
    await expect(reassignmentWarning).toContainText("2 open lead(s) and 1 open task(s) need reassignment.");
    await reassign.selectOption({ label: replacement });
    await deactivate.click();
    const memberCard = page.locator("div.font-semibold.text-ink").filter({ hasText: member }).locator("../..");
    await expect(memberCard.getByText("DEACTIVATED", { exact: true })).toBeVisible();
    await page.goto(web + "/workload");
    const disciplineFilter = page.locator("select").filter({
      has: page.getByRole("option", { name: "All disciplines", exact: true })
    });
    await disciplineFilter.selectOption("Browser PLC");
    await expect(disciplineFilter).toHaveValue("Browser PLC");
    const newCard = page.locator("section").filter({ has: page.getByRole("heading", { name: replacement, exact: true }) });
    await expect(newCard.getByRole("link", { name: task.title, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: member, exact: true })).toHaveCount(0);
    const finalLead = await request.get(api + "/leads/" + leadId);
    expect(finalLead.ok()).toBeTruthy();
    const item = await finalLead.json();
    expect(item.assignees.map((entry) => entry.user.id)).toEqual([successor.id]);
    expect(item.tasks.find((entry) => entry.id === task.id).assignedToId).toBe(successor.id);
    expect(item.assignmentHistory.some((entry) => entry.user.id === former.id && entry.action === "UNASSIGNED")).toBe(true);
    expect(item.assignmentHistory.some((entry) => entry.user.id === successor.id)).toBe(true);
  });
});

test("CP-PL-PDE-01C engineering workspace against real PostgreSQL", async ({ page, request }) => {
  test.setTimeout(120_000);
  const userResponse = await request.post(api + "/users", { data: { name: "Engineering Browser Owner", email: "engineering-browser@example.test", roleKey: "engineer" } });
  expect(userResponse.status()).toBe(201);
  const user = await userResponse.json();
  const clientResponse = await request.post(api + "/clients", { data: { name: "Engineering Browser Client" } });
  expect(clientResponse.status()).toBe(201);
  const client = await clientResponse.json();
  const leadResponse = await request.post(api + "/leads", { data: {
    name: "Engineering Browser Lead", clientId: client.id, typeKey: "project", sourceKey: "email",
    assignees: [{ userId: user.id, roleOnLead: "lead engineer" }], designObjectives: "Upgrade PLC", scopeIn: "Controls", scopeOut: "Civil",
    timelineStart: "2026-12-15", timelineEnd: "2027-01-15"
  } });
  expect(leadResponse.status()).toBe(201);
  const lead = await leadResponse.json();
  await page.goto(web + "/leads/" + lead.id);
  await page.getByLabel("Current operator for audit attribution").selectOption({ value: user.id });
  await page.getByRole("tab", { name: "Engineering", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pre-design engineering", exact: true })).toBeVisible();

  await test.step("FR-E1 save structured requirements and verify progress", async () => {
    const form = page.getByRole("form", { name: "Engineering requirements" });
    await form.getByLabel("Applicable standards").fill("IEC 61131");
    await form.getByLabel("Site conditions").fill("Indoor plant");
    await form.getByLabel("DI count").fill("16");
    await form.getByLabel("DO count").fill("8");
    await form.getByLabel("AI count").fill("4");
    await form.getByLabel("AO count").fill("2");
    await form.getByLabel("Protocols (one per line)").fill("Modbus TCP");
    await form.getByLabel("Power ratings").fill("24 VDC");
    await form.getByLabel("Environment").fill("IP54");
    await form.getByRole("button", { name: "Save engineering requirements" }).click();
    await expect(page.getByText("Engineering requirements saved.", { exact: true })).toBeVisible();
    await expect(page.getByText("9/9", { exact: true })).toBeVisible();
  });

  await test.step("FR-E2 preload template questions and BOQ section suggestions", async () => {
    const form = page.getByRole("form", { name: "Discipline template" });
    await form.locator("select").selectOption({ label: "PLC upgrade" });
    await expect(form.getByText("PLC and I/O", { exact: true })).toBeVisible();
    await form.getByRole("button", { name: "Apply discipline template" }).click();
    await expect(page.getByText("Discipline template applied.", { exact: true })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "What existing PLC and I/O must be migrated?" })).toBeVisible();
  });

  await test.step("FR-E3 create and resolve an assigned engineering risk", async () => {
    const form = page.getByRole("form", { name: "Engineering register" });
    await form.locator("select").filter({ has: page.getByRole("option", { name: "Risk", exact: true }) }).selectOption("RISK");
    await form.getByLabel("Item title").fill("Browser cutover risk");
    await form.getByLabel("Item description").fill("Confirm shutdown window");
    await form.locator("select").filter({ has: page.getByRole("option", { name: "Unassigned", exact: true }) }).selectOption(user.id);
    await form.getByRole("button", { name: "Add register item" }).click();
    const row = page.getByRole("row").filter({ hasText: "Browser cutover risk" });
    await expect(row).toContainText(user.name);
    await row.getByRole("button", { name: "Edit item" }).click();
    await form.locator("select").filter({ has: page.getByRole("option", { name: "RESOLVED", exact: true }) }).selectOption("RESOLVED");
    await form.getByRole("button", { name: "Save register item" }).click();
    await expect(row).toContainText("RESOLVED");
  });

  await test.step("FR-E4 record and complete site visit with checklist and photo reference", async () => {
    const form = page.getByRole("form", { name: "Site visit" });
    await form.getByLabel("Scheduled date and time (Asia/Manila)").fill("2026-12-16T03:00");
    await form.getByLabel("Visit findings").fill("Panel location confirmed");
    await form.getByRole("button", { name: "Add checklist item" }).click();
    await form.getByLabel("Checklist item 1", { exact: true }).fill("Inspect enclosure");
    await form.getByLabel("Complete checklist item 1").check();
    await form.getByLabel("Photo references (HTTPS URL per line)").fill("https://example.com/engineering-photo.jpg");
    await form.locator("select").selectOption("COMPLETED");
    await form.getByRole("button", { name: "Add site visit" }).click();
    await expect(page.getByText("Site visit saved.", { exact: true })).toBeVisible();
    await expect(page.getByText("1/1 checklist items completed", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Photo reference 1" })).toHaveAttribute("href", "https://example.com/engineering-photo.jpg");
  });

  await test.step("FR-E5 review a design deliverable and reset review on revision", async () => {
    const form = page.getByRole("form", { name: "Design deliverable" });
    await form.getByLabel("Deliverable title").fill("Browser panel layout");
    await form.getByRole("button", { name: "Add deliverable" }).click();
    const row = page.getByRole("row").filter({ hasText: "Browser panel layout" });
    await expect(row).toContainText("DRAFT");
    await row.getByRole("button", { name: "Edit deliverable" }).click();
    const review = form.locator("select").filter({ has: page.getByRole("option", { name: "IN_REVIEW", exact: true }) });
    await review.selectOption("IN_REVIEW");
    await form.getByRole("button", { name: "Save deliverable" }).click();
    await expect(row).toContainText("IN_REVIEW");
    await row.getByRole("button", { name: "Edit deliverable" }).click();
    await review.selectOption("APPROVED");
    await form.locator("select").filter({ has: page.getByRole("option", { name: "Not selected", exact: true }) }).selectOption(user.id);
    await form.getByLabel("Review notes").fill("Checked layout");
    await form.getByRole("button", { name: "Save deliverable" }).click();
    await expect(row).toContainText("APPROVED");
    await row.getByRole("button", { name: "Edit deliverable" }).click();
    await form.getByLabel("Revision", { exact: true }).fill("B");
    await form.getByRole("button", { name: "Save deliverable" }).click();
    await expect(row).toContainText("DRAFT");
  });

  await test.step("FR-E6 record optional technical sign-off and preserve per-lead policy", async () => {
    const policy = page.getByRole("form", { name: "Technical review policy" });
    await policy.getByRole("checkbox", { name: "Require technical review before costing" }).check();
    await policy.getByRole("button", { name: "Save review policy" }).click();
    await expect(page.getByText("Technical review policy saved.", { exact: true })).toBeVisible();
    const form = page.getByRole("form", { name: "Design deliverable" });
    await form.locator("select").filter({ has: page.getByRole("option", { name: "Technical review", exact: true }) }).selectOption("Technical review");
    await form.getByLabel("Deliverable title").fill("Browser technical review");
    const review = form.locator("select").filter({ has: page.getByRole("option", { name: "IN_REVIEW", exact: true }) });
    await review.selectOption("IN_REVIEW");
    await form.getByRole("button", { name: "Add deliverable" }).click();
    const row = page.getByRole("row").filter({ hasText: "Browser technical review" });
    await expect(row).toContainText("IN_REVIEW");
    await row.getByRole("button", { name: "Edit deliverable" }).click();
    await review.selectOption("APPROVED");
    await form.locator("select").filter({ has: page.getByRole("option", { name: "Not selected", exact: true }) }).selectOption(user.id);
    await form.getByLabel("Review notes").fill("Ready for costing");
    await form.getByRole("button", { name: "Save deliverable" }).click();
    await expect(row).toContainText("APPROVED");
    await expect(policy.getByText("Technical sign-off: Recorded", { exact: true })).toBeVisible();
  });

  await test.step("Reload engineering workspace and verify persisted API records", async () => {
    await page.reload();
    await page.getByRole("tab", { name: "Engineering", exact: true }).click();
    await expect(page.getByRole("form", { name: "Engineering requirements" }).getByLabel("DI count")).toHaveValue("16");
    await expect(page.getByRole("row").filter({ hasText: "Browser cutover risk" })).toContainText("RESOLVED");
    await expect(page.getByText("Panel location confirmed", { exact: true })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Browser panel layout" })).toContainText("DRAFT");
    const response = await request.get(api + "/leads/" + lead.id + "/engineering");
    expect(response.ok()).toBeTruthy();
    const workspace = await response.json();
    expect(workspace.lead.ioCounts).toEqual({ di: 16, do: 8, ai: 4, ao: 2 });
    const revised = workspace.deliverables.find((item) => item.title === "Browser panel layout");
    expect(revised.revision).toBe("B");
    expect(revised.reviewedById).toBeNull();
    expect(workspace.technicalReview.required).toBe(true);
    expect(workspace.technicalReview.signedOff).toBe(true);
    expect(workspace.progress.completedVisits).toBe(1);
  });
});
