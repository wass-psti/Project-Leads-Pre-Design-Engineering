import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { checkConfiguration, migrationManifest, migrationLedgerMatches } from "./uat-preflight.mjs";

const revision = "a".repeat(40);
const configuration = {
  EXPECTED_RELEASE_SHA: revision, DATABASE_URL: "postgresql://user:fixture-secret@database.example.test/uat",
  NEXT_PUBLIC_API_URL: "/api/v1", S3_ENDPOINT: "https://objects.example.test",
  S3_BUCKET: "uat", S3_ACCESS_KEY_ID: "fixture-access", S3_SECRET_ACCESS_KEY: "fixture-secret",
  CLAMD_HOST: "scanner", CLAMD_PORT: "3310", UAT_STORAGE_PROBE_KEY: "readiness/test.bin",
  UAT_STORAGE_PROBE_SHA256: "b".repeat(64)
};
const status = (checks, name) => checks.find(check => check.name === name)?.status;

test("complete configuration is not genuine operational readiness", () => {
  const checks = checkConfiguration(configuration, revision);
  assert.equal(checks.filter(check => check.status === "PASS").length, 7);
  assert.equal(status(checks, "genuine-identity-activation"), "BLOCKED");
  assert.doesNotMatch(JSON.stringify(checks), /fixture-secret|fixture-access|database\.example/);
});
test("reject wrong revision and synthetic CI mode", () => {
  const checks = checkConfiguration({...configuration, CI: "true", PLPDE_SYNTHETIC_COSTING: "true"}, "c".repeat(40));
  assert.equal(status(checks, "release-revision"), "BLOCKED");
  assert.equal(status(checks, "synthetic-mode-disabled"), "BLOCKED");
});
test("identify missing runtime dependencies independently", () => {
  const checks = checkConfiguration({}, revision);
  assert.equal(status(checks, "database-config"), "BLOCKED");
  assert.equal(status(checks, "storage-config"), "BLOCKED");
  assert.equal(status(checks, "scanner-config"), "BLOCKED");
  assert.equal(status(checks, "storage-probe-reference"), "BLOCKED");
});
test("reject incompatible S3 path prefix and insecure external API", () => {
  const checks = checkConfiguration({...configuration, S3_ENDPOINT: "https://objects.example.test/storage/v1/s3", NEXT_PUBLIC_API_URL: "http://api.example.test"}, revision);
  assert.equal(status(checks, "storage-config"), "BLOCKED");
  assert.equal(status(checks, "api-origin"), "BLOCKED");
});
test("validate scanner port and probe checksum", () => {
  const checks = checkConfiguration({...configuration, CLAMD_PORT: "70000", UAT_STORAGE_PROBE_SHA256: "invalid"}, revision);
  assert.equal(status(checks, "scanner-config"), "BLOCKED");
  assert.equal(status(checks, "storage-probe-reference"), "BLOCKED");
});
test("migration manifest fingerprints the checked-in SQL bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plpde-ledger-"));
  try {
    await mkdir(join(directory, "20261207000000_initial"));
    await writeFile(join(directory, "20261207000000_initial", "migration.sql"), "SELECT 1;\n");
    assert.deepEqual(await migrationManifest(directory), [{name:"20261207000000_initial",checksum:createHash("sha256").update("SELECT 1;\n").digest("hex")}]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test("migration ledger requires exact successful migration set and checksums", () => {
  const expected = [{name:"one",checksum:"a"}, {name:"two",checksum:"b"}];
  const rows = expected.map(migration => ({migration_name:migration.name,checksum:migration.checksum,finished_at:new Date(),rolled_back_at:null}));
  assert.equal(migrationLedgerMatches(expected, rows), true);
  assert.equal(migrationLedgerMatches(expected, [rows[0]]), false);
  assert.equal(migrationLedgerMatches(expected, [...rows,{...rows[0],migration_name:"other"}]), false);
  assert.equal(migrationLedgerMatches(expected, [{...rows[0],checksum:"changed"},rows[1]]), false);
  assert.equal(migrationLedgerMatches(expected, [{...rows[0],finished_at:null},rows[1]]), false);
  assert.equal(migrationLedgerMatches(expected, [...rows,{...rows[0],rolled_back_at:new Date()}]), true);
  assert.equal(migrationLedgerMatches(expected, [...rows,rows[0]]), false);
});
