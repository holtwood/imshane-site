// Phase 8+ Playwright smoke：console.error / pageerror / 本地请求失败 / axe(亮+暗) / 移动端溢出 / 交互回归
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".xml": "application/xml; charset=utf-8",
  ".xsl": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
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

const pages = [
  "/",
  "/blog/",
  "/blog/my-first-blog/",
  "/tags/",
  "/tags/go/",
  "/series/",
  "/series/比赛复盘/",
  "/projects/",
  "/projects/cuflash/",
  "/projects/arena/",
  "/about/",
  "/404",
  // long post with code blocks + TOC, SIMD post, cover + tables + charts + code posts, legacy redirect
  "/blog/knowledge-points-interviews/",
  "/blog/code-optimize-1-simd/",
  "/blog/flagos-s2-retrospective/",
  "/blog/ascendc-flashattention-data-movement-retrospective/",
  "/blog/litellm-adapter-loss/",
  "/post/2016/07/01/my-first-blog/",
];

const darkAxePages = [
  "/",
  "/blog/",
  "/blog/ascendc-flashattention-data-movement-retrospective/",
  "/blog/litellm-adapter-loss/",
  "/projects/",
  "/projects/arena/",
  "/tags/",
  "/series/",
];

const mobileOverflowPages = [
  "/",
  "/blog/",
  "/blog/ascendc-flashattention-data-movement-retrospective/",
  "/blog/flagos-s2-retrospective/",
  "/blog/litellm-adapter-loss/",
  "/projects/arena/",
];

const browser = await chromium.launch();
let consoleErr = 0, pageErr = 0, reqFail = 0, functionalErr = 0;
const axeViolations = [];

function attachListeners(page, label) {
  page.on("console", m => {
    if (m.type() === "error") {
      consoleErr++;
      console.log(`  console.error @${label}: ${m.text().slice(0, 140)}`);
    }
  });
  page.on("pageerror", e => {
    pageErr++;
    console.log(`  pageerror @${label}: ${e.message.slice(0, 140)}`);
  });
  page.on("requestfailed", r => {
    if (r.url().startsWith(base)) {
      reqFail++;
      console.log(`  reqfail @${label}: ${r.url().slice(0, 140)}`);
    }
  });
  page.on("response", r => {
    if (r.status() >= 400 && r.url().startsWith(base)) {
      reqFail++;
      console.log(`  http${r.status()} @${label}: ${r.url().slice(0, 140)}`);
    }
  });
}

async function createContext(options = {}) {
  const ctx = await browser.newContext({ reducedMotion: "reduce", ...options });
  // Stub self-hosted analytics in local/CI smoke so tests stay deterministic offline
  // and never pollute live GoatCounter stats while still checking CSP allowlists.
  await ctx.route("https://stats.imshane.site/**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "" }),
  );
  return ctx;
}

// 1. Light mode desktop crawl + WCAG 2.1 AA axe audit
const lightCtx = await createContext();
for (const p of pages) {
  const page = await lightCtx.newPage();
  attachListeners(page, p);
  const resp = await page.goto(base + p, { waitUntil: "networkidle" });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  axeViolations.push(...axe.violations.map(v => ({ page: p, ...v })));
  console.log(`${p}  ${resp.status()}  axe=${axe.violations.length}`);
  await page.close();
}

// 2. Dark mode WCAG 2.1 AA axe audit (wide viewport so sticky TOC is also audited)
const darkCtx = await createContext({ colorScheme: "dark", viewport: { width: 1440, height: 900 } });
for (const p of darkAxePages) {
  const page = await darkCtx.newPage();
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  attachListeners(page, `dark:${p}`);
  const resp = await page.goto(base + p, { waitUntil: "networkidle" });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  axeViolations.push(...axe.violations.map(v => ({ page: `dark:${p}`, ...v })));
  console.log(`dark:${p}  ${resp.status()}  axe=${axe.violations.length}`);
  await page.close();
}
await darkCtx.close();

// 3. Mobile viewport horizontal overflow check (375x812)
const mobileCtx = await createContext({ viewport: { width: 375, height: 812 } });
for (const p of mobileOverflowPages) {
  const page = await mobileCtx.newPage();
  attachListeners(page, `mobile:${p}`);
  await page.goto(base + p, { waitUntil: "networkidle" });
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (metrics.scrollWidth > metrics.innerWidth) {
    functionalErr++;
    console.log(`  mobile overflow @${p}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`);
  } else {
    console.log(`mobile:${p}  overflow=0 (${metrics.scrollWidth}/${metrics.innerWidth})`);
  }
  await page.close();
}
await mobileCtx.close();

// 4. Interactive checks: wide desktop sticky TOC, table wrap, heading anchors, code copy, image lightbox, site search
{
  const wideCtx = await createContext({ viewport: { width: 1440, height: 900 } });
  const page = await wideCtx.newPage();
  attachListeners(page, "interactive:wide-toc");
  await page.goto(base + "/blog/ascendc-flashattention-data-movement-retrospective/", { waitUntil: "networkidle" });

  const tocLayout = await page.evaluate(() => {
    const toc = document.querySelector(".toc-sidebar");
    const article = document.querySelector("article");
    if (!toc || !article) return null;
    const tocRect = toc.getBoundingClientRect();
    const articleRect = article.getBoundingClientRect();
    const activeCount = toc.querySelectorAll("[data-toc-link][data-active='true']").length;
    return {
      visible: tocRect.width > 0 && tocRect.height > 0,
      nonOverlapping: tocRect.left > articleRect.right,
      activeCount,
    };
  });
  if (!tocLayout || !tocLayout.visible || !tocLayout.nonOverlapping || tocLayout.activeCount !== 1) {
    functionalErr++;
    console.log(`  sticky TOC check failed: ${JSON.stringify(tocLayout)}`);
  }
  const wideAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  axeViolations.push(...wideAxe.violations.map(v => ({ page: "wide:toc", ...v })));
  await page.close();
  await wideCtx.close();
}

