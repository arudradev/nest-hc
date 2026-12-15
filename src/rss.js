function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toRfc2822(dateInput) {
  if (!dateInput) return null;
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return d.toUTCString();
}

function itemTimestamp(event) {
  const candidates = [event.announcedAt, event.pulledAt, event.startDate];
  for (const c of candidates) {
    if (!c) continue;
    const t = Date.parse(c);
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function buildItemDescription(event) {
  const parts = [];
  if (event.description) parts.push(event.description);
  if (event.startDate || event.endDate) {
    const start = event.startDate || 'TBA';
    const end = event.endDate || (event.status === 'ongoing' ? 'Ongoing indefinitely' : 'TBA');
    parts.push(`Schedule: ${start} to ${end}`);
  }
  if (event.inPerson?.location) {
    parts.push(`Location: ${event.inPerson.location}`);
  }
  if (event.requirements) {
    parts.push(`Notes: ${event.requirements}`);
  }
  if (event.slackChannel) {
    parts.push(`Slack: #${event.slackChannel}`);
  }
  return parts.join(' | ') || `${event.name} (${event.status})`;
}

function buildEventsRss(events, { origin, selfPath, statusFilter }) {
  const sorted = [...events].sort((a, b) => itemTimestamp(b) - itemTimestamp(a));

  const latestTs = sorted.reduce(
    (max, ev) => Math.max(max, itemTimestamp(ev)),
    0
  );
  const lastBuildDate = latestTs
    ? new Date(latestTs).toUTCString()
    : new Date().toUTCString();

  const isLiveOnly =
    statusFilter === 'ongoing' || statusFilter === 'ongoing,upcoming';
  const feedTitle = isLiveOnly
    ? 'Hack Club Live Events & Programs'
    : 'Hack Club Events & Programs';
  const feedDesc = isLiveOnly
    ? 'Live and upcoming Hack Club events and YSWS programs'
    : 'Unified RSS feed for all Hack Club events, site-programs, and pulled unlisted programs';

  const itemsXml = sorted
    .map((event) => {
      const link = event.url || `${origin}/?q=${encodeURIComponent(event.slug || event.name)}`;
      const guid = `tag:nest-hc,2026:event/${event.id || event.slug}`;
      const pubDate =
        toRfc2822(event.announcedAt || event.pulledAt || event.startDate) ||
        lastBuildDate;
      const categories = [
        ...(Array.isArray(event.projectTypes) ? event.projectTypes : []),
        event.status,
        event.format,
        event.unlisted ? 'unlisted' : null,
      ].filter(Boolean);

      const catXml = categories
        .map((c) => `      <category>${escapeXml(c)}</category>`)
        .join('\n');

      return [
        '    <item>',
        `      <title>${escapeXml(event.name)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <description>${escapeXml(buildItemDescription(event))}</description>`,
        `      <guid isPermaLink="false">${escapeXml(guid)}</guid>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        catXml,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<?xml-stylesheet type="text/xsl" href="/rss.xsl"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(feedTitle)}</title>`,
    `    <link>${escapeXml(origin)}/</link>`,
    `    <description>${escapeXml(feedDesc)}</description>`,
    '    <language>en</language>',
    `    <atom:link href="${escapeXml(origin + selfPath)}" rel="self" type="application/rss+xml" />`,
    `    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`,
    '    <ttl>60</ttl>',
    '    <docs>https://www.rssboard.org/rss-specification</docs>',
    itemsXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

module.exports = { buildEventsRss };
