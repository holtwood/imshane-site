import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { sortBlogPostsDesc, sortProjects } from "@lib/content";

type SearchEntry = {
  type: "blog" | "project";
  title: string;
  description: string;
  url: string;
  date: string;
  tags: string[];
  series?: string;
  headings: string[];
};

function extractHeadings(body: string): string[] {
  const withoutFences = body.replace(/^```[\s\S]*?^```/gm, "");
  const headings: string[] = [];
  for (const match of withoutFences.matchAll(/^#{2,3}\s+(.+)$/gm)) {
    const clean = match[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[`*_~]/g, "")
      .trim();
    if (clean) headings.push(clean);
  }
  return headings;
}

export const GET: APIRoute = async () => {
  const posts = sortBlogPostsDesc(
    (await getCollection("blog")).filter(post => !post.data.draft),
  );
  const projects = sortProjects(
    (await getCollection("projects")).filter(project => !project.data.draft),
  );

  const items: SearchEntry[] = [
    ...posts.map((post): SearchEntry => ({
      type: "blog",
      title: post.data.title,
      description: post.data.description,
      url: `/blog/${post.id}/`,
      date: post.data.date.toISOString().slice(0, 10),
      tags: post.data.tags ?? [],
      ...(post.data.series?.trim() ? { series: post.data.series.trim() } : {}),
      headings: extractHeadings(post.body ?? ""),
    })),
    ...projects.map((project): SearchEntry => ({
      type: "project",
      title: project.data.title,
      description: project.data.description,
      url: `/projects/${project.id}/`,
      date: project.data.date.toISOString().slice(0, 10),
      tags: project.data.tags ?? [],
      headings: extractHeadings(project.body ?? ""),
    })),
  ];

  return new Response(JSON.stringify(items), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
};
