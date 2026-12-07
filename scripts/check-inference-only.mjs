import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const workspaceRoots = ["apps", "packages"];
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".mjs"]);
const forbiddenPackages = [
  /^tensorflow(?:-.*)?$/i,
  /^@tensorflow\//i,
  /^torch$/i,
  /^pytorch$/i,
  /^transformers$/i,
  /^@huggingface\//i,
  /^onnxruntime-training$/i,
  /^keras$/i,
  /^xgboost$/i,
  /^lightgbm$/i,
  /^brain\.js$/i,
  /^synaptic$/i
];
const forbiddenExecution = /(?:gradientDescent|backpropagation|fineTuneModel|retrainModel|trainModel|optimizer\.step\s*\()/i;

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", ".next", "dist", "generated", "coverage"].includes(entry.name)) {
        files.push(...await walk(path));
      }
    } else {
      files.push(path);
    }
  }

  return files;
}

const manifestPaths = ["package.json"];
const sourcePaths = [];

for (const root of workspaceRoots) {
  const paths = await walk(root);
  manifestPaths.push(...paths.filter((path) => path.endsWith("package.json")));
  sourcePaths.push(...paths.filter((path) => sourceExtensions.has(path.slice(path.lastIndexOf(".")).toLowerCase())));
}

const failures = [];

for (const path of manifestPaths) {
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const dependencies = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.optionalDependencies
  };

  for (const name of Object.keys(dependencies)) {
    if (forbiddenPackages.some((pattern) => pattern.test(name))) {
      failures.push(`${path}: prohibited training-related dependency ${name}`);
    }
  }

  for (const [scriptName, command] of Object.entries(manifest.scripts ?? {})) {
    if (forbiddenExecution.test(`${scriptName} ${command}`)) {
      failures.push(`${path}: prohibited training-related script ${scriptName}`);
    }
  }
}

for (const path of sourcePaths) {
  const content = await readFile(path, "utf8");
  if (forbiddenExecution.test(content)) {
    failures.push(`${path}: prohibited training or optimizer execution identifier`);
  }
}

if (failures.length > 0) throw new Error(failures.join("\n"));

console.log("Inference-only check passed: no prohibited model-training dependencies, scripts or execution identifiers found.");
