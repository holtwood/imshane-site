import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import { sortBlogPostsDesc } from "@lib/content";
import { SITE, BLOG } from "@consts";

type Context = {
  site: string
}

export async function GET(context: Context) {
  const blog = sortBlogPostsDesc(
    (await getCollection("blog")).filter(post => !post.data.draft),
  );

  return rss({
    title: `${SITE.TITLE} — ${BLOG.TITLE}`,
    description: BLOG.DESCRIPTION,
    site: context.site,
    stylesheet: "/rss.xsl",
    items: blog.map((item) => ({
      title: item.data.title,
      description: item.data.description,
      pubDate: item.data.date,
      link: `/blog/${item.id}/`,
      categories: item.data.tags,
    })),
  });
}
