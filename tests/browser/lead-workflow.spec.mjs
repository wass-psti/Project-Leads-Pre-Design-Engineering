import { test, expect } from "@playwright/test";

const web = "http://localhost:3000";
const api = "http://localhost:4000/api/v1";

test("client intake, lead workflow and persistence against real PostgreSQL", async ({ page, request }) => {
  test.setTimeout(120_000);
  const member = "Browser Acceptance Engineer";
  const client = "Browser Acceptance Industrial Client";
  const lead = "Browser Acceptance PLC Project";
  const renamed = "Browser Acceptance PLC Project Revised";

  await test.step("Create a team member and select audit attribution", async () => {
    await page.goto(web + "/settings/users");
    await page.getByLabel("Full name *").fill(member);
    await page.getByLabel("Work email *").fill("browser-acceptance@example.test");
    await page.getByRole("button", { name: "Add team member" }).click();
    await expect(page.getByRole("row").filter({ hasText: member })).toBeVisible();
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
});
