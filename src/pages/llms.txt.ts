import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { sortBlogPostsDesc, sortProjects } from "@lib/content";
import { SITE, HOME, ABOUT } from "@consts";

export const GET: APIRoute = async (context) => {
  const site = context.site ?? new URL("https://imshane.site");
  const abs = (pathname: string) => new URL(pathname, site).toString();

  const posts = sortBlogPostsDesc(
    (await getCollection("blog")).filter(post => !post.data.draft),
  );
  const featuredPosts = posts.filter(post => post.data.featured);
  const projects = sortProjects(
    (await getCollection("projects")).filter(project => !project.data.draft),
  );

  const seriesCounts = new Map<string, number>();
  for (const post of posts) {
    const series = post.data.series?.trim();
    if (series) seriesCounts.set(series, (seriesCounts.get(series) ?? 0) + 1);
  }
  const seriesEntries = [...seriesCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

  const lines: string[] = [
    `# ${SITE.SEO_NAME}`,
    "",
    `> ${HOME.DESCRIPTION} ${ABOUT.DESCRIPTION}`,
    "",
    "## Core Pages",
    "",
    `- [Home](${abs("/")}): 主页概览`,
    `- [Blog](${abs("/blog/")}): 全部技术文章与复盘（${posts.length} 篇）`,
    `- [Projects](${abs("/projects/")}): AI Infra / HPC 系统项目与赛事归档（${projects.length} 个）`,
    `- [Series](${abs("/series/")}): 专题系列索引`,
    `- [Tags](${abs("/tags/")}): 标签索引`,
    `- [About](${abs("/about/")}): 个人介绍与工作经历`,
    `- [RSS](${abs("/rss.xml")}): 订阅源`,
    "",
  ];

  if (featuredPosts.length > 0) {
    lines.push("## Featured Writing", "");
    for (const post of featuredPosts) {
      lines.push(
        `- [${post.data.title}](${abs(`/blog/${post.id}/`)}) (${post.data.date.toISOString().slice(0, 10)}): ${post.data.description}`,
      );
    }
    lines.push("");
  }

  lines.push("## Projects", "");
  for (const project of projects) {
    const repo = project.data.repoURL ? ` · Repo: ${project.data.repoURL}` : "";
    lines.push(
      `- [${project.data.title}](${abs(`/projects/${project.id}/`)}): ${project.data.description}${repo}`,
    );
  }
  lines.push("");

  if (seriesEntries.length > 0) {
    lines.push("## Series", "");
    for (const [name, count] of seriesEntries) {
      lines.push(`- [${name}](${abs(`/series/${encodeURIComponent(name)}/`)}): ${count} 篇文章`);
    }
    lines.push("");
  }

  lines.push("## All Blog Posts", "");
  for (const post of posts) {
    lines.push(
      `- [${post.data.title}](${abs(`/blog/${post.id}/`)}) (${post.data.date.toISOString().slice(0, 10)}): ${post.data.description}`,
    );
  }
  lines.push("");

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
