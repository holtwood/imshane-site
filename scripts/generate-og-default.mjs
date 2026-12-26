#!/usr/bin/env node
// Regenerate public/og-default.png. The PNG is committed, so this script only
// needs to run when the social-card design changes. Best results require the
// site fonts (Code New Roman and Resource Han Rounded CN) to be installed;
// fontconfig-compatible fallbacks are used when available.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public/og-default.png");

function fontconfigMatch(family) {
  try {
    return execFileSync("fc-match", ["--format=%{family}", family], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

for (const family of ["Code New Roman", "Resource Han Rounded CN"]) {
  const matched = fontconfigMatch(family);
  if (matched && !matched.includes(family)) {
    console.warn(`WARN: fontconfig matched "${family}" to "${matched}"; social card typography may differ`);
  } else if (!matched) {
    console.warn(`WARN: cannot verify font availability for "${family}" (fc-match unavailable)`);
  }
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#f5f5f4"/>
  <rect x="72" y="72" width="1056" height="486" rx="28" fill="none" stroke="#d6d3d1" stroke-width="2"/>
  <text x="112" y="300"
        font-family="Code New Roman, Georgia, serif"
        font-size="112" font-weight="700" letter-spacing="-2"
        fill="#1c1917">Shane.</text>
  <text x="116" y="382"
        font-family="Resource Han Rounded CN, WenQuanYi Zen Hei, Noto Sans CJK SC, sans-serif"
        font-size="42"
        fill="#57534e">简说笔记 · imshane.site</text>
  <line x1="116" y1="438" x2="220" y2="438" stroke="#1c1917" stroke-width="6"/>
</svg>`;

const tmp = `${OUT}.tmp`;
await sharp(Buffer.from(svg), { density: 72 })
  .resize(1200, 630)
  .png({ compressionLevel: 9, palette: true })
  .toFile(tmp);
fs.renameSync(tmp, OUT);
console.log(`wrote ${path.relative(ROOT, OUT)} (${fs.statSync(OUT).size} bytes)`);
