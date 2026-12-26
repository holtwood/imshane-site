<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title><xsl:value-of select="/rss/channel/title"/> — RSS</title>
        <style>
          :root {
            color-scheme: light dark;
            --bg: #f5f5f4;
            --fg: #292524;
            --muted: #57534e;
            --border: rgba(0, 0, 0, 0.12);
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --bg: #1c1917;
              --fg: #f5f5f4;
              --muted: #a8a29e;
              --border: rgba(255, 255, 255, 0.15);
            }
          }
          body {
            margin: 0;
            background: var(--bg);
            color: var(--fg);
            font-family: system-ui, -apple-system, "PingFang SC", "Noto Sans CJK SC", sans-serif;
            line-height: 1.6;
          }
          main {
            max-width: 40rem;
            margin: 0 auto;
            padding: 3rem 1.25rem;
          }
          header {
            padding-bottom: 1.25rem;
            border-bottom: 1px solid var(--border);
            margin-bottom: 1.5rem;
          }
          h1 {
            margin: 0 0 0.5rem;
            font-size: 1.4rem;
          }
          .note {
            margin: 0.75rem 0 0;
            font-size: 0.875rem;
            color: var(--muted);
          }
          ul {
            list-style: none;
            padding: 0;
            margin: 0;
          }
          li {
            padding: 0.9rem 0;
            border-bottom: 1px solid var(--border);
          }
          a {
            color: inherit;
            text-decoration: underline;
            text-underline-offset: 2px;
          }
          .title {
            font-weight: 600;
          }
          .meta {
            font-size: 0.8rem;
            color: var(--muted);
            margin-top: 0.2rem;
          }
          .desc {
            font-size: 0.9rem;
            color: var(--muted);
            margin: 0.35rem 0 0;
          }
        </style>
      </head>
      <body>
        <main>
          <header>
            <h1><xsl:value-of select="/rss/channel/title"/></h1>
            <p class="note"><xsl:value-of select="/rss/channel/description"/></p>
            <p class="note">
              这是一个 RSS 订阅源。将当前页面地址复制到任意 RSS 阅读器即可订阅，或直接访问
              <a>
                <xsl:attribute name="href"><xsl:value-of select="/rss/channel/link"/></xsl:attribute>
                站点主页
              </a>。
            </p>
          </header>
          <ul>
            <xsl:for-each select="/rss/channel/item">
              <li>
                <div class="title">
                  <a>
                    <xsl:attribute name="href"><xsl:value-of select="link"/></xsl:attribute>
                    <xsl:value-of select="title"/>
                  </a>
                </div>
                <div class="meta"><xsl:value-of select="pubDate"/></div>
                <p class="desc"><xsl:value-of select="description"/></p>
              </li>
            </xsl:for-each>
          </ul>
        </main>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
