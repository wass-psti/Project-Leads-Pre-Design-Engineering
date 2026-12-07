import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("database schema contract", () => {
  it("gives every model a UUID identity and standard audit/version fields", async () => {
    const schema = await readFile(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
    const models = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)];

    expect(models).toHaveLength(55);

    for (const [, modelName, body] of models) {
      const fieldLine = (fieldName: string) =>
        body.split("\n").find((line) => new RegExp(`^\\s{2}${fieldName}\\s`).test(line));

      expect(fieldLine("id"), `${modelName}.id`).toMatch(/String\s+.*@db\.Uuid/);
      expect(fieldLine("id"), `${modelName}.id must be unique`).toMatch(/@(id|unique)\b/);
      expect(fieldLine("createdAt"), `${modelName}.createdAt`).toMatch(/^\s{2}createdAt\s+DateTime\b/);
      expect(fieldLine("createdById"), `${modelName}.createdById`).toMatch(/^\s{2}createdById\s+String\?/);
      expect(fieldLine("updatedAt"), `${modelName}.updatedAt`).toMatch(/^\s{2}updatedAt\s+DateTime\b/);
      expect(fieldLine("updatedById"), `${modelName}.updatedById`).toMatch(/^\s{2}updatedById\s+String\?/);
      expect(fieldLine("version"), `${modelName}.version`).toMatch(/^\s{2}version\s+Int\s+@default\(1\)/);
      expect(fieldLine("archivedAt"), `${modelName}.archivedAt`).toMatch(/^\s{2}archivedAt\s+DateTime\?/);
    }
  });
});
