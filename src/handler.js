const fs = require('node:fs/promises');
const path = require('node:path');
const {
  PUBLIC_DIR,
  HOME_HTML_PATH,
  FALLBACK_EVENTS_PATH,
  MAX_BODY_BYTES,
  MIME_TYPES,
} = require('./config');
const { slugify, pullProgramFromWebsite } = require('./puller');
const {
  readCustomEvents,
  upsertCustomEvent,
  removeCustomEvent,
  getMergedEvents,
  filterEvents,
  getCacheStatus,
  getPersistenceMode,
} = require('./store');
const { buildEventsRss } = require('./rss');
const {
  RATE_LIMIT_API,
  RATE_LIMIT_PULL,
  hasValidClearance,
  hasValidRssClearance,
  hasValidApiKey,
  isBlockedScraperUa,
  checkRateLimit,
  createChallenge,
  verifyChallengeSolution,
  buildClearanceCookie,
  getSecurityHeaders,
  renderSecurityCheckHtml,
} = require('./security');

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, X-Api-Key, Authorization',
    'Cache-Control': 'no-store',
    ...getSecurityHeaders(),
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, status, code, message, hint, extraHeaders = {}) {
  sendJson(
    res,
    status,
    {
      error: {
        code,
        message,
        ...(hint ? { hint } : {}),
      },
    },
    extraHeaders
  );
}

function getRequestOrigin(req, reqUrl) {
  const proto =
    req.headers['x-forwarded-proto'] ||
    reqUrl.protocol.replace(':', '') ||
    'http';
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
    ...getSecurityHeaders(),
  });
  res.end(xml);
}

