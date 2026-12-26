import type { CollectionEntry } from "astro:content";

export function sortBlogPostsDesc(
  posts: CollectionEntry<"blog">[],
): CollectionEntry<"blog">[] {
  return [...posts].sort(
    (a, b) =>
      b.data.date.valueOf() - a.data.date.valueOf() ||
      a.id.localeCompare(b.id),
  );
}

export function sortProjects(
  projects: CollectionEntry<"projects">[],
): CollectionEntry<"projects">[] {
  return [...projects].sort(
    (a, b) =>
      (a.data.order ?? 99) - (b.data.order ?? 99) ||
      a.id.localeCompare(b.id),
  );
}

export function getRelatedPosts(
  current: CollectionEntry<"blog">,
  allPosts: CollectionEntry<"blog">[],
  excludeIds: ReadonlySet<string> = new Set(),
  limit = 3,
): CollectionEntry<"blog">[] {
  const currentTags = new Set(current.data.tags ?? []);
  const currentProjects = new Set(current.data.projects ?? []);
  const currentSeries = current.data.series?.trim() ?? "";

  const scored = allPosts
    .filter((candidate) => candidate.id !== current.id && !excludeIds.has(candidate.id))
    .map((candidate) => {
      let score = 0;
      for (const project of candidate.data.projects ?? []) {
        if (currentProjects.has(project)) score += 4;
      }
      if (currentSeries && candidate.data.series?.trim() === currentSeries) {
        score += 3;
      }
      for (const tag of candidate.data.tags ?? []) {
        if (currentTags.has(tag)) score += 2;
      }
      return { post: candidate, score };
    })
    .filter((entry) => entry.score >= 2)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.post.data.date.valueOf() - a.post.data.date.valueOf() ||
        a.post.id.localeCompare(b.post.id),
    );

  return scored.slice(0, limit).map((entry) => entry.post);
}

const STATUS_LABELS: Record<"active" | "maintained" | "archived", string> = {
  active: "Active",
  maintained: "Maintained",
  archived: "Archived",
};

export function getProjectStatusLabel(
  status?: "active" | "maintained" | "archived",
): string | null {
  return status ? STATUS_LABELS[status] : null;
}
