#!/usr/bin/env node
// Production smoke test for the deployed static site.
// Unlike scripts/smoke.mjs, this checks public HTTP behavior: deployed content
// parity, real legacy redirects, referenced build assets, 404 handling, and
// optionally cache/security headers.
//
// Usage:
//   node scripts/prod-smoke.mjs [base-url]
//   node scripts/prod-smoke.mjs https://imshane.site --strict-headers

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const baseArg = args.find((a, i) => !a.startsWith("-") && args[i - 1] !== "--base");
const baseOption = args.includes("--base") ? args[args.indexOf("--base") + 1] : null;
const BASE = (baseOption ?? baseArg ?? process.env.SITE_URL ?? "https://imshane.site").replace(/\/+$/, "");
const STRICT_HEADERS = args.includes("--strict-headers");
const TIMEOUT_MS = 15000;

const failures = [];
const warnings = [];
const successes = [];

function ok(name, detail = "") {
  successes.push(detail ? `${name} — ${detail}` : name);
}
function fail(name, detail = "") {
  failures.push(detail ? `${name} — ${detail}` : name);
}
function warn(name, detail = "") {
  warnings.push(detail ? `${name} — ${detail}` : name);
}

async function fetchPath(pathname, init = {}) {
  const url = new URL(pathname, `${BASE}/`).toString();
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
    });
    return { response, url };
  } catch (error) {
    return { error, url };
  }
}

async function expectStatus(pathname, expected, init = {}) {
  const { response, error, url } = await fetchPath(pathname, init);
  if (error) {
    fail(`${pathname} reachable`, error.message);
    return null;
  }
  if (response.status !== expected) {
    fail(`${pathname} status`, `expected ${expected}, got ${response.status} (${url})`);
    return response;
  }
  ok(`${pathname} status ${expected}`);
  return response;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }));
  return results;
}

function readBlogPosts() {
  const dir = path.join(ROOT, "src/content/blog");
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .flatMap(entry => {
      for (const file of ["index.md", "index.mdx"]) {
        const filePath = path.join(dir, entry.name, file);
        if (!fs.existsSync(filePath)) continue;
        const { data } = matter(fs.readFileSync(filePath, "utf8"));
        return [{
          slug: entry.name,
          title: String(data.title ?? ""),
          draft: Boolean(data.draft),
          date: new Date(data.date),
        }];
      }
      return [];
    })
    .filter(post => !post.draft)
    .sort((a, b) => b.date - a.date || a.slug.localeCompare(b.slug));
}

function readLegacyRedirects() {
  const csv = fs.readFileSync(path.join(ROOT, "old-url-map.csv"), "utf8");
  return csv.trim().split(/\r?\n/).slice(1).map(line => {
    const match = line.match(/^([^,]+),([^,]+),/);
    if (!match) throw new Error(`bad old-url-map.csv row: ${line}`);
    return { from: match[1], to: match[2] };
  });
}

function samePathname(location, expectedPath, requestPath) {
  try {
    const resolved = new URL(location, `${BASE}${requestPath}`);
    return resolved.pathname === expectedPath;
  } catch {
    return false;
  }
}

const posts = readBlogPosts();
if (posts.length === 0) fail("local blog inventory", "no published posts found");
const legacyRedirects = readLegacyRedirects();

console.log(`Production smoke: ${BASE}`);
console.log(`Local inventory: ${posts.length} published posts, ${legacyRedirects.length} legacy redirects`);

// 1. Core public endpoints.
const corePaths = [
  "/",
  "/blog/",
  "/projects/",
  "/about/",
  "/tags/",
  "/series/",
  "/rss.xml",
  "/rss.xsl",
  "/robots.txt",
  "/sitemap-index.xml",
  "/llms.txt",
  "/search-index.json",
];
const coreResponses = new Map();
for (const pathname of corePaths) {
  coreResponses.set(pathname, await expectStatus(pathname, 200));
}

// 2. Latest content is actually deployed.
for (const post of posts.slice(0, 3)) {
  await expectStatus(`/blog/${post.slug}/`, 200);
}

const rssResponse = coreResponses.get("/rss.xml");
if (rssResponse) {
  const rss = await rssResponse.text();
  const itemCount = (rss.match(/<item>/g) ?? []).length;
  if (itemCount === posts.length) ok("RSS item count matches local inventory", String(itemCount));
  else fail("RSS item count matches local inventory", `live ${itemCount}, local ${posts.length}`);
  const latest = posts[0];
  if (latest && !rss.includes(`/blog/${latest.slug}/`)) fail("RSS contains latest post", latest.slug);
  else if (latest) ok("RSS contains latest post", latest.slug);
}

