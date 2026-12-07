import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const web = "http://localhost:3000";
const api = "http://localhost:4000/api/v1";
const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR0sAAAAASUVORK5CYII=", "base64");

test("FR-E4 native site visit photo upload and signed download", async ({ page, request }) => {
  test.setTimeout(120_000);
  const userResponse = await request.post(api + "/users", { data: { name: "Photo Browser Engineer", email: "photo-browser@example.test", roleKey: "engineer" } });
  expect(userResponse.status()).toBe(201);
  const user = await userResponse.json();
  const clientResponse = await request.post(api + "/clients", { data: { name: "Photo Browser Client" } });
  expect(clientResponse.status()).toBe(201);
  const client = await clientResponse.json();
  const leadResponse = await request.post(api + "/leads", { data: {
    name: "Photo Browser Lead", clientId: client.id, typeKey: "project", sourceKey: "email",
    assignees: [{ userId: user.id, roleOnLead: "lead engineer" }], designObjectives: "Inspect panel", scopeIn: "Controls", scopeOut: "Civil", timelineStart: "2026-12-15", timelineEnd: "2027-01-15"
  } });
  expect(leadResponse.status()).toBe(201);
  const lead = await leadResponse.json();
  const visitResponse = await request.post(api + "/leads/" + lead.id + "/engineering/site-visits", { data: { scheduledAt: "2026-12-17T03:00:00Z", status: "PLANNED", findings: "Browser photo visit", checklist: [], photoUrls: ["https://example.com/legacy-photo.jpg"] } });
  expect(visitResponse.status()).toBe(201);
  const visit = await visitResponse.json();
  const endpoint = api + "/leads/" + lead.id + "/engineering/site-visits/" + visit.id + "/photos";

  await test.step("Upload a native photograph separately from external references", async () => {
    await page.goto(web + "/leads/" + lead.id);
    await page.getByLabel("Current operator for audit attribution").selectOption({ value: user.id });
    await page.getByRole("tab", { name: "Engineering", exact: true }).click();
    const section = page.getByRole("region", { name: "Uploaded site visit photos" });
    await expect(section.getByText("No uploaded photographs.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Photo reference 1" })).toHaveAttribute("href", "https://example.com/legacy-photo.jpg");
    await section.getByLabel("Choose photo").setInputFiles({ name: "plant-panel.png", mimeType: "image/png", buffer: photo });
    await section.getByRole("button", { name: "Upload photo" }).click();
    await expect(section.getByText("Photo uploaded and scanned.", { exact: true })).toBeVisible();
    await expect(section.getByText("plant-panel.png", { exact: true })).toBeVisible();
    const response = await request.get(endpoint);
    expect(response.ok()).toBeTruthy();
    const files = await response.json();
    expect(files).toHaveLength(1);
    expect(files[0].status).toBe("READY");
    expect(files[0].uploadedById).toBe(user.id);
    expect(files[0].checksum).toBe(createHash("sha256").update(photo).digest("hex"));
  });

  await test.step("Reload, request signed access and verify actual browser downloaded bytes", async () => {
    await page.reload();
    await page.getByRole("tab", { name: "Engineering", exact: true }).click();
    const section = page.getByRole("region", { name: "Uploaded site visit photos" });
    await expect(section.getByText("plant-panel.png", { exact: true })).toBeVisible();
    await section.getByRole("button", { name: "Get photo link" }).click();
    const link = section.getByRole("link", { name: "Download plant-panel.png" });
    await expect(link).toBeVisible();
    const url = new URL(await link.getAttribute("href"));
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    const downloadPromise = page.waitForEvent("download");
    await link.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("plant-panel.png");
    expect(await readFile(await download.path())).toEqual(photo);
  });

  await test.step("Reject a scanner fixture and preserve the original uploaded photograph", async () => {
    const section = page.getByRole("region", { name: "Uploaded site visit photos" });
    await section.getByLabel("Choose photo").setInputFiles({ name: "rejected.png", mimeType: "image/png", buffer: Buffer.concat([photo, Buffer.from("PLPDE_CI_SCAN_MARKER")]) });
    await section.getByRole("button", { name: "Upload photo" }).click();
    await expect(section.getByRole("alert")).toContainText("Photo rejected by malware scanning.");
    const response = await request.get(endpoint);
    expect(response.ok()).toBeTruthy();
    expect(await response.json()).toHaveLength(1);
    await expect(section.getByText("plant-panel.png", { exact: true })).toBeVisible();
  });
});
