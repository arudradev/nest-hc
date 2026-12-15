const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const dns = require('node:dns/promises');
const net = require('node:net');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = __dirname;
const UPSTREAM_API_URL = 'https://hackclub.com/api/v1/events';
const SITE_PROGRAMS_API_URL = 'https://hackclub.com/api/site-programs';
const FALLBACK_EVENTS_PATH = path.join(ROOT_DIR, 'events.json');
const FALLBACK_SITE_PROGRAMS_PATH = path.join(ROOT_DIR, 'site-programs.json');
const CUSTOM_EVENTS_PATH = path.join(ROOT_DIR, 'custom-events.json');
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_PULL_BYTES = 2 * 1024 * 1024;
const MAX_BODY_BYTES = 64 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

let upstreamCache = {
  fetchedAt: 0,
  data: null,
  meta: null,
};

let siteProgramsCache = {
  fetchedAt: 0,
  data: null,
};

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, status, code, message, hint) {
  sendJson(res, status, {
    error: {
      code,
      message,
      ...(hint ? { hint } : {}),
    },
  });
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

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
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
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
    throw new Error('Provide a program slug (e.g. "carnival") or URL (e.g. "https://carnival.hackclub.com")');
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

function extractIsoFromNaturalDate(text) {
  if (!text) return null;
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch) return isoMatch[1];

  const monthNames = {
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

  const mdy =
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i.exec(
      text
    );
  if (mdy) {
    const m = monthNames[mdy[1].toLowerCase()];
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

  const slackMatch = /https:\/\/hackclub\.(?:enterprise\.)?slack\.com\/(?:archives|channels)\/([a-z0-9_-]+)/i.exec(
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
    requirements: overrides.requirements || 'Pulled directly from program website (unlisted in Hack Club API)',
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

async function readCustomEvents() {
  try {
    const raw = await fs.readFile(CUSTOM_EVENTS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeCustomEvents(events) {
  await fs.writeFile(CUSTOM_EVENTS_PATH, JSON.stringify(events, null, 2) + '\n', 'utf8');
}

async function upsertCustomEvent(event) {
  const list = await readCustomEvents();
  const idx = list.findIndex(
    (e) => e.slug === event.slug || e.id === event.id || e.url === event.url
  );
  if (idx >= 0) {
    list[idx] = event;
  } else {
    list.unshift(event);
  }
  await writeCustomEvents(list);
  return event;
}

async function removeCustomEvent(slugOrId) {
  const list = await readCustomEvents();
  const next = list.filter((e) => e.slug !== slugOrId && e.id !== slugOrId);
  if (next.length === list.length) return false;
  await writeCustomEvents(next);
  return true;
}

async function getOfficialEvents(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && upstreamCache.data && now - upstreamCache.fetchedAt < CACHE_TTL_MS) {
    return {
      data: upstreamCache.data,
      meta: upstreamCache.meta,
      upstreamSource: 'live-cache',
    };
  }

  try {
    const res = await fetch(UPSTREAM_API_URL, {
      headers: {
        'User-Agent': 'HackClubEventsDirectory/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
    const payload = await res.json();
    if (!Array.isArray(payload.data)) throw new Error('Invalid upstream JSON');

    const normalized = payload.data.map((e) => ({
      ...e,
      source: 'official',
      unlisted: false,
    }));
    upstreamCache = {
      fetchedAt: now,
      data: normalized,
      meta: payload.meta || null,
    };
    return {
      data: normalized,
      meta: payload.meta || null,
      upstreamSource: 'live',
    };
  } catch (err) {
    if (upstreamCache.data) {
      return {
        data: upstreamCache.data,
        meta: upstreamCache.meta,
        upstreamSource: 'stale-cache',
        upstreamError: err.message,
      };
    }
    const raw = await fs.readFile(FALLBACK_EVENTS_PATH, 'utf8');
    const fallback = JSON.parse(raw);
    return {
      data: (fallback.data || []).map((e) => ({
        ...e,
        source: 'official-snapshot',
        unlisted: false,
      })),
      meta: fallback.meta || null,
      upstreamSource: 'snapshot',
      upstreamError: err.message,
    };
  }
}

const FORMAT_MAP = {
  'In-Person Only': 'in-person',
  'Online Only': 'online',
  Both: 'both',
};

function mapSiteProgramToEvent(sp) {
  const name = String(sp.programName || 'Unnamed Program').trim();
  const slug = slugify(name) || sp.recordId;
  const slackChannel = sp.slackChannel
    ? String(sp.slackChannel).trim().replace(/^#/, '')
    : null;
  const hasInPerson = Boolean(
    sp.inPersonStart || sp.inPersonEnd || sp.inPersonLocation
  );
  const startDate = sp.inPersonStart || null;
  const endDate = sp.inPersonEnd || null;
  const status =
    startDate || endDate ? computeStatus(startDate, endDate) : 'unlisted';

  return {
    id: sp.recordId || `sp-${slug}`,
    slug,
    name,
    description: sp.description ? String(sp.description).trim() : null,
    url: null,
    status,
    startDate,
    endDate,
    announcedAt: null,
    format: sp.format ? FORMAT_MAP[sp.format] || null : null,
    inPerson: hasInPerson
      ? {
          start: sp.inPersonStart || null,
          end: sp.inPersonEnd || null,
          location: sp.inPersonLocation || null,
        }
      : null,
    projectTypes: Array.isArray(sp.projectTypes) ? sp.projectTypes : [],
    slackChannel,
    slackUrl: slackChannel
      ? `https://hackclub.slack.com/channels/${encodeURIComponent(slackChannel)}`
      : null,
    requirements:
      sp.additionalRequirements ||
      'From hackclub.com/api/site-programs (not listed in /api/v1/events)',
    pinned: Boolean(sp.pinned),
    logoUrl: sp.logoUrl || null,
    background:
      sp.bgType || sp.bgColor || sp.bgImageUrl
        ? {
            type: sp.bgType === 'image' ? 'image' : 'color',
            color: sp.bgColor || 'var(--surface)',
            imageUrl: sp.bgImageUrl || null,
          }
        : null,
    theme: {
      text: sp.textColor || '#ffffff',
      textShadow: Boolean(sp.textShadow),
      accent: sp.accentColor || '#ec3750',
      logoSize: sp.logoSize || 48,
      button: {
        color: sp.buttonColor || '#ec3750',
        textColor: sp.buttonTextColor || '#ffffff',
        borderRadius: sp.buttonBorderRadius ?? 20,
        borderWidth: sp.buttonBorderWidth ?? 0,
        borderColor: sp.buttonBorderColor || '#17171d',
      },
    },
    source: 'site-programs',
    unlisted: true,
  };
}

async function getSitePrograms(forceRefresh = false) {
  const now = Date.now();
  if (
    !forceRefresh &&
    siteProgramsCache.data &&
    now - siteProgramsCache.fetchedAt < CACHE_TTL_MS
  ) {
    return { data: siteProgramsCache.data, source: 'live-cache' };
  }

  try {
    const res = await fetch(SITE_PROGRAMS_API_URL, {
      headers: {
        'User-Agent': 'HackClubEventsDirectory/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`Site programs HTTP ${res.status}`);
    const payload = await res.json();
    if (!Array.isArray(payload)) throw new Error('Invalid site-programs JSON');

    siteProgramsCache = { fetchedAt: now, data: payload };
    return { data: payload, source: 'live' };
  } catch (err) {
    if (siteProgramsCache.data) {
      return {
        data: siteProgramsCache.data,
        source: 'stale-cache',
        error: err.message,
      };
    }
    try {
      const raw = await fs.readFile(FALLBACK_SITE_PROGRAMS_PATH, 'utf8');
      return { data: JSON.parse(raw), source: 'snapshot', error: err.message };
    } catch {
      return { data: [], source: 'unavailable', error: err.message };
    }
  }
}

function mergeSiteProgramWithPulled(spEvent, pulledEvent) {
  if (!pulledEvent) return spEvent;
  return {
    ...spEvent,
    url: pulledEvent.url || spEvent.url,
    status: pulledEvent.status || spEvent.status,
    startDate: pulledEvent.startDate || spEvent.startDate,
    endDate: pulledEvent.endDate || spEvent.endDate,
    announcedAt: pulledEvent.announcedAt || spEvent.announcedAt,
    description: spEvent.description || pulledEvent.description,
    slackChannel: spEvent.slackChannel || pulledEvent.slackChannel,
    slackUrl: spEvent.slackUrl || pulledEvent.slackUrl,
    logoUrl: spEvent.logoUrl || pulledEvent.logoUrl,
    requirements:
      spEvent.requirements ||
      pulledEvent.requirements,
    pulledAt: pulledEvent.pulledAt,
    source: 'site-programs+pulled',
    unlisted: true,
  };
}

async function getMergedEvents(forceRefresh = false) {
  const [official, sitePrograms, custom] = await Promise.all([
    getOfficialEvents(forceRefresh),
    getSitePrograms(forceRefresh),
    readCustomEvents(),
  ]);

  const officialNames = new Set(
    official.data.map((e) => String(e.name || '').trim().toLowerCase())
  );
  const officialSlugs = new Set(
    official.data.map((e) => slugify(e.slug || e.name))
  );

  const customBySlug = new Map();
  for (const c of custom) {
    customBySlug.set(slugify(c.slug || c.name), c);
  }

  const matchedCustomSlugs = new Set();
  const extraFromSitePrograms = [];

  for (const sp of sitePrograms.data) {
    const cleanName = String(sp.programName || '').trim();
    const cleanSlug = slugify(cleanName);
    if (
      officialNames.has(cleanName.toLowerCase()) ||
      officialSlugs.has(cleanSlug)
    ) {
      continue;
    }
    const baseEvent = mapSiteProgramToEvent(sp);
    const pulledMatch = customBySlug.get(cleanSlug);
    if (pulledMatch) {
      matchedCustomSlugs.add(cleanSlug);
    }
    extraFromSitePrograms.push(mergeSiteProgramWithPulled(baseEvent, pulledMatch));
  }

  const remainingCustom = custom.filter((c) => {
    const s = slugify(c.slug || c.name);
    return !officialSlugs.has(s) && !matchedCustomSlugs.has(s);
  });

  const merged = [
    ...remainingCustom,
    ...extraFromSitePrograms,
    ...official.data,
  ];

  return {
    data: merged,
    meta: {
      count: merged.length,
      officialCount: official.data.length,
      siteProgramsAdded: extraFromSitePrograms.length,
      pulledCount: custom.length,
      unlistedCount: extraFromSitePrograms.length + remainingCustom.length,
      upstreamSource: official.upstreamSource,
      siteProgramsSource: sitePrograms.source,
      ...(official.upstreamError ? { upstreamError: official.upstreamError } : {}),
      generatedAt: new Date().toISOString(),
      upstreamGeneratedAt: official.meta?.generatedAt || null,
    },
  };
}

function filterEvents(events, searchParams) {
  let result = events;

  const statusParam = searchParams.get('status');
  if (statusParam) {
    const allowed = new Set(
      statusParam
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
    result = result.filter((e) => allowed.has(String(e.status).toLowerCase()));
  }

  const formatParam = searchParams.get('format');
  if (formatParam) {
    result = result.filter((e) => e.format === formatParam.trim().toLowerCase());
  }

  const sourceParam = searchParams.get('source');
  if (sourceParam === 'unlisted') {
    result = result.filter((e) => Boolean(e.unlisted));
  } else if (sourceParam === 'pulled') {
    result = result.filter(
      (e) => e.source === 'pulled' || e.source === 'site-programs+pulled'
    );
  } else if (sourceParam === 'site-programs') {
    result = result.filter(
      (e) => e.source === 'site-programs' || e.source === 'site-programs+pulled'
    );
  } else if (sourceParam === 'official') {
    result = result.filter((e) => !e.unlisted);
  }

  const q = searchParams.get('q')?.trim().toLowerCase();
  if (q) {
    result = result.filter((e) => {
      const hay = [
        e.name,
        e.slug,
        e.description,
        e.url,
        e.requirements,
        e.slackChannel,
        e.inPerson?.location,
        ...(e.projectTypes || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  const limitParam = searchParams.get('limit');
  if (limitParam && /^\d+$/.test(limitParam)) {
    result = result.slice(0, Number(limitParam));
  }

  return result;
}

async function serveStaticFile(reqPath, res) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(ROOT_DIR, '.' + cleanPath);
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== ROOT_DIR) {
    return sendError(res, 403, 'forbidden', 'Access denied');
  }
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      return sendError(res, 404, 'not_found', 'File not found');
    }
    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return sendError(res, 404, 'not_found', 'Not found');
    }
    return sendError(res, 500, 'server_error', err.message);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
    });
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      const custom = await readCustomEvents();
      return sendJson(res, 200, {
        ok: true,
        customCount: custom.length,
        upstreamCachedAt: upstreamCache.fetchedAt
          ? new Date(upstreamCache.fetchedAt).toISOString()
          : null,
      });
    }

    if (
      (pathname === '/api/events' ||
        pathname === '/api/v1/events' ||
        pathname === '/api/programs') &&
      req.method === 'GET'
    ) {
      const refresh = reqUrl.searchParams.get('refresh') === '1';
      const merged = await getMergedEvents(refresh);
      const filtered = filterEvents(merged.data, reqUrl.searchParams);
      return sendJson(res, 200, {
        data: filtered,
        meta: {
          ...merged.meta,
          count: filtered.length,
          totalCount: merged.data.length,
        },
      });
    }

    if (pathname.startsWith('/api/events/') && req.method === 'GET') {
      const slugOrId = decodeURIComponent(pathname.slice('/api/events/'.length)).trim();
      if (!slugOrId) {
        return sendError(res, 400, 'bad_request', 'Missing event slug or id');
      }
      const merged = await getMergedEvents(false);
      const needle = slugOrId.toLowerCase();
      let found =
        merged.data.find((e) => e.id === slugOrId) ||
        merged.data.find((e) => (e.slug || '').toLowerCase() === needle);

      const autoPull =
        reqUrl.searchParams.get('pull') === '1' ||
        reqUrl.searchParams.get('autoPull') === '1';

      if (!found && autoPull) {
        const pulled = await pullProgramFromWebsite(slugOrId);
        await upsertCustomEvent(pulled);
        return sendJson(res, 201, { data: pulled, pulled: true });
      }

      if (!found) {
        return sendError(
          res,
          404,
          'not_found',
          `Event "${slugOrId}" was not found in the official Hack Club API or pulled unlisted programs.`,
          `Call GET /api/events/${encodeURIComponent(slugOrId)}?pull=1 or POST /api/pull to pull it from https://${slugify(slugOrId)}.hackclub.com`
        );
      }

      return sendJson(res, 200, { data: found, pulled: false });
    }

    if (pathname === '/api/pull' && (req.method === 'POST' || req.method === 'GET')) {
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      const target =
        body.target ||
        body.url ||
        body.slug ||
        reqUrl.searchParams.get('target') ||
        reqUrl.searchParams.get('url') ||
        reqUrl.searchParams.get('slug');

      const overrides = {
        name: body.name ?? reqUrl.searchParams.get('name') ?? undefined,
        description:
          body.description ?? reqUrl.searchParams.get('description') ?? undefined,
        startDate:
          body.startDate ?? reqUrl.searchParams.get('startDate') ?? undefined,
        endDate: body.endDate ?? reqUrl.searchParams.get('endDate') ?? undefined,
        status: body.status ?? reqUrl.searchParams.get('status') ?? undefined,
        format: body.format ?? reqUrl.searchParams.get('format') ?? undefined,
        slackChannel:
          body.slackChannel ?? reqUrl.searchParams.get('slackChannel') ?? undefined,
        requirements:
          body.requirements ?? reqUrl.searchParams.get('requirements') ?? undefined,
        projectTypes: Array.isArray(body.projectTypes) ? body.projectTypes : undefined,
      };

      const save =
        body.save !== false && reqUrl.searchParams.get('save') !== '0';

      const event = await pullProgramFromWebsite(target, overrides);
      if (save) {
        await upsertCustomEvent(event);
      }
      return sendJson(res, 201, { data: event, saved: save });
    }

    if (pathname.startsWith('/api/custom-events/') && req.method === 'DELETE') {
      const slugOrId = decodeURIComponent(
        pathname.slice('/api/custom-events/'.length)
      ).trim();
      const removed = await removeCustomEvent(slugOrId);
      if (!removed) {
        return sendError(res, 404, 'not_found', `Custom event "${slugOrId}" not found`);
      }
      return sendJson(res, 200, { deleted: true, slug: slugOrId });
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStaticFile(pathname, res);
    }

    return sendError(res, 405, 'method_not_allowed', 'Method not allowed');
  } catch (err) {
    const status = /not allowed|invalid|provide|large/i.test(err.message) ? 400 : 502;
    return sendError(res, status, 'pull_failed', err.message);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Hack Club Events API & Website listening on http://${HOST}:${PORT}`);
});
