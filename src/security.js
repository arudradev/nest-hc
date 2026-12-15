const crypto = require('node:crypto');

const CLEARANCE_COOKIE = 'hc_clearance';
const CLEARANCE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CHALLENGE_DIFFICULTY = 3; // leading hex zeros ('000...') -> fast (~20ms) for browsers, stops passive scrapers
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_API = 90;
const RATE_LIMIT_PULL = 15;

const SECRET =
  process.env.SECURITY_SECRET ||
  crypto
    .createHash('sha256')
    .update(
      `nest-hc-shield:${process.env.VERCEL_PROJECT_ID || process.cwd()}`
    )
    .digest('hex');

const BLOCKED_UA_REGEX =
  /(scrapy|python-requests|python-urllib|aiohttp|httpx|curl\/|wget\/|go-http-client|libwww-perl|java\/|apache-httpclient|node-fetch|undici|axios|headlesschrome|phantomjs|selenium|playwright|puppeteer|httrack|zgrab|masscan|sqlmap|nikto|censys|shodan)/i;

const rateBuckets = new Map();

function signPayload(payloadB64) {
  return crypto
    .createHmac('sha256', SECRET)
    .update(payloadB64)
    .digest('base64url');
}

function createSignedToken(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString(
    'base64url'
  );
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

function verifySignedToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = signPayload(payloadB64);

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function hashUa(req) {
  return crypto
    .createHash('sha256')
    .update(String(req.headers['user-agent'] || ''))
    .digest('hex')
    .slice(0, 16);
}

function hasValidClearance(req) {
  const cookies = parseCookies(req);
  const token = cookies[CLEARANCE_COOKIE];
  const payload = verifySignedToken(token);
  if (!payload || payload.type !== 'clearance') return false;
  if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return false;
  if (payload.ua !== hashUa(req)) return false;
  return true;
}

function hasValidApiKey(req) {
  const configured = process.env.API_ACCESS_KEY?.trim();
  if (!configured) return false;
  const headerKey = req.headers['x-api-key'];
  const auth = req.headers.authorization || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const candidate = String(headerKey || bearer || '');
  if (!candidate || candidate.length !== configured.length) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(configured));
}

function isBlockedScraperUa(req) {
  const ua = String(req.headers['user-agent'] || '').trim();
  if (!ua) return true;
  return BLOCKED_UA_REGEX.test(ua);
}

function checkRateLimit(req, bucketName, maxRequests) {
  const ip = getClientIp(req);
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  let entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_WINDOW_MS };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;

  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now > v.resetAt) rateBuckets.delete(k);
    }
  }

  return {
    allowed: entry.count <= maxRequests,
    remaining: Math.max(0, maxRequests - entry.count),
    retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
  };
}

function createChallenge(req) {
  const nonce = crypto.randomBytes(16).toString('hex');
  return {
    nonce,
    difficulty: CHALLENGE_DIFFICULTY,
    token: createSignedToken({
      type: 'challenge',
      nonce,
      ua: hashUa(req),
      exp: Date.now() + CHALLENGE_TTL_MS,
    }),
  };
}

function verifyChallengeSolution(req, body) {
  const { challengeToken, solution } = body || {};
  const payload = verifySignedToken(challengeToken);
  if (!payload || payload.type !== 'challenge') {
    return { ok: false, reason: 'Invalid or tampered challenge token' };
  }
  if (Date.now() > payload.exp) {
    return { ok: false, reason: 'Security challenge expired' };
  }
  if (payload.ua !== hashUa(req)) {
    return { ok: false, reason: 'Browser signature mismatch' };
  }
  if (typeof solution !== 'string' || solution.length > 64) {
    return { ok: false, reason: 'Missing solution' };
  }
  const digest = crypto
    .createHash('sha256')
    .update(`${payload.nonce}:${solution}`)
    .digest('hex');
  if (!digest.startsWith('0'.repeat(CHALLENGE_DIFFICULTY))) {
    return { ok: false, reason: 'Challenge proof failed' };
  }
  return { ok: true };
}

