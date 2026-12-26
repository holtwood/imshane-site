import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { unified } from "@astrojs/markdown-remark";
import Slugger from "github-slugger";
import { visit } from "unist-util-visit";

function toIsoDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function loadBlogMetadata() {
  const blogDir = fileURLToPath(new URL("./src/content/blog/", import.meta.url));
  const lastmodByPath = new Map();
  const tagCounts = new Map();
  for (const entry of fs.readdirSync(blogDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const filename of ["index.md", "index.mdx"]) {
      const filePath = path.join(blogDir, entry.name, filename);
      if (!fs.existsSync(filePath)) continue;
      const { data } = matter(fs.readFileSync(filePath, "utf8"));
      if (data.draft) break;
      const lastmod = toIsoDate(data.updatedDate ?? data.date);
      if (lastmod) lastmodByPath.set(`/blog/${entry.name}/`, lastmod);
      for (const tag of data.tags ?? []) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      break;
    }
  }
  const singlePostTags = new Set(
    [...tagCounts.entries()].filter(([, count]) => count === 1).map(([tag]) => tag),
  );
  return { lastmodByPath, singlePostTags };
}

// @astrojs/markdown-remark 7 dropped the single-trailing-"-" strip that
// v6 applied to github-slugger output (e.g. "区分string与char *" used to
// yield "#区分string与char"). Preserve the existing ids and append a
// zero-text anchor link on h2-h4 so Astro's heading collector keeps clean TOC labels.
function rehypeHeadingIdsAndAnchors() {
  const rawNodeTypes = new Set(["text", "raw", "mdxTextExpression"]);
  return (tree) => {
    const slugger = new Slugger();
    visit(tree, "element", (node) => {
      if (!/^h[1-6]$/.test(node.tagName)) return;
      let text = "";
      visit(node, (child) => {
        if (child.type === "raw" && /^\n?<.*>\n?$/.test(child.value)) return;
        if (rawNodeTypes.has(child.type) && "value" in child) text += child.value;
      });
      let id = typeof node.properties?.id === "string" ? node.properties.id : "";
      if (!id) {
        const slug = slugger.slug(text);
        id = slug.endsWith("-") ? slug.slice(0, -1) : slug;
        if (id) node.properties = { ...node.properties, id };
      }
      if (id && /^h[2-4]$/.test(node.tagName)) {
        const hasAnchor = Array.isArray(node.children) && node.children.some(
          (child) => child.type === "element" && child.tagName === "a" &&
            Array.isArray(child.properties?.className) && child.properties.className.includes("heading-anchor"),
        );
        if (!hasAnchor) {
          const label = text.trim() || id;
          node.children = [
            ...(node.children ?? []),
            {
              type: "element",
              tagName: "a",
              properties: {
                href: `#${id}`,
                className: ["heading-anchor"],
                ariaLabel: `链接到「${label}」`,
              },
              children: [],
            },
          ];
        }
      }
    });
  };
}

function rehypeWrapTables() {
  return (tree) => {
    visit(tree, "element", (node, index, parent) => {
      if (node.tagName !== "table" || !parent || typeof index !== "number") return;
      if (
        parent.type === "element" &&
        parent.tagName === "div" &&
        Array.isArray(parent.properties?.className) &&
        parent.properties.className.includes("table-wrap")
      ) {
        return;
      }
      parent.children[index] = {
        type: "element",
        tagName: "div",
        properties: {
          className: ["table-wrap"],
          tabIndex: 0,
        },
        children: [node],
      };
    });
  };
}

const { lastmodByPath: blogLastmod, singlePostTags } = loadBlogMetadata();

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
    plugins: [tailwindcss()],
    build: {
      cssMinify: "esbuild",
    },
  },
  markdown: {
    shikiConfig: {
      themes: {
        light: "github-light-default",
        dark: "github-dark-default",
      },
      defaultColor: false,
    },
    processor: unified({
      rehypePlugins: [rehypeHeadingIdsAndAnchors, rehypeWrapTables],
    }),
  },
  redirects: loadLegacyRedirects(),
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname;
        if (pathname.startsWith("/post/")) return false;
        if (pathname.startsWith("/tags/") && pathname !== "/tags/") {
          const tag = decodeURIComponent(pathname.slice("/tags/".length).replace(/\/$/, ""));
          if (singlePostTags.has(tag)) return false;
        }
        return true;
      },
      serialize: (item) => {
        const lastmod = blogLastmod.get(new URL(item.url).pathname);
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
  ],
});
