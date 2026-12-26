import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const blog = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/blog" }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string(),
      date: z.coerce.date(),
      updatedDate: z.coerce.date().optional(),
      tags: z.array(z.string()).optional().default([]),
      categories: z.array(z.string()).optional().default([]),
      series: z.string().optional(),
      projects: z.array(z.string()).optional().default([]),
      draft: z.boolean().optional(),
      featured: z.boolean().optional(),
      legacyUrl: z.string().optional(),
      cover: image().optional(),
      coverAlt: z.string().optional(),
    }),
});

const work = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/work" }),
  schema: z.object({
    company: z.string(),
    role: z.string(),
    summary: z.string().optional(),
    startYear: z.number().int(),
    endYear: z.union([z.number().int(), z.string()]).optional(),
  }),
});

const projects = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/projects" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    draft: z.boolean().optional(),
    featured: z.boolean().optional(),
    order: z.number().int().optional(),
    status: z.enum(["active", "maintained", "archived"]).optional(),
    tags: z.array(z.string()).optional().default([]),
    repoURL: z.string().optional(),
    demoURL: z.string().optional(),
    cover: z.string().optional(),
  }),
});

export const collections = { blog, work, projects };
