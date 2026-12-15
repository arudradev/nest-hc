const dns = require('node:dns/promises');
const net = require('node:net');
const { MAX_PULL_BYTES } = require('./config');

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return a >= 224;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80:')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafeRemoteUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Localhost and internal hostnames are not allowed');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Private IP addresses are not allowed');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('Target resolves to a private or disallowed IP address');
  }
  return parsed;
}

function resolvePullTarget(input) {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    throw new Error(
      'Provide a program slug (e.g. "carnival") or URL (e.g. "https://carnival.hackclub.com")'
    );
  }
  if (/^[a-z0-9][a-z0-9-]{0,62}$/i.test(trimmed)) {
    const cleanSlug = trimmed.toLowerCase();
    return {
      slugHint: cleanSlug,
      url: `https://${cleanSlug}.hackclub.com`,
    };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  const hostSlug = parsed.hostname.endsWith('.hackclub.com')
    ? parsed.hostname.slice(0, -'.hackclub.com'.length).split('.')[0]
    : slugify(parsed.hostname.split('.')[0]);
  return {
    slugHint: slugify(hostSlug) || 'custom-program',
    url: parsed.href,
  };
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaMap(html) {
  const metas = new Map();
  const tagRegex = /<meta\b([^>]+)>/gi;
  let match;
  while ((match = tagRegex.exec(html)) !== null) {
    const attrs = match[1];
    const nameMatch = /(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const contentMatch = /content\s*=\s*["']([^"']*)["']/i.exec(attrs);
    if (nameMatch && contentMatch) {
      metas.set(nameMatch[1].toLowerCase(), decodeHtmlEntities(contentMatch[1]));
    }
  }
  return metas;
}

function extractFirstIcon(html, baseUrl) {
  const linkRegex = /<link\b([^>]+)>/gi;
  let match;
  while ((match = linkRegex.exec(html)) !== null) {
    const attrs = match[1];
    const relMatch = /rel\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const hrefMatch = /href\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (relMatch && hrefMatch && /\bicon\b/i.test(relMatch[1])) {
      try {
        return new URL(hrefMatch[1], baseUrl).href;
      } catch {
        return null;
      }
    }
  }
  return null;
}

const MONTH_NAMES = {
  january: '01',
  jan: '01',
  february: '02',
  feb: '02',
  march: '03',
  mar: '03',
  april: '04',
  apr: '04',
  may: '05',
  june: '06',
  jun: '06',
  july: '07',
  jul: '07',
  august: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  october: '10',
  oct: '10',
  november: '11',
  nov: '11',
  december: '12',
  dec: '12',
};

function extractIsoFromNaturalDate(text) {
  if (!text) return null;
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch) return isoMatch[1];

  const mdy =
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i.exec(
      text
    );
  if (mdy) {
    const m = MONTH_NAMES[mdy[1].toLowerCase()];
    const d = mdy[2].padStart(2, '0');
    return `${mdy[3]}-${m}-${d}`;
  }
  return null;
}

function stripTagsToText(html) {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

function detectDatesFromText(text) {
  const endPatterns = [
    /(?:gates?\s+close|closes?|closing|ends?|deadline|submissions?\s+due|runs?\s+(?:until|through|til)|until)\s+(?:on\s+)?([A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d{2}|20\d{2}-\d{2}-\d{2})/i,
  ];
  const startPatterns = [
    /(?:starts?|begins?|opens?|kicks?\s+off|launched?)\s+(?:on\s+)?([A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d{2}|20\d{2}-\d{2}-\d{2})/i,
  ];

  let endDate = null;
  for (const pat of endPatterns) {
    const m = pat.exec(text);
    if (m) {
      endDate = extractIsoFromNaturalDate(m[1]);
      if (endDate) break;
    }
  }

  let startDate = null;
  for (const pat of startPatterns) {
    const m = pat.exec(text);
    if (m) {
      startDate = extractIsoFromNaturalDate(m[1]);
      if (startDate) break;
    }
  }

  return { startDate, endDate };
}

function computeStatus(startDate, endDate, now = new Date()) {
  const todayIso = now.toISOString().slice(0, 10);
  if (startDate && startDate > todayIso) return 'upcoming';
  if (endDate && endDate < todayIso) return 'ended';
  return 'ongoing';
}

async function fetchRemotePage(targetUrl) {
  let currentUrl = targetUrl;
  for (let hop = 0; hop < 4; hop++) {
    await assertSafeRemoteUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'HackClubEventsDirectory/1.0 (+https://hackclub.com)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        currentUrl = new URL(res.headers.get('location'), currentUrl).href;
        continue;
      }

      if (!res.ok) {
        throw new Error(`Target returned HTTP ${res.status}`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        return { finalUrl: currentUrl, html: await res.text() };
      }

      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_PULL_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
      return {
        finalUrl: currentUrl,
        html: Buffer.concat(chunks).toString('utf8'),
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects');
}

async function pullProgramFromWebsite(input, overrides = {}) {
  const { slugHint, url } = resolvePullTarget(input);
  const { finalUrl, html } = await fetchRemotePage(url);

  const metas = extractMetaMap(html);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';
  const visibleText = stripTagsToText(html);
  const detectedDates = detectDatesFromText(visibleText);

  const slackMatch =
    /https:\/\/hackclub\.(?:enterprise\.)?slack\.com\/(?:archives|channels)\/([a-z0-9_-]+)/i.exec(
      html
    );
  const slackChannel =
    overrides.slackChannel?.trim().replace(/^#/, '') ||
    (slackMatch ? slackMatch[1] : null);

  let ogImage = metas.get('og:image') || metas.get('twitter:image') || null;
  if (ogImage) {
    try {
      ogImage = new URL(ogImage, finalUrl).href;
    } catch {
      ogImage = null;
    }
  }

  const iconUrl = extractFirstIcon(html, finalUrl);
  const name =
    overrides.name?.trim() ||
    metas.get('og:title') ||
    metas.get('og:site_name') ||
    rawTitle ||
    slugHint;

  const description =
    overrides.description?.trim() ||
    metas.get('description') ||
    metas.get('og:description') ||
    null;

  const startDate =
    overrides.startDate !== undefined
      ? overrides.startDate || null
      : detectedDates.startDate;
  const endDate =
    overrides.endDate !== undefined
      ? overrides.endDate || null
      : detectedDates.endDate;

  const allowedStatuses = new Set(['upcoming', 'ongoing', 'ended']);
  const status = allowedStatuses.has(overrides.status)
    ? overrides.status
    : computeStatus(startDate, endDate);

  const themeColor = metas.get('theme-color') || '#ec3750';
  const slug = slugify(overrides.slug || slugHint || name) || slugHint;

  return {
    id: `pulled-${slug}`,
    slug,
    name,
    description,
    url: finalUrl,
    status,
    startDate: startDate || null,
    endDate,
    announcedAt: new Date().toISOString(),
    format: overrides.format || 'online',
    inPerson: null,
    projectTypes: Array.isArray(overrides.projectTypes)
      ? overrides.projectTypes
      : [],
    slackChannel,
    slackUrl: slackChannel
      ? `https://hackclub.slack.com/channels/${encodeURIComponent(slackChannel)}`
      : null,
    requirements:
      overrides.requirements ||
      'Pulled directly from program website (unlisted in Hack Club API)',
    pinned: Boolean(overrides.pinned),
    logoUrl: iconUrl,
    background: ogImage
      ? { type: 'image', color: themeColor, imageUrl: ogImage }
      : { type: 'color', color: themeColor, imageUrl: null },
    theme: {
      text: '#ffffff',
      textShadow: false,
      accent: themeColor,
      logoSize: 64,
      button: {
        color: themeColor,
        textColor: '#ffffff',
        borderRadius: 12,
        borderWidth: 0,
        borderColor: themeColor,
      },
    },
    source: 'pulled',
    unlisted: true,
    pulledAt: new Date().toISOString(),
  };
}

module.exports = {
  slugify,
  computeStatus,
  pullProgramFromWebsite,
};
