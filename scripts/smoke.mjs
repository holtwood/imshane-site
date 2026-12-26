// Phase 8 Playwright smoke：console.error / pageerror / 本地请求失败 = 0
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".xml": "application/xml", ".txt": "text/plain", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const CSP = readFileSync(path.resolve(DIST, "../deploy/csp-header.txt"), "utf8").trim();

const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(DIST, p);
  if (p.endsWith("/")) f = path.join(f, "index.html");
  else if (!existsSync(f) && existsSync(f + ".html")) f += ".html";
  else if (!existsSync(f) && existsSync(path.join(f, "index.html"))) f = path.join(f, "index.html");
  try {
    const data = await readFile(f);
    res.writeHead(200, {
      "content-type": MIME[path.extname(f)] || "application/octet-stream",
      "content-security-policy": CSP,
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-security-policy": CSP });
    res.end("nf");
  }
});

await new Promise(r => server.listen(0, r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const pages = ["/", "/blog/", "/blog/my-first-blog/", "/tags/", "/tags/go/", "/series/", "/series/比赛复盘/", "/projects/", "/projects/cuflash/", "/about/", "/404"];
// a long post with code blocks and a TOC, plus a cover-image post and a legacy meta-refresh page
pages.push("/blog/knowledge-points-interviews/", "/blog/code-optimize-1-simd/", "/blog/flagos-s2-retrospective/", "/post/2016/07/01/my-first-blog/");

const browser = await chromium.launch();
// 用 reduced-motion 让入场动画立即完成，axe 测量的对比度是终态而不是淡入中间态。
const ctx = await browser.newContext({ reducedMotion: "reduce" });
let consoleErr = 0, pageErr = 0, reqFail = 0;
const axeViolations = [];
for (const p of pages) {
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") { consoleErr++; console.log(`  console.error @${p}: ${m.text().slice(0, 120)}`); } });
  page.on("pageerror", e => { pageErr++; console.log(`  pageerror @${p}: ${e.message.slice(0, 120)}`); });
  page.on("requestfailed", r => { if (r.url().startsWith(base)) { reqFail++; console.log(`  reqfail @${p}: ${r.url().slice(0, 120)}`); } });
  page.on("response", r => { if (r.status() >= 400 && r.url().startsWith(base)) { reqFail++; console.log(`  http${r.status()} @${p}: ${r.url().slice(0, 120)}`); } });
  const resp = await page.goto(base + p, { waitUntil: "networkidle" });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  axeViolations.push(...axe.violations.map(v => ({ page: p, ...v })));
  console.log(`${p}  ${resp.status()}  axe=${axe.violations.length}`);
  await page.close();
}
// A missing route must return the real 404 status, not a 200 HTML page.
const missingPage = await ctx.newPage();
const missingResp = await missingPage.goto(base + "/definitely-not-found", { waitUntil: "networkidle" });
if (missingResp.status() !== 404) {
  console.log(`  expected 404, got ${missingResp.status()} for /definitely-not-found`);
  process.exitCode = 1;
}
await missingPage.close();

// The meta-refresh fallback must still point at the canonical new URL.
const legacyResp = await ctx.request.get(base + "/post/2016/07/01/my-first-blog/");
const legacyHtml = await legacyResp.text();
if (legacyResp.status() !== 200 || !legacyHtml.includes("http-equiv=\"refresh\"") || !legacyHtml.includes("/blog/my-first-blog/")) {
  console.log(`  legacy redirect fallback failed: status=${legacyResp.status()}`);
  process.exitCode = 1;
}
await browser.close();
server.close();
if (axeViolations.length) {
  console.log("\n== axe violations (wcag2a/aa) ==");
  for (const v of axeViolations) {
    console.log(`  [${v.impact}] ${v.id} @${v.page}: ${v.nodes.length} node(s) — ${v.help.slice(0, 90)}`);
    for (const node of v.nodes.slice(0, 2)) console.log(`    ${node.target.join(" ").slice(0, 120)}`);
  }
}
console.log(`\nconsole.error=${consoleErr} pageerror=${pageErr} failedLocalReq=${reqFail} axeViolations=${axeViolations.length}`);
process.exit((consoleErr + pageErr + reqFail + axeViolations.length === 0 && process.exitCode !== 1) ? 0 : 1);