const sitemapIndex = coreResponses.get("/sitemap-index.xml");
if (sitemapIndex) {
  const indexXml = await sitemapIndex.text();
  const sitemapPath = (indexXml.match(/<loc>https?:\/\/[^<]+?\/(sitemap-\d+\.xml)<\/loc>/) ?? [])[1] ?? "sitemap-0.xml";
  const sitemapResponse = await expectStatus(`/${sitemapPath}`, 200);
  if (sitemapResponse) {
    const xml = await sitemapResponse.text();
    const urlCount = (xml.match(/<loc>/g) ?? []).length;
    const distSitemap = path.join(ROOT, "dist", sitemapPath);
    if (fs.existsSync(distSitemap)) {
      const expectedCount = (fs.readFileSync(distSitemap, "utf8").match(/<loc>/g) ?? []).length;
      if (urlCount === expectedCount) ok("sitemap URL count matches local build", String(urlCount));
      else fail("sitemap URL count matches local build", `live ${urlCount}, local build ${expectedCount}`);
    } else {
      warn("sitemap URL count not compared", "dist build output is absent");
    }
    const latest = posts[0];
    if (latest && !xml.includes(`/blog/${latest.slug}/`)) fail("sitemap contains latest post", latest.slug);
    else if (latest) ok("sitemap contains latest post", latest.slug);
  }
}

// 3. Legacy URLs must be real HTTP redirects in production, not meta-refresh pages.
const legacyFailures = [];
let legacyPassed = 0;
await mapLimit(legacyRedirects, 6, async ({ from, to }) => {
  const { response, error } = await fetchPath(from, { redirect: "manual" });
  if (error) {
    legacyFailures.push(`${from}: ${error.message}`);
    return;
  }
  if (![301, 308].includes(response.status)) {
    legacyFailures.push(`${from}: expected 301/308, got ${response.status}`);
    return;
  }
  const location = response.headers.get("location") ?? "";
  if (!samePathname(location, to, from)) {
    legacyFailures.push(`${from}: Location ${location || "(missing)"} does not resolve to ${to}`);
    return;
  }
  legacyPassed++;
});
if (legacyFailures.length === 0) {
  ok("legacy redirects are real HTTP redirects", `${legacyPassed}/${legacyRedirects.length}`);
} else {
  fail("legacy redirects are real HTTP redirects", `${legacyPassed}/${legacyRedirects.length} passed`);
  for (const detail of legacyFailures.sort().slice(0, 10)) fail("legacy redirect detail", detail);
  if (legacyFailures.length > 10) fail("legacy redirect detail", `… ${legacyFailures.length - 10} more`);
}

