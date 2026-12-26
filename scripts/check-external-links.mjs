#!/usr/bin/env node
// On-demand external link audit for dist/. Report-only: link failures never change the exit code.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "dist");
const CONCURRENCY = 8;
const TIMEOUT_MS = 15000;
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 imshane-site-link-checker";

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

function decodeHtmlEntities(value) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#0?39;|&apos;/gi, "'");
}

function routeFor(file) {
  return "/" + path.relative(DIST, file).replace(/index\.html$/, "").replace(/\.html$/, "");
}

const links = new Map();
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  for (const match of html.matchAll(/<a\b[^>]*\bhref=(["'])(https?:\/\/[^"']+)\1/gi)) {
    const url = decodeHtmlEntities(match[2]);
    let hostname;
    try {
      hostname = new URL(url).hostname;
    } catch {
      continue;
    }
    if (hostname === "imshane.site" || hostname === "www.imshane.site") continue;
    if (!links.has(url)) links.set(url, new Set());
    links.get(url).add(routeFor(file));
  }
}

async function fetchOnce(url, method) {
  try {
    const response = await fetch(url, {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    await response.body?.cancel().catch(() => {});
    return { status: response.status, finalUrl: response.url, method };
  } catch (error) {
    if (!(error instanceof Error)) return { error: String(error), method };
    const cause = error.cause instanceof Error ? error.cause : null;
    const code = cause && "code" in cause ? `${cause.code} ` : "";
    const detail = cause ? `${code}${cause.message}` : `${error.name}: ${error.message}`;
    return { error: detail, method };
  }
}

async function checkUrl(url) {
  let result = await fetchOnce(url, "HEAD");
  if (result.error || result.status >= 400) {
    const getResult = await fetchOnce(url, "GET");
    if (!getResult.error || result.error) result = getResult;
  }

  if (result.error) {
    return { url, status: "NETWORK", finalUrl: "", kind: "failure", detail: result.error, method: result.method };
  }
  if (result.status >= 200 && result.status < 400) {
    return { url, status: result.status, finalUrl: result.finalUrl, kind: "ok", detail: "", method: result.method };
  }
  if ([401, 403, 429].includes(result.status)) {
    return { url, status: result.status, finalUrl: result.finalUrl, kind: "ambiguous", detail: "possible bot protection", method: result.method };
  }
  return { url, status: result.status, finalUrl: result.finalUrl, kind: "failure", detail: "", method: result.method };
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }));
  return results;
}

console.log(`checking ${links.size} external links with concurrency ${CONCURRENCY}`);
const started = Date.now();
const results = await mapLimit([...links.keys()], CONCURRENCY, checkUrl);
const rank = { failure: 0, ambiguous: 1, ok: 2 };
results.sort((a, b) => rank[a.kind] - rank[b.kind] || String(a.status).localeCompare(String(b.status)) || a.url.localeCompare(b.url));

console.log("\n| status | result | checked URL | final URL | source pages |");
console.log("|---|---|---|---|---|");
for (const result of results) {
  const sources = [...links.get(result.url)].sort().join(", ");
  const finalUrl = result.finalUrl || "-";
  const status = result.detail ? `${result.status} (${result.detail})` : String(result.status);
  console.log(`| ${status} | ${result.kind} | ${result.url} | ${finalUrl} | ${sources} |`);
}

const counts = {
  ok: results.filter(result => result.kind === "ok").length,
  ambiguous: results.filter(result => result.kind === "ambiguous").length,
  failure: results.filter(result => result.kind === "failure").length,
};
console.log(`\nsummary: ${counts.ok} ok, ${counts.ambiguous} ambiguous (401/403/429), ${counts.failure} definitive failures, ${results.length} total, ${((Date.now() - started) / 1000).toFixed(1)}s`);
console.log("note: report-only; DNS/TCP/timeout/404/5xx count as definitive failures, while 401/403/429 may be bot protection");
process.exitCode = 0;
