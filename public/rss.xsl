<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:atom="http://www.w3.org/2005/Atom">
  <xsl:output method="html" encoding="utf-8" indent="yes" />
  <xsl:template match="/">
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title><xsl:value-of select="/rss/channel/title" /> — RSS Feed</title>
        <style>
          body {
            margin: 0;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background: #f5f7fb;
            color: #17171d;
            line-height: 1.5;
          }
          .wrap {
            max-width: 920px;
            margin: 0 auto;
            padding: 2rem 1rem 3rem;
          }
          .banner {
            background: #ffffff;
            border: 1px solid #e3e8f0;
            border-left: 5px solid #ec3750;
            border-radius: 14px;
            padding: 1.25rem 1.4rem;
            margin-bottom: 1.25rem;
          }
          .banner h1 {
            margin: 0 0 0.35rem;
            font-size: 1.5rem;
          }
          .banner p {
            margin: 0 0 0.75rem;
            color: #5a6475;
            font-size: 0.94rem;
          }
          .pills {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5rem;
            align-items: center;
          }
          .pill {
            display: inline-block;
            padding: 0.32rem 0.75rem;
            border-radius: 999px;
            font-size: 0.82rem;
            font-weight: 600;
            text-decoration: none;
            background: #edf1f7;
            color: #17171d;
          }
          .pill.primary {
            background: #ec3750;
            color: #ffffff;
          }
          .meta {
            font-size: 0.82rem;
            color: #5a6475;
            margin-bottom: 1rem;
          }
          .item {
            background: #ffffff;
            border: 1px solid #e3e8f0;
            border-radius: 14px;
            padding: 1rem 1.2rem;
            margin-bottom: 0.85rem;
          }
          .item h2 {
            margin: 0 0 0.3rem;
            font-size: 1.1rem;
          }
          .item h2 a {
            color: #17171d;
            text-decoration: none;
          }
          .item h2 a:hover {
            color: #ec3750;
            text-decoration: underline;
          }
          .item p {
            margin: 0 0 0.55rem;
            color: #4a5568;
            font-size: 0.92rem;
          }
          .item-foot {
            display: flex;
            flex-wrap: wrap;
            gap: 0.4rem;
            align-items: center;
            font-size: 0.78rem;
            color: #5a6475;
          }
          .cat {
            background: #edf1f7;
            color: #17171d;
            padding: 0.14rem 0.5rem;
            border-radius: 999px;
            font-weight: 600;
          }
        </style>
      </head>
      <body>
        <div class="wrap">
          <div class="banner">
            <h1><xsl:value-of select="/rss/channel/title" /></h1>
            <p><xsl:value-of select="/rss/channel/description" /></p>
            <div class="pills">
              <a class="pill primary" href="/">Back to Events Hub</a>
              <a class="pill" href="/api/v1/events/rss">All Events RSS</a>
              <a class="pill" href="/api/v1/events/rss?status=ongoing">Live Events RSS</a>
              <a class="pill" href="/api/v1/events/rss?status=upcoming">Upcoming RSS</a>
              <a class="pill" href="/api/events">JSON API</a>
            </div>
          </div>
          <div class="meta">
            <strong><xsl:value-of select="count(/rss/channel/item)" /></strong> items in feed
            <xsl:if test="/rss/channel/lastBuildDate">
              &#160;&#183;&#160;Updated: <xsl:value-of select="/rss/channel/lastBuildDate" />
            </xsl:if>
          </div>
          <xsl:for-each select="/rss/channel/item">
            <article class="item">
              <h2>
                <a target="_blank" rel="noopener noreferrer">
                  <xsl:attribute name="href">
                    <xsl:value-of select="link" />
                  </xsl:attribute>
                  <xsl:value-of select="title" />
                </a>
              </h2>
              <p><xsl:value-of select="description" /></p>
              <div class="item-foot">
                <span><xsl:value-of select="pubDate" /></span>
                <xsl:for-each select="category">
                  <span class="cat"><xsl:value-of select="." /></span>
                </xsl:for-each>
              </div>
            </article>
          </xsl:for-each>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
