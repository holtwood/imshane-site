import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import { SITE, BLOG } from "@consts";

type Context = {
  site: string
}

export async function GET(context: Context) {
  const blog = (await getCollection("blog"))
    .filter(post => !post.data.draft)
    .sort((a, b) =>
      new Date(b.data.date).valueOf() - new Date(a.data.date).valueOf() ||
      a.id.localeCompare(b.id));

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
