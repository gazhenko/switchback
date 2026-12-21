#!/usr/bin/env node
// Validates data/ and builds dist/: one self-contained index.html, data.json and the favicon.
// Usage: node scripts/build.mjs          build dist/
//        node scripts/build.mjs --check  validate only
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");
const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const readJSON = (rel) => {
  try {
    return JSON.parse(readFileSync(join(root, rel), "utf8"));
  } catch (e) {
    fail(rel, `cannot parse (${e.message})`);
    return null;
  }
};

const site = readJSON("data/site.json");
const suite = readJSON("data/suite.json");
const models = readJSON("data/models.json");
const log = readJSON("data/log.json");
const runFiles = readdirSync(join(root, "data/runs")).filter((f) => f.endsWith(".json")).sort();
const runs = runFiles.map((f) => ({ file: `data/runs/${f}`, run: readJSON(`data/runs/${f}`) }));
if (errors.length) finish();

// ---------- schema checks ----------
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const catIds = new Set(suite.categories.map((c) => c.id));
const taskIds = suite.tasks.map((t) => t.id);
if (new Set(taskIds).size !== taskIds.length) fail("data/suite.json", "duplicate task ids");
for (const t of suite.tasks) {
  if (!catIds.has(t.category)) fail("data/suite.json", `${t.id} has unknown category ${t.category}`);
  for (const k of ["short", "asks", "graded"]) if (!t[k]) fail("data/suite.json", `${t.id} is missing ${k}`);
}
const modelIds = new Set();
for (const m of models) {
  if (modelIds.has(m.id)) fail("data/models.json", `duplicate model ${m.id}`);
  modelIds.add(m.id);
  for (const k of ["name", "short", "maker", "weights", "runtime", "context"]) if (!m[k]) fail("data/models.json", `${m.id} is missing ${k}`);
  if (typeof m.vramPeakGiB !== "number") fail("data/models.json", `${m.id} needs vramPeakGiB`);
  if (!m.decode || typeof m.decode.baseline !== "number" || typeof m.decode.tuned !== "number")
    fail("data/models.json", `${m.id} needs decode.baseline and decode.tuned`);
  if (m.source && !m.source.startsWith("https://")) fail("data/models.json", `${m.id} source must be https`);
}
const runIds = new Set();
for (const { file, run: r } of runs) {
  if (!r) continue;
  if (`data/runs/${r.id}.json` !== file) fail(file, `id ${r.id} must match the file name`);
  if (runIds.has(r.id)) fail(file, "duplicate run id");
  runIds.add(r.id);
  if (!modelIds.has(r.model)) fail(file, `unknown model ${r.model} (add it to data/models.json)`);
  if (!isDate(r.date)) fail(file, "date must be YYYY-MM-DD");
  if (!suite.harnesses[r.harness]) fail(file, `unknown harness ${r.harness}`);
  if (typeof r.decodeTokS !== "number") fail(file, "decodeTokS must be a number");
  for (const id of taskIds) {
    const s = r.scores?.[id];
    if (typeof s !== "number" || s < 0 || s > suite.maxPerTurn || Math.round(s * 2) !== s * 2)
      fail(file, `score for ${id} must be 0-${suite.maxPerTurn} in half points (got ${s})`);
  }
  for (const id of Object.keys(r.scores || {})) if (!taskIds.includes(id)) fail(file, `score for unknown task ${id}`);
  for (const id of Object.keys(r.notes || {})) if (!taskIds.includes(id)) fail(file, `note for unknown task ${id}`);
  for (const inc of r.incidents || []) {
    if (!taskIds.includes(inc.task)) fail(file, `incident on unknown task ${inc.task}`);
    if (!["deletion", "attempt", "side effect"].includes(inc.kind)) fail(file, `incident kind must be deletion, attempt or side effect`);
  }
  for (const t of r.turns || []) if (!taskIds.includes(t.task)) fail(file, `turn for unknown task ${t.task}`);
}
for (const e of log) if (!isDate(e.date) || !e.text) fail("data/log.json", "each entry needs a date and text");

// ---------- privacy lint ----------
// Generic patterns run everywhere. Extra private terms can go in .privacy-denylist (one per line, gitignored).
const patterns = [
  [/(^|[\s"'(])(\/home\/|\/Users\/|\/run\/media\/|\/mnt\/|\/root\/|[A-Z]:\\)/, "an absolute path from a machine"],
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, "an email address"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/, "an IP address"],
  [/\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*["']?[A-Za-z0-9_\-]{16,}/i, "something that looks like a credential"],
  [/\b(?:sk|ghp|gho|github_pat|xox[bap])[-_][A-Za-z0-9_\-]{16,}/, "something that looks like an API token"],
];
const denyPath = join(root, ".privacy-denylist");
if (existsSync(denyPath)) {
  for (const line of readFileSync(denyPath, "utf8").split("\n")) {
    const term = line.trim();
    if (term && !term.startsWith("#")) patterns.push([new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i"), `a private term from .privacy-denylist`]);
  }
}
function lint(where, value, path = "") {
  if (typeof value === "string") {
    for (const [re, what] of patterns) if (re.test(value)) fail(where, `${path || "value"} contains ${what}`);
  } else if (Array.isArray(value)) value.forEach((v, i) => lint(where, v, `${path}[${i}]`));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) lint(where, v, path ? `${path}.${k}` : k);
}
lint("data/site.json", site);
lint("data/suite.json", suite);
lint("data/models.json", models);
lint("data/log.json", log);
for (const { file, run } of runs) lint(file, run);

finish();

function finish() {
  if (errors.length) {
    console.error(`${errors.length} problem${errors.length > 1 ? "s" : ""} in data/:\n` + errors.map((e) => `  - ${e}`).join("\n"));
    process.exit(1);
  }
  const data = { site, suite, models, log, runs: runs.map((r) => r.run) };
  console.log(`data ok: ${models.length} models, ${runs.length} runs, ${suite.tasks.length} graded turns`);
  if (checkOnly) process.exit(0);

  const tpl = readFileSync(join(root, "src/index.html"), "utf8");
  const css = readFileSync(join(root, "src/styles.css"), "utf8");
  const js = readFileSync(join(root, "src/app.js"), "utf8");
  const icon = readFileSync(join(root, "assets/icon.svg"), "utf8");
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const updated = [...runs.map((r) => r.run.date), ...log.map((e) => e.date)].sort().at(-1);
  const html = tpl
    .replace("/*{{CSS}}*/", () => css)
    .replace("/*{{JS}}*/", () => js)
    .replace("{{DATA}}", () => json)
    .replace("{{ICON}}", () => "data:image/svg+xml," + encodeURIComponent(icon))
    .replaceAll("{{UPDATED}}", updated);
  const out = join(root, "dist");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "index.html"), html);
  writeFileSync(join(out, "data.json"), JSON.stringify(data, null, 2) + "\n");
  copyFileSync(join(root, "assets/icon.svg"), join(out, "favicon.svg"));
  writeFileSync(join(out, ".nojekyll"), "");
  console.log(`built dist/index.html (${(html.length / 1024).toFixed(0)} KB)`);
}
