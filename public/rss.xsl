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
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <style>
          :root {
            --bg: #eef1f7;
            --canvas:
              radial-gradient(860px 420px at 8% 0%, rgba(236, 55, 80, 0.14), transparent 62%),
              radial-gradient(760px 440px at 92% 8%, rgba(56, 189, 248, 0.18), transparent 62%),
              linear-gradient(180deg, #f5f7fb 0%, #e9edf5 100%);
            --card: rgba(255, 255, 255, 0.64);
            --border: rgba(255, 255, 255, 0.85);
            --outer: rgba(15, 23, 42, 0.14);
            --ink: #0f172a;
            --muted: #526075;
            --soft: rgba(255, 255, 255, 0.56);
            --accent: #ec3750;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --bg: #07090e;
              --canvas:
                radial-gradient(860px 420px at 8% 0%, rgba(236, 55, 80, 0.18), transparent 62%),
                radial-gradient(760px 440px at 92% 8%, rgba(56, 189, 248, 0.16), transparent 62%),
                linear-gradient(180deg, #090b11 0%, #05070b 100%);
              --card: rgba(18, 23, 34, 0.64);
              --border: rgba(255, 255, 255, 0.16);
              --outer: rgba(255, 255, 255, 0.12);
              --ink: #f4f6fb;
              --muted: #9aa4b8;
              --soft: rgba(255, 255, 255, 0.06);
            }
          }
          body {
            margin: 0;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background-color: var(--bg);
            background-image: var(--canvas);
            background-attachment: fixed;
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
            backdrop-filter: blur(20px) saturate(180%);
            border: 1px solid var(--border);
            border-left: 3px solid var(--accent);
            border-radius: 4px;
            box-shadow: 0 1px 0 var(--border) inset, 0 8px 24px -6px rgba(15, 23, 42, 0.12), 0 0 0 1px var(--outer);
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
            border-radius: 2px;
            font-size: 0.8rem;
            font-weight: 600;
            text-decoration: none;
            background: var(--soft);
            color: var(--ink);
            border: 1px solid var(--outer);
            box-shadow: 0 1px 0 var(--border) inset;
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
            border: 1px solid var(--outer);
            border-radius: 3px;
            font: inherit;
            font-size: 0.92rem;
            background: var(--card);
            backdrop-filter: blur(16px);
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
            backdrop-filter: blur(18px) saturate(175%);
            border: 1px solid var(--border);
            box-shadow: 0 1px 0 var(--border) inset, 0 4px 14px -4px rgba(15, 23, 42, 0.08), 0 0 0 1px var(--outer);
            border-radius: 4px;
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
            border: 1px solid var(--outer);
            padding: 0.12rem 0.48rem;
            border-radius: 2px;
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