function buildClearanceCookie(req) {
  const token = createSignedToken({
    type: 'clearance',
    ua: hashUa(req),
    exp: Date.now() + CLEARANCE_TTL_MS,
  });
  const isHttps =
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(req.socket?.encrypted);
  const parts = [
    `${CLEARANCE_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.floor(CLEARANCE_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function getSecurityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

function renderSecurityCheckHtml(challenge) {
  const safeToken = JSON.stringify(challenge.token);
  const safeNonce = JSON.stringify(challenge.nonce);
  const diff = Number(challenge.difficulty);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex,nofollow,noarchive" />
  <title>Security Check — Hack Club Events Hub</title>
  <style>
    :root {
      --bg: #eef1f7;
      --card: rgba(255, 255, 255, 0.68);
      --border: rgba(255, 255, 255, 0.88);
      --outer: rgba(15, 23, 42, 0.14);
      --ink: #0f172a;
      --muted: #526075;
      --accent: #ec3750;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #07090e;
        --card: rgba(18, 23, 34, 0.68);
        --border: rgba(255, 255, 255, 0.18);
        --outer: rgba(255, 255, 255, 0.12);
        --ink: #f4f6fb;
        --muted: #9aa4b8;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 1.25rem;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: var(--bg);
      background-image:
        radial-gradient(840px 420px at 12% 0%, rgba(236, 55, 80, 0.16), transparent 62%),
        radial-gradient(760px 440px at 88% 12%, rgba(56, 189, 248, 0.18), transparent 62%);
      color: var(--ink);
    }
    .shield {
      width: min(460px, 100%);
      background: var(--card);
      backdrop-filter: blur(22px) saturate(180%);
      -webkit-backdrop-filter: blur(22px) saturate(180%);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 1.8rem 1.6rem;
      box-shadow:
        0 1px 0 var(--border) inset,
        0 24px 56px -12px rgba(15, 23, 42, 0.25),
        0 0 0 1px var(--outer);
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--accent);
      margin-bottom: 0.75rem;
    }
    .dot {
      width: 8px;
      height: 8px;
      background: var(--accent);
      transform: rotate(45deg);
    }
    h1 {
      margin: 0 0 0.45rem;
      font-size: 1.45rem;
      letter-spacing: -0.02em;
    }
    p {
      margin: 0 0 1.2rem;
      color: var(--muted);
      font-size: 0.92rem;
      line-height: 1.5;
    }
    .progress-bar {
      height: 4px;
      background: var(--outer);
      border-radius: 2px;
      overflow: hidden;
      margin-bottom: 0.85rem;
    }
    .progress-fill {
      height: 100%;
      width: 35%;
      background: linear-gradient(90deg, var(--accent), #3b82f6);
      animation: slide 1.1s infinite ease-in-out;
    }
    @keyframes slide {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(320%); }
    }
    .status {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.78rem;
      color: var(--muted);
    }
    .retry {
      margin-top: 1rem;
      display: none;
      padding: 0.5rem 0.95rem;
      border-radius: 2px;
      border: 1px solid var(--outer);
      background: var(--ink);
      color: var(--bg);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main class="shield">
    <div class="tag"><span class="dot"></span> Anti-Scraping Security Check</div>
    <h1>Verifying your browser</h1>
    <p>
      To protect this website from automated scraping, we run a quick one-time
      browser integrity check before loading the directory.
    </p>
    <div class="progress-bar"><div class="progress-fill" id="bar"></div></div>
    <div class="status" id="status">Running cryptographic browser check...</div>
    <button type="button" class="retry" id="retry-btn">Retry Check</button>
    <noscript>
      <p style="color:#ec3750;margin-top:0.8rem;">
        JavaScript and cookies must be enabled to access this site.
      </p>
    </noscript>
  </main>
  <script>
    (async function () {
      var statusEl = document.getElementById('status');
      var retryBtn = document.getElementById('retry-btn');
      var challengeToken = ${safeToken};
      var nonce = ${safeNonce};
      var prefix = '0'.repeat(${diff});

      async function sha256Hex(str) {
        var bytes = new TextEncoder().encode(str);
        var buf = await crypto.subtle.digest('SHA-256', bytes);
        var arr = new Uint8Array(buf);
        var hex = '';
        for (var i = 0; i < arr.length; i++) {
          hex += arr[i].toString(16).padStart(2, '0');
        }
        return hex;
      }

      async function runCheck() {
        retryBtn.style.display = 'none';
        try {
          if (navigator.webdriver) {
            statusEl.textContent = 'Automated browser detected — manual verification required.';
            retryBtn.style.display = 'inline-block';
            return;
          }
          var counter = 0;
          var solution = '';
          while (counter < 200000) {
            var candidate = counter.toString(36);
            var h = await sha256Hex(nonce + ':' + candidate);
            if (h.startsWith(prefix)) {
              solution = candidate;
              break;
            }
            counter++;
          }
          if (!solution) throw new Error('Could not complete check');
          statusEl.textContent = 'Check passed — unlocking session...';
          var res = await fetch('/api/security/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ challengeToken: challengeToken, solution: solution }),
          });
          if (!res.ok) {
            var errData = await res.json().catch(function () { return {}; });
            throw new Error((errData.error && errData.error.message) || 'Verification rejected');
          }
          window.location.replace(window.location.pathname + window.location.search);
        } catch (err) {
          statusEl.textContent = 'Security check failed: ' + err.message;
          retryBtn.style.display = 'inline-block';
        }
      }

      retryBtn.addEventListener('click', runCheck);
      runCheck();
    })();
  </script>
</body>
</html>`;
}

module.exports = {
  RATE_LIMIT_API,
  RATE_LIMIT_PULL,
  hasValidClearance,
  hasValidApiKey,
  isBlockedScraperUa,
  checkRateLimit,
  createChallenge,
  verifyChallengeSolution,
  buildClearanceCookie,
  getSecurityHeaders,
  renderSecurityCheckHtml,
};
