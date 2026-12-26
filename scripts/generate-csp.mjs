#!/usr/bin/env node
// Scan dist HTML for inline executable scripts and generate the exact CSP header value.
// application/ld+json data blocks are intentionally excluded: Chromium does not enforce script-src on them.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "dist");
const OUT = path.join(ROOT, "deploy", "csp-header.txt");
const PRINT = process.argv.includes("--print");

if (!fs.existsSync(DIST)) {
  throw new Error("dist/ does not exist; run pnpm build first");
}

const htmlFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(filePath);
    else if (entry.name.endsWith(".html")) htmlFiles.push(filePath);
  }
})(DIST);

const attrValue = (attrs, name) => {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
};

const bodies = new Set();
let ldJsonBlocks = 0;
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [, attrs, body] = match;
    if (attrValue(attrs, "src") !== null || body.length === 0) continue;
    if ((attrValue(attrs, "type") ?? "").trim().toLowerCase() === "application/ld+json") {
      ldJsonBlocks++;
      continue;
    }
    bodies.add(body);
  }
}

const hashes = [...bodies]
  .map(body => `'sha256-${crypto.createHash("sha256").update(body, "utf8").digest("base64")}'`)
  .sort();

const csp = [
  "default-src 'none'",
  `script-src 'self' https://stats.imshane.site${hashes.length ? ` ${hashes.join(" ")}` : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://stats.imshane.site",
  "font-src 'self'",
  "connect-src 'self' https://stats.imshane.site",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
].join("; ");

if (PRINT) {
  console.log(csp);
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, csp);
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "generate-legacy-redirects.mjs")], {
    cwd: ROOT,
    stdio: "inherit",
  });
  console.log(`csp-header.txt: ${hashes.length} script hashes, ${ldJsonBlocks} ld+json blocks excluded, ${Buffer.byteLength(csp)} bytes`);
}
