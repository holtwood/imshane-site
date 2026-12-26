import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import Slugger from "github-slugger";
import { visit } from "unist-util-visit";

function toIsoDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function loadBlogLastmod() {
  const blogDir = fileURLToPath(new URL("./src/content/blog/", import.meta.url));
  const result = new Map();
  for (const entry of fs.readdirSync(blogDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const filename of ["index.md", "index.mdx"]) {
      const filePath = path.join(blogDir, entry.name, filename);
      if (!fs.existsSync(filePath)) continue;
      const { data } = matter(fs.readFileSync(filePath, "utf8"));
      if (data.draft) break;
      const lastmod = toIsoDate(data.updatedDate ?? data.date);
      if (lastmod) result.set(`/blog/${entry.name}/`, lastmod);
      break;
    }
  }
  return result;
}

// @astrojs/markdown-remark 7 dropped the single-trailing-"-" strip that
// v6 applied to github-slugger output (e.g. "区分string与char *" used to
// yield "#区分string与char"). Its rehypeHeadingIds keeps a pre-existing id,
// so set one here only when the computed slug would end in "-".
function rehypeStripTrailingSlugDash() {
  const rawNodeTypes = new Set(["text", "raw", "mdxTextExpression"]);
  return (tree) => {
    const slugger = new Slugger();
    visit(tree, "element", (node) => {
      if (!/^h[1-6]$/.test(node.tagName)) return;
      if (typeof node.properties?.id === "string") return;
      let text = "";
      visit(node, (child) => {
        if (child.type === "raw" && /^\n?<.*>\n?$/.test(child.value)) return;
        if (rawNodeTypes.has(child.type) && "value" in child) text += child.value;
      });
      const slug = slugger.slug(text);
      if (slug.endsWith("-")) {
        node.properties = { ...node.properties, id: slug.slice(0, -1) };
      }
    });
  };
}

const blogLastmod = loadBlogLastmod();

function loadLegacyRedirects() {
  const csv = fs.readFileSync(new URL("./old-url-map.csv", import.meta.url), "utf8");
  const rows = csv.trim().split(/\r?\n/).slice(1);
  return Object.fromEntries(
    rows.map((line) => {
      const match = line.match(/^([^,]+),([^,]+),/);
      if (!match) throw new Error(`bad old-url-map.csv row: ${line}`);
      const [, from, to] = match;
      return [from, { destination: to, status: 301 }];
    }),
  );
}

export default defineConfig({
  site: "https://imshane.site",
  trailingSlash: "always",
  compressHTML: true,
  vite: {
    build: {
      cssMinify: "esbuild",
    },
  },
  markdown: {
    processor: unified({
      rehypePlugins: [rehypeStripTrailingSlugDash],
    }),
  },
  redirects: loadLegacyRedirects(),
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !new URL(page).pathname.startsWith("/post/"),
      serialize: (item) => {
        const lastmod = blogLastmod.get(new URL(item.url).pathname);
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
  ],
});
