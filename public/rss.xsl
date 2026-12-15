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
          :root {
            --bg: #f6f5f1;
            --card: #ffffff;
            --border: #e4e2da;
            --ink: #121316;
            --muted: #626670;
            --soft: #efede7;
            --accent: #ec3750;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --bg: #0a0b0e;
              --card: #13151c;
              --border: #222531;
              --ink: #f4f3ef;
              --muted: #9398a6;
              --soft: #1b1e28;
            }
          }
          body {
            margin: 0;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background: var(--bg);
            color: var(--ink);
            line-height: 1.5;
          }
          .wrap {
            max-width: 920px;
            margin: 0 auto;
            padding: 2rem 1rem 3rem;
          }
          .banner {
            background: var(--card);
            border: 1px solid var(--border);
            border-left: 4px solid var(--accent);
            border-radius: 14px;
            padding: 1.25rem 1.4rem;
            margin-bottom: 1rem;
          }
          .banner h1 {
            margin: 0 0 0.3rem;
            font-size: 1.55rem;
            letter-spacing: -0.025em;
          }
          .banner p {
            margin: 0 0 0.85rem;
            color: var(--muted);
            font-size: 0.92rem;
          }
          .pills {
            display: flex;
            flex-wrap: wrap;
            gap: 0.45rem;
            align-items: center;
          }
          .pill {
            display: inline-block;
            padding: 0.34rem 0.78rem;
            border-radius: 999px;
            font-size: 0.8rem;
            font-weight: 600;
            text-decoration: none;
            background: var(--soft);
            color: var(--ink);
            border: 1px solid var(--border);
          }
          .pill.primary {
            background: var(--ink);
            color: var(--bg);
            border-color: transparent;
          }
          .search-wrap {
            margin-bottom: 0.85rem;
          }
          .search-wrap input {
            width: 100%;
            box-sizing: border-box;
            padding: 0.65rem 0.9rem;
            border: 1px solid var(--border);
            border-radius: 10px;
            font: inherit;
            font-size: 0.92rem;
            background: var(--card);
            color: var(--ink);
          }
          .search-wrap input:focus {
            outline: none;
            border-color: var(--ink);
          }
          .meta {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 0.78rem;
            color: var(--muted);
            margin-bottom: 1rem;
          }
          .item {
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 12px;
            padding: 1rem 1.15rem;
            margin-bottom: 0.75rem;
          }
          .item h2 {
            margin: 0 0 0.25rem;
            font-size: 1.08rem;
            letter-spacing: -0.015em;
          }
          .item h2 a {
            color: var(--ink);
            text-decoration: none;
          }
          .item h2 a:hover {
            color: var(--accent);
            text-decoration: underline;
          }
          .item p {
            margin: 0 0 0.55rem;
            color: var(--muted);
            font-size: 0.9rem;
          }
          .item-foot {
            display: flex;
            flex-wrap: wrap;
            gap: 0.38rem;
            align-items: center;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 0.74rem;
            color: var(--muted);
          }
          .cat {
            background: var(--soft);
            color: var(--ink);
            border: 1px solid var(--border);
            padding: 0.12rem 0.48rem;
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
          <div class="search-wrap">
            <input id="rss-q" type="search" placeholder="Search feed events, descriptions, or tags..." />
          </div>
          <div class="meta">
            <strong id="rss-count"><xsl:value-of select="count(/rss/channel/item)" /></strong> items in feed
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
        <script>
          (function () {
            var input = document.getElementById('rss-q');
            var countEl = document.getElementById('rss-count');
            var items = Array.prototype.slice.call(document.querySelectorAll('.item'));
            if (!input || !countEl) return;
            input.addEventListener('input', function () {
              var q = input.value.trim().toLowerCase();
              var shown = 0;
              items.forEach(function (el) {
                var match = !q || el.textContent.toLowerCase().indexOf(q) !== -1;
                el.style.display = match ? '' : 'none';
                if (match) shown += 1;
              });
              countEl.textContent = String(shown);
            });
          })();
        </script>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