function enforceApiProtection(
  req,
  res,
  { bucket = 'api', limit = RATE_LIMIT_API, requireClearance = true } = {}
) {
  const rate = checkRateLimit(req, bucket, limit);
  if (!rate.allowed) {
    sendError(
      res,
      429,
      'rate_limited',
      'Too many requests. Please slow down.',
      `Retry after ${rate.retryAfterSec}s.`,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
    return false;
  }

  if (hasValidApiKey(req)) {
    return true;
  }

  if (isBlockedScraperUa(req)) {
    sendError(
      res,
      403,
      'bot_blocked',
      'Automated scraping clients are blocked.',
      'Open this website in a standard browser or provide a valid x-api-key.'
    );
    return false;
  }

  if (requireClearance && !hasValidClearance(req)) {
    sendError(
      res,
      403,
      'security_check_required',
      'Browser security verification required before accessing API data.',
      'Visit / in a browser to complete the security check.'
    );
    return false;
  }

  return true;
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
      ...getSecurityHeaders(),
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
    if (rewritePath === '__home') {
      return '/';
    }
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
      'Access-Control-Allow-Headers': 'Content-Type, Accept, X-Api-Key, Authorization',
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
    // Randomized security challenge generator endpoint
    if (pathname === '/api/security/challenge' && req.method === 'GET') {
      const rate = checkRateLimit(req, 'challenge', 30);
      if (!rate.allowed) {
        return sendError(
          res,
          429,
          'rate_limited',
          'Too many challenge requests.',
          `Retry after ${rate.retryAfterSec}s.`,
          { 'Retry-After': String(rate.retryAfterSec) }
        );
      }
      if (isBlockedScraperUa(req)) {
        return sendError(
          res,
          403,
          'bot_blocked',
          'Automated clients cannot request challenges.'
        );
      }
      const scope = reqUrl.searchParams.get('scope') === 'rss' ? 'rss' : 'home';
      const forceCaptcha = reqUrl.searchParams.get('force') === '1';
      const ch = createChallenge(req, { scope, forceCaptcha });
      return sendJson(res, 200, {
        scope: ch.scope,
        token: ch.token,
        nonce: ch.nonce,
        difficulty: ch.difficulty,
        captchaRequired: ch.captchaRequired,
        captchaMode: ch.captchaMode,
        captchaPrompt: ch.captchaPrompt,
        captchaSvg: ch.captchaSvg,
        captchaOptions: ch.captchaOptions,
      });
    }

    // Browser security check verification endpoint
    if (pathname === '/api/security/verify' && req.method === 'POST') {
      const rate = checkRateLimit(req, 'verify', 25);
      if (!rate.allowed) {
        return sendError(
          res,
          429,
          'rate_limited',
          'Too many verification attempts.',
          `Retry after ${rate.retryAfterSec}s.`,
          { 'Retry-After': String(rate.retryAfterSec) }
        );
      }
      if (isBlockedScraperUa(req)) {
        return sendError(
          res,
          403,
          'bot_blocked',
          'Automated clients cannot pass browser verification.'
        );
      }

      const body = await readJsonBody(req);
      const check = verifyChallengeSolution(req, body);
      if (!check.ok) {
        return sendError(
          res,
          403,
          check.escalateCaptcha ? 'captcha_escalated' : 'verification_failed',
          check.reason
        );
      }

      return sendJson(
        res,
        200,
        { verified: true, scope: check.scope, gpuStatus: check.gpuStatus },
        { 'Set-Cookie': buildClearanceCookie(req, check.fpHash, check.scope) }
      );
    }

    // Security check gate on home page (both Node and Vercel __home rewrite)
    if (
      (pathname === '/' || pathname === '/index.html') &&
      (req.method === 'GET' || req.method === 'HEAD')
    ) {
      const rate = checkRateLimit(req, 'home', RATE_LIMIT_API);
      if (!rate.allowed) {
        return sendError(
          res,
          429,
          'rate_limited',
          'Too many requests.',
          `Retry after ${rate.retryAfterSec}s.`,
          { 'Retry-After': String(rate.retryAfterSec) }
        );
      }
      if (isBlockedScraperUa(req)) {
        return sendError(
          res,
          403,
          'bot_blocked',
          'Automated website scraping is blocked.',
          'Visit in a standard web browser.'
        );
      }
      if (!hasValidClearance(req)) {
        const html = renderSecurityCheckHtml(
          createChallenge(req, { scope: 'home' })
        );
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          ...getSecurityHeaders(),
        });
        res.end(req.method === 'HEAD' ? undefined : html);
        return;
      }
      return serveFile(HOME_HTML_PATH, null, res);
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      const rate = checkRateLimit(req, 'health', RATE_LIMIT_API);
      if (!rate.allowed) {
        return sendError(res, 429, 'rate_limited', 'Too many requests');
      }
      const custom = await readCustomEvents();
      return sendJson(res, 200, {
        ok: true,
        shield: 'active',
        customCount: custom.length,
        persistence: getPersistenceMode(),
        ...getCacheStatus(),
      });
    }

    if (
      (pathname === '/api/v1/events/rss' || pathname === '/api/events/rss') &&
      (req.method === 'GET' || req.method === 'HEAD')
    ) {
      if (
        !enforceApiProtection(req, res, {
          bucket: 'rss',
          limit: 30,
          requireClearance: false,
        })
      ) {
        return;
      }

      if (!hasValidApiKey(req) && !hasValidRssClearance(req)) {
        const acceptsHtml = (req.headers.accept || '').includes('text/html');
        if (acceptsHtml) {
          const html = renderSecurityCheckHtml(
            createChallenge(req, { scope: 'rss', forceCaptcha: true })
          );
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            ...getSecurityHeaders(),
          });
          res.end(req.method === 'HEAD' ? undefined : html);
          return;
        }
        return sendError(
          res,
          403,
          'rss_captcha_required',
          'Compulsory arithmetic CAPTCHA required to access the RSS feed.',
          'Solve the arithmetic check in the RSS modal or open /api/v1/events/rss in a browser.'
        );
      }

      const refresh = reqUrl.searchParams.get('refresh') === '1';
      const merged = await getMergedEvents(refresh);
      const filtered = filterEvents(merged.data, reqUrl.searchParams);
      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': 'application/rss+xml; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          ...getSecurityHeaders(),
        });
        res.end();
        return;
      }
      const origin = getRequestOrigin(req, reqUrl);
      const xml = buildEventsRss(filtered, {
        origin,
        selfPath:
          pathname +
          (reqUrl.searchParams.get('status')
            ? `?status=${encodeURIComponent(reqUrl.searchParams.get('status'))}`
            : ''),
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
      if (
        !enforceApiProtection(req, res, {
          bucket: 'events',
          limit: RATE_LIMIT_API,
          requireClearance: true,
        })
      ) {
        return;
      }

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
      if (
        !enforceApiProtection(req, res, {
          bucket: 'events',
          limit: RATE_LIMIT_API,
          requireClearance: true,
        })
      ) {
        return;
      }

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
      if (
        !enforceApiProtection(req, res, {
          bucket: 'pull',
          limit: RATE_LIMIT_PULL,
          requireClearance: true,
        })
      ) {
        return;
      }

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
      if (
        !enforceApiProtection(req, res, {
          bucket: 'pull',
          limit: RATE_LIMIT_PULL,
          requireClearance: true,
        })
      ) {
        return;
      }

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
      if (
        !enforceApiProtection(req, res, {
          bucket: 'events',
          limit: RATE_LIMIT_API,
          requireClearance: true,
        })
      ) {
        return;
      }
      return serveFile(FALLBACK_EVENTS_PATH, null, res);
    }

    if (serveStatic && (req.method === 'GET' || req.method === 'HEAD')) {
      return serveFile(path.join(PUBLIC_DIR, '.' + pathname), PUBLIC_DIR, res);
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
