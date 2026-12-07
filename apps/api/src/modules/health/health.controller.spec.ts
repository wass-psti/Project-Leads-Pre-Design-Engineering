import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
  it("returns a timestamped API health response", () => {
    const response = new HealthController().getHealth();

    expect(response.status).toBe("ok");
    expect(response.service).toBe("project-leads-api");
    expect(Number.isNaN(Date.parse(response.timestamp))).toBe(false);
  });
});
