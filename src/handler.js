const fs = require('node:fs/promises');
const path = require('node:path');
const {
  PUBLIC_DIR,
  FALLBACK_EVENTS_PATH,
  MAX_BODY_BYTES,
  MIME_TYPES,
} = require('./config');
const { slugify, pullProgramFromWebsite } = require('./puller');
const { buildEventsRss } = require('./rss');
const {
  readCustomEvents,
  upsertCustomEvent,
  removeCustomEvent,
  getMergedEvents,
  filterEvents,
  getCacheStatus,
  getPersistenceMode,
} = require('./store');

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

function getRequestOrigin(req, reqUrl) {
  const proto = req.headers['x-forwarded-proto'] || reqUrl.protocol.replace(':', '') || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  return `${proto}://${host}`;
}

function sendRss(res, xml) {
  res.writeHead(200, {
    'Content-Type': 'application/rss+xml; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Cache-Control': 'public, max-age=0, s-maxage=300',
  });
  res.end(xml);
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
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    const trimmed = req.body.trim();
    return trimmed ? JSON.parse(trimmed) : {};
  }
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

async function serveFile(filePath, baseDir, res) {
  const resolved = path.resolve(filePath);
  if (
    baseDir &&
    !resolved.startsWith(baseDir + path.sep) &&
    resolved !== baseDir
  ) {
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

function resolvePathname(reqUrl) {
  const rewritePath = reqUrl.searchParams.get('__path');
  if (rewritePath !== null) {
    if (rewritePath === '__data_events') {
      return '/data/events.json';
    }
    const clean = rewritePath.replace(/^\/+/, '');
    return clean ? `/api/${clean}` : '/api';
  }
  return reqUrl.pathname;
}

async function handleRequest(req, res, { serveStatic = true } = {}) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
    });
    res.end();
    return;
  }

  const reqUrl = new URL(
    req.url || '/',
    `http://${req.headers.host || 'localhost'}`
  );
  const pathname = resolvePathname(reqUrl);

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      const custom = await readCustomEvents();
      return sendJson(res, 200, {
        ok: true,
        customCount: custom.length,
        persistence: getPersistenceMode(),
        ...getCacheStatus(),
      });
    }

    if (
      (pathname === '/api/v1/events/rss' || pathname === '/api/events/rss') &&
      (req.method === 'GET' || req.method === 'HEAD')
    ) {
      const refresh = reqUrl.searchParams.get('refresh') === '1';
      const merged = await getMergedEvents(refresh);
      const filtered = filterEvents(merged.data, reqUrl.searchParams);
      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': 'application/rss+xml; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        });
        res.end();
        return;
      }
      const origin = getRequestOrigin(req, reqUrl);
      const xml = buildEventsRss(filtered, {
        origin,
        selfPath: pathname + (reqUrl.searchParams.get('status') ? `?status=${encodeURIComponent(reqUrl.searchParams.get('status'))}` : ''),
        statusFilter: reqUrl.searchParams.get('status') || '',
      });
      return sendRss(res, xml);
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
      const origin = getRequestOrigin(req, reqUrl);
      return sendJson(
        res,
        200,
        {
          data: filtered,
          meta: {
            ...merged.meta,
            count: filtered.length,
            totalCount: merged.data.length,
          },
        },
        {
          Link: `<${origin}/api/v1/events/rss>; rel="alternate"; type="application/rss+xml"`,
        }
      );
    }

    if (pathname.startsWith('/api/events/') && req.method === 'GET') {
      const slugOrId = decodeURIComponent(
        pathname.slice('/api/events/'.length)
      ).trim();
      if (!slugOrId) {
        return sendError(res, 400, 'bad_request', 'Missing event slug or id');
      }

      const merged = await getMergedEvents(false);
      const needle = slugOrId.toLowerCase();
      const found =
        merged.data.find((e) => e.id === slugOrId) ||
        merged.data.find((e) => (e.slug || '').toLowerCase() === needle);

      const autoPull =
        reqUrl.searchParams.get('pull') === '1' ||
        reqUrl.searchParams.get('autoPull') === '1';

      if (!found && autoPull) {
        const pulled = await pullProgramFromWebsite(slugOrId);
        await upsertCustomEvent(pulled);
        return sendJson(res, 201, {
          data: pulled,
          pulled: true,
          persistence: getPersistenceMode(),
        });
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
        projectTypes: Array.isArray(body.projectTypes)
          ? body.projectTypes
          : undefined,
      };

      const save =
        body.save !== false && reqUrl.searchParams.get('save') !== '0';

      const event = await pullProgramFromWebsite(target, overrides);
      if (save) {
        await upsertCustomEvent(event);
      }
      return sendJson(res, 201, {
        data: event,
        saved: save,
        persistence: getPersistenceMode(),
      });
    }

    if (pathname.startsWith('/api/custom-events/') && req.method === 'DELETE') {
      const slugOrId = decodeURIComponent(
        pathname.slice('/api/custom-events/'.length)
      ).trim();
      const removed = await removeCustomEvent(slugOrId);
      if (!removed) {
        return sendError(
          res,
          404,
          'not_found',
          `Custom event "${slugOrId}" not found`
        );
      }
      return sendJson(res, 200, {
        deleted: true,
        slug: slugOrId,
        persistence: getPersistenceMode(),
      });
    }

    if (pathname === '/data/events.json' && req.method === 'GET') {
      return serveFile(FALLBACK_EVENTS_PATH, null, res);
    }

    if (serveStatic && (req.method === 'GET' || req.method === 'HEAD')) {
      const cleanPath = pathname === '/' ? '/index.html' : pathname;
      return serveFile(path.join(PUBLIC_DIR, '.' + cleanPath), PUBLIC_DIR, res);
    }

    return sendError(res, 404, 'not_found', 'Not found');
  } catch (err) {
    const status = /not allowed|invalid|provide|large/i.test(err.message)
      ? 400
      : 502;
    return sendError(res, status, 'pull_failed', err.message);
  }
}

module.exports = { handleRequest };
