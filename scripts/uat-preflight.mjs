import { createHash } from "node:crypto";
import { readFile, readdir, access } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const shaPattern = /^[a-f0-9]{40}$/;
const checksumPattern = /^[a-f0-9]{64}$/;

function validUrl(value, protocols, rootOnly = false) {
  try {
    const url = new URL(value);
    return protocols.includes(url.protocol) && !!url.hostname && !url.username && !url.password &&
      !url.search && !url.hash && (!rootOnly || url.pathname === "/");
  } catch { return false; }
}

export function checkConfiguration(env, revision) {
  const checks = [];
  const add = (name, ok) => checks.push({ name, status: ok ? "PASS" : "BLOCKED" });
  add("release-revision", shaPattern.test(revision ?? "") && revision === env.EXPECTED_RELEASE_SHA);
  add("synthetic-mode-disabled", env.PLPDE_SYNTHETIC_COSTING !== "true" && env.CI !== "true");
  let database = false;
  try {
    const url = new URL(env.DATABASE_URL);
    database = ["postgres:", "postgresql:"].includes(url.protocol) && !!url.hostname && url.pathname.length > 1;
  } catch { /* report only the check name, never connection details */ }
  add("database-config", database);
  add("api-origin", env.NEXT_PUBLIC_API_URL === "/api/v1" || validUrl(env.NEXT_PUBLIC_API_URL, ["https:"]));
  add("storage-config", validUrl(env.S3_ENDPOINT, ["https:"], true) &&
    validUrl(env.S3_PUBLIC_ENDPOINT || env.S3_ENDPOINT, ["https:"], true) &&
    !!env.S3_BUCKET && !!env.S3_ACCESS_KEY_ID && !!env.S3_SECRET_ACCESS_KEY);
  const port = Number(env.CLAMD_PORT || "3310");
  add("scanner-config", !!env.CLAMD_HOST && Number.isInteger(port) && port > 0 && port <= 65535);
  add("storage-probe-reference", !!env.UAT_STORAGE_PROBE_KEY && checksumPattern.test(env.UAT_STORAGE_PROBE_SHA256 ?? ""));
  // This candidate must never certify a hosted identity boundary that is not implemented.
  checks.push({ name: "genuine-identity-activation", status: "BLOCKED" });
  return checks;
}

export async function migrationManifest(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const migrations = [];
  for (const entry of entries.filter(item => item.isDirectory()).sort((a,b) => a.name.localeCompare(b.name))) {
    const bytes = await readFile(resolve(directory, entry.name, "migration.sql"));
    migrations.push({ name: entry.name, checksum: createHash("sha256").update(bytes).digest("hex") });
  }
  return migrations;
}

export function migrationLedgerMatches(expected, rows) {
  if (!expected.length) return false;
  const active = rows.filter(row => !row.rolled_back_at);
  if (active.length !== expected.length || active.some(row => !row.finished_at)) return false;
  return expected.every(migration => active.filter(row => row.migration_name === migration.name && row.checksum === migration.checksum).length === 1);
}

export async function inspectRelease(directory = root) {
  const manifest = JSON.parse(await readFile(resolve(directory, "release-revision.json"), "utf8"));
  if (!shaPattern.test(manifest.revision ?? "")) throw new Error("Invalid release manifest.");
  for (const path of ["apps/api/dist/main.js", "apps/web/.next/BUILD_ID", "packages/database/dist/src/client.js", "packages/domain/dist/index.js"]) {
    await access(resolve(directory, path));
  }
  execFileSync("pdftotext", ["-v"], { stdio: "ignore", timeout: 5000 });
  return { revision: manifest.revision, node: process.version, builtApplications: ["web", "api"], pdfExtraction: "PASS" };
}

async function readOnlyProbes(env, checks) {
  const passed = name => checks.some(check => check.name === name && check.status === "PASS");
  const probe = async (name, condition, fn) => {
    if (!condition) return { name, status: "BLOCKED" };
    try { return { name, status: await fn() ? "PASS" : "FAIL" }; }
    catch { return { name, status: "FAIL" }; }
  };
  const database = await probe("database-migration-ledger", passed("database-config"), async () => {
    const { createPrismaClient } = await import("../packages/database/dist/src/index.js");
    const db = createPrismaClient(env.DATABASE_URL);
    try {
      const rows = await db.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"`;
      return migrationLedgerMatches(await migrationManifest(resolve(root, "packages/database/prisma/migrations")), rows);
    } finally { await db.$disconnect(); }
  });
  const scanner = await probe("scanner-clean-byte-roundtrip", passed("scanner-config"), async () => {
    const { PhotoScanner } = await import("../apps/api/dist/modules/engineering/photo-scanner.js");
    await new PhotoScanner().scan(Buffer.from("PLPDE UAT readiness probe", "utf8"));
    return true;
  });
  const storage = await probe("signed-storage-read-checksum", passed("storage-config") && passed("storage-probe-reference"), async () => {
    const { SitePhotoStorage } = await import("../apps/api/dist/modules/engineering/site-photo-storage.js");
    const url = new SitePhotoStorage().downloadUrl(env.UAT_STORAGE_PROBE_KEY, "readiness-probe.bin");
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok || !response.body) return false;
    const hash = createHash("sha256");
    let size = 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 5 * 1024 * 1024) return false;
        hash.update(value);
      }
      return hash.digest("hex") === env.UAT_STORAGE_PROBE_SHA256;
    } finally { await reader.cancel().catch(() => {}); }
  });
  return [database, scanner, storage];
}

async function main() {
  const mode = process.argv[2];
  if (!["--inspect", "--check", "--probe"].includes(mode)) throw new Error("Use --inspect, --check or --probe.");
  const release = await inspectRelease();
  if (mode === "--inspect") {
    console.log(JSON.stringify({ ...release, operationalReady: false }, null, 2));
    return;
  }
  const checks = checkConfiguration(process.env, release.revision);
  // Do not contact infrastructure unless specifically requested, with the exact
  // expected release and non-synthetic runtime. All probes are read-only.
  if (mode === "--probe" && checks.slice(0,2).every(check => check.status === "PASS")) {
    checks.push(...await readOnlyProbes(process.env, checks));
  }
  console.log(JSON.stringify({ ...release, checks, operationalReady: false }, null, 2));
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("Release inspection failed. Check the built artifact and configuration.");
    process.exitCode = 1;
  });
}