// 4. Referenced immutable build assets exist on the same deployment as the HTML.
const home = coreResponses.get("/");
if (home) {
  const html = await home.text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/(?:_astro|fonts)\/[^"]+)"/g)].map(match => match[1]))]
    .filter(asset => asset.startsWith("/_astro/") || asset === "/fonts/fonts.css");
  const assetFailures = [];
  let assetsPassed = 0;
  await mapLimit(assets, 6, async asset => {
    const { response, error } = await fetchPath(asset);
    if (error) assetFailures.push(`${asset}: ${error.message}`);
    else if (response.status !== 200) assetFailures.push(`${asset}: expected 200, got ${response.status}`);
    else assetsPassed++;
  });
  if (assetFailures.length === 0) ok("referenced build assets", `${assetsPassed}/${assets.length}`);
  else {
    fail("referenced build assets", `${assetsPassed}/${assets.length} passed`);
    for (const detail of assetFailures.sort().slice(0, 10)) fail("asset detail", detail);
  }

  const { response: fontsCssResponse, error: fontsCssError } = await fetchPath("/fonts/fonts.css");
  if (fontsCssError) {
    fail("fonts.css", fontsCssError.message);
  } else if (fontsCssResponse.status !== 200) {
    fail("fonts.css", `expected 200, got ${fontsCssResponse.status}`);
  } else {
    const fontCss = await fontsCssResponse.text();
    const fontUrls = [...new Set([...fontCss.matchAll(/url\("([^"]+\?v=[^"]+)"\)/g)].map(match => match[1]))];
    const fontFailures = [];
    let fontsPassed = 0;
    await mapLimit(fontUrls, 5, async fontUrl => {
      const { response, error } = await fetchPath(fontUrl);
      if (error) fontFailures.push(`${fontUrl}: ${error.message}`);
      else if (response.status !== 200) fontFailures.push(`${fontUrl}: expected 200, got ${response.status}`);
      else fontsPassed++;
    });
    if (fontFailures.length === 0) ok("referenced font subsets", `${fontsPassed}/${fontUrls.length}`);
    else {
      fail("referenced font subsets", `${fontsPassed}/${fontUrls.length} passed`);
      for (const detail of fontFailures.sort().slice(0, 5)) fail("font detail", detail);
    }
  }

  const localCspPath = path.join(ROOT, "deploy/csp-header.txt");
  const expectedCsp = fs.existsSync(localCspPath)
    ? fs.readFileSync(localCspPath, "utf8").trim().replace(/\s+/g, " ")
    : null;
  const liveCsp = (home.headers.get("content-security-policy") ?? "").trim().replace(/\s+/g, " ");

  if (expectedCsp && liveCsp) {
    if (liveCsp === expectedCsp) {
      ok("CSP header matches local deploy/csp-header.txt");
    } else if (STRICT_HEADERS) {
      fail("CSP header matches local deploy/csp-header.txt", "live CSP differs from local deploy/csp-header.txt; merge deploy/imshane.caddy.example and reload Caddy");
    } else {
      warn("CSP header drift", "live CSP differs from local deploy/csp-header.txt; remember to merge deploy/imshane.caddy.example and reload Caddy");
    }
  } else if (expectedCsp && !liveCsp && !STRICT_HEADERS) {
    warn("CSP header missing on live host", "merge deploy/imshane.caddy.example and reload Caddy");
  }

  if (STRICT_HEADERS) {
    const homeHeaders = home.headers;
    const hsts = homeHeaders.get("strict-transport-security") ?? "";
    if (/max-age=\d+/i.test(hsts)) ok("HSTS header");
    else fail("HSTS header", "missing or invalid Strict-Transport-Security");
    if ((homeHeaders.get("x-content-type-options") ?? "").toLowerCase() === "nosniff") ok("X-Content-Type-Options header");
    else fail("X-Content-Type-Options header", "missing nosniff");
    if (homeHeaders.get("referrer-policy")) ok("Referrer-Policy header");
    else fail("Referrer-Policy header", "missing");
    const csp = liveCsp.toLowerCase();
    if (csp.includes("default-src") && csp.includes("script-src")) ok("Content-Security-Policy header");
    else fail("Content-Security-Policy header", "missing default-src or script-src");

    const immutableAsset = assets.find(asset => asset.startsWith("/_astro/"));
    if (immutableAsset) {
      const { response: assetResponse } = await fetchPath(immutableAsset);
      const cacheControl = assetResponse?.headers.get("cache-control") ?? "";
      if (/immutable/i.test(cacheControl) && /max-age=(?:31536000|31556952)/i.test(cacheControl)) {
        ok("immutable asset cache header", immutableAsset);
      } else {
        fail("immutable asset cache header", `${immutableAsset}: ${cacheControl || "missing Cache-Control"}`);
      }
    }
  }
}

// 5. Missing routes must be real 404 responses.
await expectStatus("/__prod-smoke-not-found__/", 404);

// 6. For the canonical production domain, www should redirect to apex.
if (new URL(BASE).hostname === "imshane.site") {
  const wwwBase = BASE.replace("://imshane.site", "://www.imshane.site");
  try {
    const wwwResponse = await fetch(`${wwwBase}/`, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const location = wwwResponse.headers.get("location") ?? "";
    if ([301, 308].includes(wwwResponse.status) && new URL(location, `${wwwBase}/`).hostname === "imshane.site") {
      ok("www redirects to apex", `${wwwResponse.status} ${location}`);
    } else {
      fail("www redirects to apex", `got ${wwwResponse.status} ${location || "(no Location)"}`);
    }
  } catch (wwwError) {
    fail("www redirects to apex", wwwError.message);
  }
}

console.log("\n== PASS ==");
for (const item of successes) console.log(`PASS  ${item}`);
if (warnings.length) {
  console.log("\n== WARNINGS ==");
  for (const item of warnings) console.log(`WARN  ${item}`);
}
if (failures.length) {
  console.log("\n== FAILURES ==");
  for (const item of failures) console.log(`FAIL  ${item}`);
}
console.log(`\nsummary: ${successes.length} passed, ${warnings.length} warnings, ${failures.length} failures`);
process.exitCode = failures.length ? 1 : 0;
