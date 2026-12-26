#!/usr/bin/env node
// Explicitly regenerate old-url-map.csv from the archived Hugo source.
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { normalizeSlug, SLUG_OVERRIDES, legacyPostUrl } from "./migration-rules.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.resolve(ROOT, "../hugo-blog/content/post");
const OUT = path.join(ROOT, "old-url-map.csv");

if (!fs.existsSync(SRC)) {
  console.error(`missing Hugo source: ${SRC}`);
  console.error("checkout holtwood/hugo-blog next to this repository first");
  process.exit(2);
}

const rows = fs.readdirSync(SRC).filter(file => file.endsWith(".md")).sort().map((file) => {
  const { data } = matter(fs.readFileSync(path.join(SRC, file), "utf8"));
  const rawSlug = String(data.slug ?? "").trim();
  const newSlug = SLUG_OVERRIDES[file] ?? normalizeSlug(rawSlug);
  const date = String(data.date).slice(0, 10);
  return {
    oldUrl: legacyPostUrl(new Date(date), rawSlug),
    newUrl: `/blog/${newSlug}/`,
    title: data.title,
  };
});

const csv = "old_url,new_url,title\n" + rows
  .map(row => `${row.oldUrl},${row.newUrl},"${String(row.title).replace(/"/g, "\"\"")}"`)
  .join("\n") + "\n";
fs.writeFileSync(OUT, csv);
console.log(`old-url-map.csv: regenerated ${rows.length} rows`);
