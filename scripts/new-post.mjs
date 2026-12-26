#!/usr/bin/env node
// Scaffold a new blog post directory under src/content/blog/<slug>/index.md.
//
// Usage:
//   pnpm new:post <slug> [--title "..."] [--series "..."] [--project <slug>]... [--publish] [--force]

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BLOG_DIR = path.join(ROOT, "src/content/blog");
const PROJECTS_DIR = path.join(ROOT, "src/content/projects");

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
  console.log(`Usage: pnpm new:post <slug> [options]

Options:
  --title <text>      Post title (defaults to slug)
  --series <name>     Series name (optional)
  --project <slug>    Related project slug under src/content/projects/ (repeatable)
  --publish           Create with draft omitted (default is draft: true)
  --force             Overwrite existing index.md if present
  -h, --help          Show this help`);
  process.exit(args.length === 0 ? 2 : 0);
}

let slug = "";
let title = "";
let series = "";
const projects = [];
let publish = false;
let force = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--title") title = args[++i] ?? "";
  else if (arg === "--series") series = args[++i] ?? "";
  else if (arg === "--project") projects.push(args[++i] ?? "");
  else if (arg === "--publish") publish = true;
  else if (arg === "--force") force = true;
  else if (arg.startsWith("-")) {
    console.error(`ERROR: unknown option: ${arg}`);
    process.exit(2);
  } else if (!slug) {
    slug = arg;
  } else {
    console.error(`ERROR: unexpected positional argument: ${arg}`);
    process.exit(2);
  }
}

if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.error(`ERROR: slug must be lowercase kebab-case ([a-z0-9-]), got "${slug}"`);
  process.exit(2);
}

const validProjects = new Set(
  fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => e.name),
);
for (const project of projects) {
  if (!validProjects.has(project)) {
    console.error(`ERROR: unknown project "${project}". Available: ${[...validProjects].sort().join(", ")}`);
    process.exit(2);
  }
}

const targetDir = path.join(BLOG_DIR, slug);
const targetFile = path.join(targetDir, "index.md");
if (fs.existsSync(targetFile) && !force) {
  console.error(`ERROR: ${path.relative(ROOT, targetFile)} already exists (pass --force to overwrite)`);
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const escapedTitle = (title || slug).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
const fmLines = [
  "---",
  `title: "${escapedTitle}"`,
  `description: ""`,
  `date: "${today}"`,
];
if (!publish) fmLines.push("draft: true");
if (series) fmLines.push(`series: "${series.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`);
if (projects.length > 0) {
  fmLines.push("projects:");
  for (const project of [...new Set(projects)]) fmLines.push(`  - "${project}"`);
}
fmLines.push("tags: []", "categories: []", "---", "", "");

fs.mkdirSync(targetDir, { recursive: true });
fs.writeFileSync(targetFile, fmLines.join("\n"), "utf8");
console.log(`Created ${path.relative(ROOT, targetFile)}`);
console.log("Next steps:");
console.log("  1. Fill in description, tags, and body (if adding cover, also add coverAlt)");
console.log("  2. Run `pnpm fonts` if new CJK characters were introduced");
console.log("  3. Run `pnpm build && pnpm qa && pnpm smoke` before committing");
