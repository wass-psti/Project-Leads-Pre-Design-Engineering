import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const workspaceRoots = ["apps", "packages", "scripts", ".github/workflows"];
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".sh", ".yml", ".yaml"]);
const forbiddenPackages = [
  "tensorflow",
  "@tensorflow/tfjs",
  "@tensorflow/tfjs-node",
  "torch",
  "pytorch",
  "transformers",
  "@huggingface/transformers",
  "onnxruntime-training",
  "keras",
  "xgboost",
  "lightgbm",
  "brain.js",
  "synaptic",
  "mlpack",
  "scikit-learn",
  "jax",
  "jaxlib",
  "flax",
  "optax",
  "pytorch-lightning",
  "accelerate",
  "trl",
  "peft",
  "bitsandbytes"
];

const forbiddenExecutionPatterns = [
  /\b(?:gradient[_-]?descent|backprop(?:agation)?|fine[_-]?tune|retrain(?:ing)?|train[_-]?model)\b/i,
  /\b(?:optimizer|optimiser)\s*\.\s*(?:step|minimize|minimise)\s*\(/i,
  /\b(?:loss|objective)\s*\.\s*backward\s*\(/i,
  /\b(?:model|network)\s*\.\s*(?:fit|train)\s*\(/i,
  /\b(?:torch|tensorflow|keras)\s*\.\s*(?:optim|optimizers)\b/i
];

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
  try {
    const paths = await walk(root);
    manifestPaths.push(...paths.filter((path) => path.endsWith("package.json")));
    sourcePaths.push(...paths.filter((path) => path !== "scripts/check-inference-only.mjs" && sourceExtensions.has(path.slice(path.lastIndexOf(".")).toLowerCase())));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") continue;
    throw error;
  }
}

const failures = [];

for (const path of manifestPaths) {
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const dependencies = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.optionalDependencies,
    ...manifest.peerDependencies
  };

  for (const name of Object.keys(dependencies)) {
    if (forbiddenPackages.includes(name)) {
      failures.push(`${path}: prohibited training-capable dependency ${name}`);
    }
  }

  for (const [scriptName, command] of Object.entries(manifest.scripts ?? {})) {
    if (forbiddenExecutionPatterns.some((pattern) => pattern.test(`${scriptName} ${command}`))) {
      failures.push(`${path}: prohibited training-related script ${scriptName}`);
    }
  }
}

for (const path of sourcePaths) {
  const content = await readFile(path, "utf8");
  if (forbiddenExecutionPatterns.some((pattern) => pattern.test(content))) {
    failures.push(`${path}: prohibited training or optimizer execution pattern`);
  }
  if (/(?:gradient[-_]descent|backprop(?:agation)?|fine[-_]tune|retrain|train[-_]model)/i.test(path)) {
    failures.push(`${path}: prohibited training-related source path`);
  }
}

try {
  const lockfile = await readFile("pnpm-lock.yaml", "utf8");
  for (const name of forbiddenPackages) {
    if (lockfile.includes(name) || lockfile.includes(name.replace("/", "+"))) {
      failures.push(`pnpm-lock.yaml: prohibited training-capable dependency ${name}`);
    }
  }
} catch (error) {
  if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) {
    throw error;
  }
}

if (failures.length > 0) throw new Error(failures.join("\n"));

console.log("Inference-only check passed: no prohibited training dependencies, scripts or execution patterns found.");