{
  const page = await lightCtx.newPage();
  attachListeners(page, "interactive:article");
  await page.goto(base + "/blog/ascendc-flashattention-data-movement-retrospective/", { waitUntil: "networkidle" });

  const tableWrapCount = await page.locator("article .table-wrap table").count();
  if (tableWrapCount === 0) {
    functionalErr++;
    console.log("  expected .table-wrap around article tables");
  }

  const headingAnchorCount = await page.locator("article h2 .heading-anchor").count();
  if (headingAnchorCount === 0) {
    functionalErr++;
    console.log("  expected .heading-anchor on article h2 headings");
  }

  const copyBtn = page.locator(".code-copy-btn").first();
  if ((await copyBtn.count()) === 0) {
    functionalErr++;
    console.log("  expected .code-copy-btn on code blocks");
  } else {
    await copyBtn.click();
    try {
      await page.locator(".code-copy-btn", { hasText: /已复制|复制失败/ }).first().waitFor({ timeout: 3000 });
    } catch {
      const text = (await copyBtn.textContent())?.trim();
      functionalErr++;
      console.log(`  unexpected copy button state: ${text}`);
    }
  }

  const lightboxTrigger = page.locator("article .lightbox-trigger").first();
  if ((await lightboxTrigger.count()) === 0) {
    functionalErr++;
    console.log("  expected .lightbox-trigger around article images");
  } else {
    await lightboxTrigger.click();
    const isOpen = await page.locator("#image-lightbox[open]").count();
    if (isOpen !== 1) {
      functionalErr++;
      console.log("  expected #image-lightbox dialog to open on click");
    } else {
      const lightboxAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      axeViolations.push(...lightboxAxe.violations.map(v => ({ page: "dialog:lightbox", ...v })));
      await page.keyboard.press("Escape");
      const stillOpen = await page.locator("#image-lightbox[open]").count();
      if (stillOpen !== 0) {
        functionalErr++;
        console.log("  expected #image-lightbox dialog to close on Escape");
      }
    }
  }
  await page.close();
}

{
  const page = await lightCtx.newPage();
  attachListeners(page, "interactive:search");
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.locator("#site-search-button").click();
  await page.locator("#site-search[open]").waitFor({ state: "visible" });
  await page.locator("#site-search .search-input").fill("FlashAttention");
  await page.locator("#site-search .search-item").first().waitFor({ state: "visible" });
  const resultHrefs = await page.locator("#site-search .search-item").evaluateAll(
    nodes => nodes.map(node => node.getAttribute("href")),
  );
  if (!resultHrefs.includes("/blog/ascendc-flashattention-data-movement-retrospective/")) {
    functionalErr++;
    console.log(`  search missing expected FlashAttention post: ${JSON.stringify(resultHrefs)}`);
  }
  const searchAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  axeViolations.push(...searchAxe.violations.map(v => ({ page: "dialog:search", ...v })));
  await page.keyboard.press("Escape");
  if ((await page.locator("#site-search[open]").count()) !== 0) {
    functionalErr++;
    console.log("  expected #site-search dialog to close on Escape");
  }
  await page.close();
}

{
  const page = await lightCtx.newPage();
  attachListeners(page, "interactive:404-search");
  await page.goto(base + "/404", { waitUntil: "networkidle" });
  await page.locator("main [data-search-button]").click();
  await page.locator("#site-search[open]").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  if ((await page.locator("#site-search[open]").count()) !== 0) {
    functionalErr++;
    console.log("  expected #site-search opened from /404 to close on Escape");
  }
  await page.close();
}

// 5. Missing route must return 404, static machine endpoints return 200, legacy meta-refresh works
const missingPage = await lightCtx.newPage();
const missingResp = await missingPage.goto(base + "/definitely-not-found", { waitUntil: "networkidle" });
if (missingResp.status() !== 404) {
  functionalErr++;
  console.log(`  expected 404, got ${missingResp.status()} for /definitely-not-found`);
}
await missingPage.close();

for (const endpoint of ["/llms.txt", "/search-index.json", "/rss.xsl"]) {
  const resp = await lightCtx.request.get(base + endpoint);
  if (resp.status() !== 200) {
    functionalErr++;
    console.log(`  expected 200 for ${endpoint}, got ${resp.status()}`);
  }
}

const legacyResp = await lightCtx.request.get(base + "/post/2016/07/01/my-first-blog/");
const legacyHtml = await legacyResp.text();
if (legacyResp.status() !== 200 || !legacyHtml.includes("http-equiv=\"refresh\"") || !legacyHtml.includes("/blog/my-first-blog/")) {
  functionalErr++;
  console.log(`  legacy redirect fallback failed: status=${legacyResp.status()}`);
}

await lightCtx.close();
await browser.close();
server.close();

if (axeViolations.length) {
  console.log("\n== axe violations (wcag2a/aa) ==");
  for (const v of axeViolations) {
    console.log(`  [${v.impact}] ${v.id} @${v.page}: ${v.nodes.length} node(s) — ${v.help.slice(0, 90)}`);
    for (const node of v.nodes.slice(0, 2)) console.log(`    ${node.target.join(" ").slice(0, 120)}`);
  }
}
console.log(`\nconsole.error=${consoleErr} pageerror=${pageErr} failedLocalReq=${reqFail} functionalErr=${functionalErr} axeViolations=${axeViolations.length}`);
process.exit((consoleErr + pageErr + reqFail + functionalErr + axeViolations.length === 0) ? 0 : 1);
