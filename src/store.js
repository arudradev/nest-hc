const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  UPSTREAM_API_URL,
  SITE_PROGRAMS_API_URL,
  FALLBACK_EVENTS_PATH,
  FALLBACK_SITE_PROGRAMS_PATH,
  CUSTOM_EVENTS_PATH,
  CACHE_TTL_MS,
  FORMAT_MAP,
} = require('./config');
const { slugify, computeStatus } = require('./puller');

const TMP_CUSTOM_EVENTS_PATH = path.join(os.tmpdir(), 'nest-hc-custom-events.json');
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

let upstreamCache = {
  fetchedAt: 0,
  data: null,
  meta: null,
};

let siteProgramsCache = {
  fetchedAt: 0,
  data: null,
};

async function readJsonArray(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function readCustomEvents() {
  if (IS_SERVERLESS) {
    const tmpList = await readJsonArray(TMP_CUSTOM_EVENTS_PATH);
    if (tmpList !== null) return tmpList;
  }
  return (await readJsonArray(CUSTOM_EVENTS_PATH)) || [];
}

async function writeCustomEvents(events) {
  const json = JSON.stringify(events, null, 2) + '\n';
  if (IS_SERVERLESS) {
    await fs.writeFile(TMP_CUSTOM_EVENTS_PATH, json, 'utf8');
    return 'ephemeral-tmp';
  }
  try {
    await fs.writeFile(CUSTOM_EVENTS_PATH, json, 'utf8');
    return 'disk';
  } catch (err) {
    if (err.code === 'EROFS' || err.code === 'EACCES') {
      await fs.writeFile(TMP_CUSTOM_EVENTS_PATH, json, 'utf8');
      return 'ephemeral-tmp';
    }
    throw err;
  }
}

function getPersistenceMode() {
  return IS_SERVERLESS ? 'ephemeral-tmp' : 'disk';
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
  if (
    !forceRefresh &&
    upstreamCache.data &&
    now - upstreamCache.fetchedAt < CACHE_TTL_MS
  ) {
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
    requirements: spEvent.requirements || pulledEvent.requirements,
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

function getCacheStatus() {
  return {
    upstreamCachedAt: upstreamCache.fetchedAt
      ? new Date(upstreamCache.fetchedAt).toISOString()
      : null,
    siteProgramsCachedAt: siteProgramsCache.fetchedAt
      ? new Date(siteProgramsCache.fetchedAt).toISOString()
      : null,
  };
}

module.exports = {
  readCustomEvents,
  upsertCustomEvent,
  removeCustomEvent,
  getMergedEvents,
  filterEvents,
  getCacheStatus,
  getPersistenceMode,
};
