const crypto = require('node:crypto');

const CLEARANCE_COOKIE = 'hc_clearance';
const RSS_CLEARANCE_COOKIE = 'hc_rss_clearance';
const CLEARANCE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CHALLENGE_DIFFICULTY = 3; // '000...' hex prefix
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_API = 90;
const RATE_LIMIT_PULL = 15;
const BURST_WINDOW_MS = 10 * 1000;
const BURST_THRESHOLD = 20;
const FRAUD_TTL_MS = 15 * 60 * 1000;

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

const SOFTWARE_GPU_REGEX =
  /(swiftshader|llvmpipe|softpipe|mesa\s*offscreen|subzero|angle.*swiftshader|microsoft basic render)/i;

const rateBuckets = new Map();
const burstBuckets = new Map();
const fraudScores = new Map();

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

function hashAnswer(nonce, answer) {
  return crypto
    .createHmac('sha256', SECRET)
    .update(`${nonce}:ans:${String(answer || '').trim().toLowerCase()}`)
    .digest('hex');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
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

function addFraudScore(req, points, reason) {
  const ip = getClientIp(req);
  const now = Date.now();
  let entry = fraudScores.get(ip);
  if (!entry || now > entry.expiresAt) {
    entry = { score: 0, reasons: [], expiresAt: now + FRAUD_TTL_MS };
  }
  entry.score += points;
  entry.expiresAt = now + FRAUD_TTL_MS;
  if (reason && !entry.reasons.includes(reason)) {
    entry.reasons.push(reason);
  }
  fraudScores.set(ip, entry);

  if (fraudScores.size > 5000) {
    for (const [k, v] of fraudScores.entries()) {
      if (now > v.expiresAt) fraudScores.delete(k);
    }
  }
  return entry;
}

function getFraudState(req) {
  const ip = getClientIp(req);
  const now = Date.now();
  const entry = fraudScores.get(ip);
  let score = 0;
  const reasons = [];

  if (entry && now <= entry.expiresAt) {
    score += entry.score;
    reasons.push(...entry.reasons);
  }

  // Burst velocity check
  let burst = burstBuckets.get(ip);
  if (!burst || now > burst.resetAt) {
    burst = { count: 0, resetAt: now + BURST_WINDOW_MS };
    burstBuckets.set(ip, burst);
  }
  burst.count += 1;
  if (burst.count > BURST_THRESHOLD) {
    score += 2;
    reasons.push('Rapid request burst detected');
  }

  // Missing standard browser headers often indicates scripted fetchers
  if (!req.headers['accept-language']) {
    score += 1;
    reasons.push('Missing Accept-Language header');
  }

  const cookies = parseCookies(req);
  if (cookies[CLEARANCE_COOKIE] && !hasValidClearance(req, { recordFraud: false })) {
    score += 3;
    reasons.push('Invalid or tampered clearance cookie');
  }
  if (
    cookies[RSS_CLEARANCE_COOKIE] &&
    !hasValidRssClearance(req, { recordFraud: false })
  ) {
    score += 3;
    reasons.push('Invalid or tampered RSS clearance cookie');
  }

  return {
    flagged: score >= 2,
    score,
    reasons,
  };
}

function hasValidClearance(req, { recordFraud = true } = {}) {
  const cookies = parseCookies(req);
  const token = cookies[CLEARANCE_COOKIE];
  if (!token) return false;
  const payload = verifySignedToken(token);
  if (
    !payload ||
    payload.type !== 'clearance' ||
    typeof payload.exp !== 'number' ||
    Date.now() > payload.exp ||
    payload.ua !== hashUa(req)
  ) {
    if (recordFraud) {
      addFraudScore(req, 3, 'Invalid or tampered clearance token');
    }
    return false;
  }
  return true;
}

function hasValidRssClearance(req, { recordFraud = true } = {}) {
  const cookies = parseCookies(req);
  const token = cookies[RSS_CLEARANCE_COOKIE];
  if (!token) return false;
  const payload = verifySignedToken(token);
  if (
    !payload ||
    payload.type !== 'rss-clearance' ||
    typeof payload.exp !== 'number' ||
    Date.now() > payload.exp ||
    payload.ua !== hashUa(req)
  ) {
    if (recordFraud) {
      addFraudScore(req, 3, 'Invalid or tampered RSS clearance token');
    }
    return false;
  }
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

function randInt(min, max) {
  return crypto.randomInt(min, max + 1);
}

function randChoice(arr) {
  return arr[crypto.randomInt(0, arr.length)];
}

function svgNoiseLayer(width, height, linesCount = 6, dotsCount = 26) {
  const colors = ['#ec3750', '#3b82f6', '#8b5cf6', '#10b981', '#f97316'];
  const parts = [];
  for (let i = 0; i < linesCount; i++) {
    const x1 = randInt(0, Math.floor(width * 0.25));
    const y1 = randInt(4, height - 4);
    const cx = randInt(Math.floor(width * 0.25), Math.floor(width * 0.75));
    const cy = randInt(0, height);
    const x2 = randInt(Math.floor(width * 0.7), width);
    const y2 = randInt(4, height - 4);
    const color = randChoice(colors);
    const op = (randInt(22, 48) / 100).toFixed(2);
    parts.push(
      `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="1.5" opacity="${op}" />`
    );
  }
  for (let i = 0; i < dotsCount; i++) {
    const cx = randInt(4, width - 4);
    const cy = randInt(4, height - 4);
    const r = (randInt(8, 22) / 10).toFixed(1);
    const color = randChoice(colors);
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" opacity="0.32" />`
    );
  }
  return parts.join('');
}

function buildTextSvg(chars) {
  const width = 270;
  const height = 84;
  const palette = ['#0f172a', '#be123c', '#1d4ed8', '#6d28d9', '#047857'];
  const tokens = Array.isArray(chars) ? chars : chars.split('');
  const step = Math.floor((width - 36) / tokens.length);
  const glyphs = tokens
    .map((ch, idx) => {
      const x = 22 + idx * step + randInt(-3, 4);
      const y = 52 + randInt(-6, 7);
      const rot = randInt(-18, 18);
      const scale = (randInt(94, 112) / 100).toFixed(2);
      const color = randChoice(palette);
      return `<text x="${x}" y="${y}" fill="${color}" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="28" font-weight="800" transform="rotate(${rot} ${x} ${y}) scale(${scale})">${ch}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Security challenge image">
    <rect width="100%" height="100%" fill="#f8fafc" />
    ${svgNoiseLayer(width, height, 6, 28)}
    ${glyphs}
  </svg>`;
}

function generateLowNumberArithmeticCaptcha() {
  const ops = ['+', '-', '*', '/'];
  const op = randChoice(ops);
  let a;
  let b;
  let displayOp;
  let ans;

  if (op === '+') {
    a = randInt(1, 15);
    b = randInt(1, 15);
    displayOp = '+';
    ans = a + b;
  } else if (op === '-') {
    a = randInt(4, 18);
    b = randInt(1, a - 1);
    displayOp = '−';
    ans = a - b;
  } else if (op === '*') {
    a = randInt(2, 9);
    b = randInt(2, 9);
    displayOp = '×';
    ans = a * b;
  } else {
    // Exact integer division of small numbers
    ans = randInt(2, 9);
    b = randInt(2, 9);
    a = ans * b;
    displayOp = '÷';
  }

  const tokens = [...String(a), displayOp, ...String(b)];
  return {
    mode: 'arithmetic',
    op,
    prompt: `Solve this arithmetic check (${a} ${displayOp} ${b} style — enter a whole number):`.replace(
      `${a} ${displayOp} ${b} style — `,
      ''
    ),
    svg: buildTextSvg(tokens),
    options: null,
    answer: String(ans),
  };
}

function drawShapeSvg(kind, cx, cy, size, color, rot) {
  if (kind === 'star') {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? size : size * 0.45;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      pts.push(
        `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`
      );
    }
    return `<polygon points="${pts.join(' ')}" fill="${color}" transform="rotate(${rot} ${cx} ${cy})" />`;
  }
  if (kind === 'diamond') {
    const pts = [
      `${cx},${cy - size}`,
      `${cx + size * 0.8},${cy}`,
      `${cx},${cy + size}`,
      `${cx - size * 0.8},${cy}`,
    ];
    return `<polygon points="${pts.join(' ')}" fill="${color}" transform="rotate(${rot} ${cx} ${cy})" />`;
  }
  const pts = [
    `${cx},${cy - size}`,
    `${cx + size * 0.9},${cy + size * 0.8}`,
    `${cx - size * 0.9},${cy + size * 0.8}`,
  ];
  return `<polygon points="${pts.join(' ')}" fill="${color}" transform="rotate(${rot} ${cx} ${cy})" />`;
}

function generateRandomizedCaptcha(scope = 'home') {
  if (scope === 'rss') {
    return generateLowNumberArithmeticCaptcha();
  }

  const mode = randChoice(['code', 'arithmetic', 'shapes']);

  if (mode === 'arithmetic') {
    return generateLowNumberArithmeticCaptcha();
  }

  if (mode === 'code') {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    return {
      mode: 'code',
      prompt: 'Type the 4 characters shown below (case-insensitive):',
      svg: buildTextSvg(code),
      options: null,
      answer: code.toLowerCase(),
    };
  }

  const targetKinds = [
    { kind: 'star', label: 'Crimson Stars', color: '#ec3750' },
    { kind: 'diamond', label: 'Blue Diamonds', color: '#2563eb' },
    { kind: 'triangle', label: 'Green Triangles', color: '#059669' },
  ];
  const target = randChoice(targetKinds);
  const decoys = targetKinds.filter((t) => t.kind !== target.kind);
  const targetCount = randInt(2, 5);
  const decoyCount = randInt(3, 5);
  const total = targetCount + decoyCount;

  const items = [];
  for (let i = 0; i < targetCount; i++) items.push(target);
  for (let i = 0; i < decoyCount; i++) items.push(randChoice(decoys));

  for (let i = items.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }

  const width = 280;
  const height = 88;
  const slotW = Math.floor((width - 24) / total);
  const shapesSvg = items
    .map((item, idx) => {
      const cx = 18 + idx * slotW + Math.floor(slotW / 2) + randInt(-3, 3);
      const cy = 44 + randInt(-16, 16);
      const size = randInt(10, 14);
      const rot = randInt(-30, 30);
      return drawShapeSvg(item.kind, cx, cy, size, item.color, rot);
    })
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Shape counting security challenge">
    <rect width="100%" height="100%" fill="#f8fafc" />
    ${svgNoiseLayer(width, height, 5, 20)}
    ${shapesSvg}
  </svg>`;

  return {
    mode: 'shapes',
    prompt: `How many ${target.label} are in the image?`,
    svg,
    options: ['1', '2', '3', '4', '5', '6'],
    answer: String(targetCount),
  };
}

function evaluateFingerprint(fp, { requireInteraction = true } = {}) {
  if (!fp || typeof fp !== 'object') {
    return { ok: false, hardBlock: true, reason: 'Missing browser & GPU fingerprint' };
  }

  if (fp.webdriver === true) {
    return {
      ok: false,
      hardBlock: true,
      reason: 'Automated WebDriver environment detected',
    };
  }

  if (Array.isArray(fp.automationFlags) && fp.automationFlags.length > 0) {
    return {
      ok: false,
      hardBlock: true,
      reason: `Automation hook detected (${fp.automationFlags[0]})`,
    };
  }

  if (
    Number(fp.outerWidth) <= 0 ||
    Number(fp.outerHeight) <= 0 ||
    Number(fp.screenWidth) <= 0 ||
    Number(fp.screenHeight) <= 0
  ) {
    return {
      ok: false,
      hardBlock: true,
      reason: 'Headless zero-dimension viewport detected',
    };
  }

  if (Number(fp.languagesCount) <= 0) {
    return {
      ok: false,
      hardBlock: true,
      reason: 'Browser locale signals missing',
    };
  }

  if (typeof fp.canvasHash !== 'string' || fp.canvasHash.length < 8) {
    return {
      ok: false,
      hardBlock: false,
      escalateCaptcha: true,
      reason: 'Canvas rendering signal missing — solve CAPTCHA',
    };
  }

  if (requireInteraction) {
    if (Number(fp.interactionMs) < 250) {
      return {
        ok: false,
        hardBlock: false,
        escalateCaptcha: true,
        reason: 'Submission too fast — verify manually',
      };
    }
    if (Number(fp.pointerEvents) + Number(fp.keyEvents) < 1) {
      return {
        ok: false,
        hardBlock: false,
        escalateCaptcha: true,
        reason: 'No human pointer or keyboard interaction detected',
      };
    }
  }

  const renderer = String(fp.webglRenderer || '');
  const vendor = String(fp.webglVendor || '');
  const combinedGpu = `${vendor} ${renderer}`.trim();
  const isSoftwareGpu = !combinedGpu || SOFTWARE_GPU_REGEX.test(combinedGpu);

  if (isSoftwareGpu && Number(fp.pluginsCount) === 0 && !requireInteraction) {
    // During silent home check, escalate software GPU + 0 plugins to mandatory CAPTCHA
    return {
      ok: false,
      hardBlock: false,
      escalateCaptcha: true,
      reason: `Suspicious GPU/plugin profile (${renderer || 'unavailable'})`,
    };
  }

  if (
    isSoftwareGpu &&
    requireInteraction &&
    Number(fp.pluginsCount) === 0 &&
    Number(fp.pointerEvents) < 1
  ) {
    return {
      ok: false,
      hardBlock: true,
      reason: `Headless software GPU driver rejected (${renderer || 'unavailable'})`,
    };
  }

  const fpHash = crypto
    .createHash('sha256')
    .update(
      [
        vendor,
        renderer,
        fp.canvasHash,
        fp.timezone || '',
        fp.platform || '',
        fp.hardwareConcurrency || '',
      ].join('|')
    )
    .digest('hex')
    .slice(0, 16);

  return {
    ok: true,
    fpHash,
    gpuStatus: isSoftwareGpu ? 'software' : 'hardware',
  };
}

function createChallenge(req, { scope = 'home', forceCaptcha = false } = {}) {
  const cleanScope = scope === 'rss' ? 'rss' : 'home';
  const fraud = getFraudState(req);
  const captchaRequired =
    cleanScope === 'rss' || Boolean(forceCaptcha) || fraud.flagged;

  const nonce = crypto.randomBytes(16).toString('hex');
  const captcha = generateRandomizedCaptcha(cleanScope);

  return {
    scope: cleanScope,
    nonce,
    difficulty: CHALLENGE_DIFFICULTY,
    captchaRequired,
    fraudReasons: fraud.reasons,
    captchaMode: captcha.mode,
    captchaPrompt: captcha.prompt,
    captchaSvg: captcha.svg,
    captchaOptions: captcha.options,
    token: createSignedToken({
      type: 'challenge',
      scope: cleanScope,
      captchaRequired,
      nonce,
      ua: hashUa(req),
      answerHash: hashAnswer(nonce, captcha.answer),
      exp: Date.now() + CHALLENGE_TTL_MS,
    }),
  };
}

function verifyChallengeSolution(req, body) {
  const {
    challengeToken,
    solution,
    captchaAnswer,
    mode = 'captcha',
    fingerprint,
  } = body || {};

  const payload = verifySignedToken(challengeToken);
  if (!payload || payload.type !== 'challenge') {
    addFraudScore(req, 3, 'Tampered challenge token');
    return { ok: false, reason: 'Invalid or tampered challenge token' };
  }
  if (Date.now() > payload.exp) {
    return { ok: false, reason: 'Security challenge expired' };
  }
  if (payload.ua !== hashUa(req)) {
    addFraudScore(req, 3, 'User-Agent mismatch during verification');
    return { ok: false, reason: 'Browser signature mismatch' };
  }
  if (typeof solution !== 'string' || solution.length > 64) {
    addFraudScore(req, 2, 'Missing PoW solution');
    return { ok: false, reason: 'Missing proof solution' };
  }

  const digest = crypto
    .createHash('sha256')
    .update(`${payload.nonce}:${solution}`)
    .digest('hex');
  if (!digest.startsWith('0'.repeat(CHALLENGE_DIFFICULTY))) {
    addFraudScore(req, 2, 'Invalid PoW solution');
    return { ok: false, reason: 'Cryptographic proof failed' };
  }

  const isRss = payload.scope === 'rss';
  const fraudNow = getFraudState(req);
  const mustSolveCaptcha =
    isRss || payload.captchaRequired || fraudNow.flagged || mode !== 'auto';

  const fpCheck = evaluateFingerprint(fingerprint, {
    requireInteraction: mustSolveCaptcha,
  });

  if (!fpCheck.ok) {
    if (fpCheck.hardBlock) {
      addFraudScore(req, 4, fpCheck.reason);
      return { ok: false, reason: fpCheck.reason };
    }
    if (fpCheck.escalateCaptcha && !mustSolveCaptcha) {
      addFraudScore(req, 2, fpCheck.reason);
      return {
        ok: false,
        escalateCaptcha: true,
        reason: fpCheck.reason,
      };
    }
    addFraudScore(req, 2, fpCheck.reason);
    return { ok: false, reason: fpCheck.reason };
  }

  if (mustSolveCaptcha) {
    const expectedHash = payload.answerHash;
    const submittedHash = hashAnswer(payload.nonce, captchaAnswer);
    if (
      !expectedHash ||
      expectedHash.length !== submittedHash.length ||
      !crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(submittedHash))
    ) {
      addFraudScore(req, 2, 'Failed CAPTCHA answer');
      return {
        ok: false,
        escalateCaptcha: true,
        reason: 'Incorrect CAPTCHA answer — please try again',
      };
    }
  }

  return {
    ok: true,
    scope: payload.scope,
    fpHash: fpCheck.fpHash,
    gpuStatus: fpCheck.gpuStatus,
  };
}

function buildClearanceCookie(req, fpHash = '', scope = 'home') {
  const isRss = scope === 'rss';
  const cookieName = isRss ? RSS_CLEARANCE_COOKIE : CLEARANCE_COOKIE;
  const token = createSignedToken({
    type: isRss ? 'rss-clearance' : 'clearance',
    ua: hashUa(req),
    fp: fpHash,
    exp: Date.now() + CLEARANCE_TTL_MS,
  });
  const isHttps =
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(req.socket?.encrypted);
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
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
  const initialJson = JSON.stringify({
    scope: challenge.scope,
    token: challenge.token,
    nonce: challenge.nonce,
    difficulty: challenge.difficulty,
    captchaRequired: challenge.captchaRequired,
    fraudReasons: challenge.fraudReasons,
    captchaMode: challenge.captchaMode,
    captchaPrompt: challenge.captchaPrompt,
    captchaSvg: challenge.captchaSvg,
    captchaOptions: challenge.captchaOptions,
  }).replace(/</g, '\\u003c');

  const isRss = challenge.scope === 'rss';
  const heading = isRss
    ? 'RSS Feed Security Check'
    : challenge.captchaRequired
      ? 'Unusual Activity — Security Check'
      : 'Verifying your browser';
  const subtitle = isRss
    ? 'Compulsory arithmetic check (+, −, ×, ÷) + GPU/browser verification required to open the RSS feed.'
    : challenge.captchaRequired
      ? 'Suspicious or automated activity was detected. Complete the CAPTCHA below to continue.'
      : 'Running quick GPU driver & browser check. Solving the CAPTCHA is optional unless flagged.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex,nofollow,noarchive" />
  <title>${heading} — Hack Club Events Hub</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style>
    :root {
      --bg: #eef1f7;
      --card: rgba(255, 255, 255, 0.72);
      --border: rgba(255, 255, 255, 0.9);
      --outer: rgba(15, 23, 42, 0.14);
      --ink: #0f172a;
      --muted: #526075;
      --soft: rgba(255, 255, 255, 0.56);
      --accent: #ec3750;
      --ok: #059669;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #07090e;
        --card: rgba(18, 23, 34, 0.72);
        --border: rgba(255, 255, 255, 0.18);
        --outer: rgba(255, 255, 255, 0.12);
        --ink: #f4f6fb;
        --muted: #9aa4b8;
        --soft: rgba(255, 255, 255, 0.06);
        --ok: #34d399;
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
        radial-gradient(880px 440px at 10% 0%, rgba(236, 55, 80, 0.16), transparent 62%),
        radial-gradient(800px 460px at 90% 10%, rgba(56, 189, 248, 0.18), transparent 62%);
      color: var(--ink);
    }
    .shield {
      width: min(500px, 100%);
      background: var(--card);
      backdrop-filter: blur(22px) saturate(180%);
      -webkit-backdrop-filter: blur(22px) saturate(180%);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 1.65rem 1.55rem;
      box-shadow:
        0 1px 0 var(--border) inset,
        0 26px 60px -12px rgba(15, 23, 42, 0.28),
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
      margin-bottom: 0.65rem;
    }
    .dot {
      width: 8px;
      height: 8px;
      background: var(--accent);
      transform: rotate(45deg);
    }
    h1 {
      margin: 0 0 0.35rem;
      font-size: 1.45rem;
      letter-spacing: -0.025em;
    }
    .sub {
      margin: 0 0 1rem;
      color: var(--muted);
      font-size: 0.9rem;
    }
    .diag-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.45rem;
      margin-bottom: 1rem;
    }
    .diag-item {
      background: var(--soft);
      border: 1px solid var(--outer);
      border-radius: 2px;
      padding: 0.45rem 0.6rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.71rem;
      color: var(--muted);
    }
    .diag-item strong {
      display: block;
      color: var(--ink);
      font-size: 0.74rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .captcha-box {
      background: var(--soft);
      border: 1px solid var(--outer);
      border-radius: 3px;
      padding: 0.9rem;
      margin-bottom: 0.9rem;
    }
    .captcha-prompt {
      font-size: 0.86rem;
      font-weight: 600;
      margin: 0 0 0.65rem;
    }
    .captcha-svg-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .captcha-svg-wrap {
      border: 1px solid var(--outer);
      border-radius: 2px;
      overflow: hidden;
      background: #f8fafc;
      line-height: 0;
    }
    .refresh-btn {
      padding: 0.45rem 0.7rem;
      border-radius: 2px;
      border: 1px solid var(--outer);
      background: var(--card);
      color: var(--ink);
      font: inherit;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }
    .answer-input {
      width: 100%;
      padding: 0.58rem 0.75rem;
      border-radius: 2px;
      border: 1px solid var(--outer);
      background: var(--card);
      color: var(--ink);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.95rem;
      letter-spacing: 0.08em;
    }
    .answer-options {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 0.4rem;
    }
    .opt-btn {
      padding: 0.5rem 0;
      border-radius: 2px;
      border: 1px solid var(--outer);
      background: var(--card);
      color: var(--ink);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.92rem;
      font-weight: 700;
      cursor: pointer;
    }
    .opt-btn.selected {
      background: var(--ink);
      color: var(--bg);
      border-color: var(--ink);
    }
    .actions-row {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .submit-btn {
      flex: 1 1 200px;
      padding: 0.64rem 1rem;
      border-radius: 2px;
      border: 1px solid var(--outer);
      background: var(--ink);
      color: var(--bg);
      font: inherit;
      font-size: 0.9rem;
      font-weight: 700;
      cursor: pointer;
    }
    .submit-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .status {
      margin-top: 0.7rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.76rem;
      color: var(--muted);
    }
    .status.err { color: var(--accent); }
    .status.ok { color: var(--ok); }
  </style>
</head>
<body>
  <main class="shield">
    <div class="tag"><span class="dot"></span> ${isRss ? 'Compulsory RSS Security Check' : 'Anti-Bot Security Shield'}</div>
    <h1 id="shield-title">${heading}</h1>
    <p class="sub" id="shield-sub">${subtitle}</p>

    <div class="diag-grid">
      <div class="diag-item">GPU Driver<strong id="diag-gpu">Inspecting WebGL...</strong></div>
      <div class="diag-item">Browser Integrity<strong id="diag-bot">Inspecting...</strong></div>
      <div class="diag-item">Canvas Fingerprint<strong id="diag-canvas">Computing...</strong></div>
      <div class="diag-item">Hardware Threads<strong id="diag-hw">Checking...</strong></div>
    </div>

    <form id="verify-form" class="captcha-box" style="${challenge.captchaRequired ? '' : 'display:none;'}">
      <p class="captcha-prompt" id="captcha-prompt"></p>
      <div class="captcha-svg-row">
        <div class="captcha-svg-wrap" id="captcha-svg"></div>
        <button type="button" class="refresh-btn" id="new-captcha-btn">New Problem</button>
      </div>
      <input
        id="captcha-input"
        class="answer-input"
        type="text"
        autocomplete="off"
        placeholder="Enter answer..."
      />
      <div id="captcha-options" class="answer-options" style="display:none;"></div>
    </form>

    <div class="actions-row">
      <button type="button" id="verify-submit-btn" class="submit-btn" style="${challenge.captchaRequired ? '' : 'display:none;'}">
        Verify &amp; Continue
      </button>
      ${challenge.captchaRequired ? '' : '<button type="button" id="optional-captcha-btn" class="refresh-btn">Solve Optional CAPTCHA</button>'}
    </div>

    <div class="status" id="status">${challenge.captchaRequired ? 'Complete the challenge above to continue.' : 'Checking browser & GPU automatically...'}</div>
    <noscript>
      <p style="color:#ec3750;margin-top:0.8rem;">
        JavaScript and cookies must be enabled to pass this security check.
      </p>
    </noscript>
  </main>

  <script>
    (function () {
      var challenge = ${initialJson};
      var startedAt = Date.now();
      var pointerEvents = 0;
      var keyEvents = 0;
      var selectedOption = '';
      var manualMode = Boolean(challenge.captchaRequired);

      var formEl = document.getElementById('verify-form');
      var promptEl = document.getElementById('captcha-prompt');
      var svgWrap = document.getElementById('captcha-svg');
      var inputEl = document.getElementById('captcha-input');
      var optionsEl = document.getElementById('captcha-options');
      var newBtn = document.getElementById('new-captcha-btn');
      var submitBtn = document.getElementById('verify-submit-btn');
      var optBtn = document.getElementById('optional-captcha-btn');
      var statusEl = document.getElementById('status');
      var titleEl = document.getElementById('shield-title');
      var subEl = document.getElementById('shield-sub');

      document.addEventListener('pointermove', function () { pointerEvents++; }, { passive: true });
      document.addEventListener('pointerdown', function () { pointerEvents++; }, { passive: true });
      document.addEventListener('keydown', function () { keyEvents++; }, { passive: true });

      function detectAutomationFlags() {
        var flags = [];
        var suspects = [
          '__playwright', '__pw_manual', 'callPhantom', '_phantom',
          '__nightmare', '__selenium_unwrapped', '__webdriver_evaluate',
          '__driver_evaluate', '__fxdriver_unwrapped'
        ];
        for (var i = 0; i < suspects.length; i++) {
          if (suspects[i] in window) flags.push(suspects[i]);
        }
        try {
          for (var k in document) {
            if (k.indexOf('$cdc_') === 0 || k.indexOf('$wdc_') === 0) {
              flags.push(k);
              break;
            }
          }
        } catch (_) {}
        return flags;
      }

      function getWebglInfo() {
        var vendor = '';
        var renderer = '';
        try {
          var canvas = document.createElement('canvas');
          var gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
          if (gl) {
            var ext = gl.getExtension('WEBGL_debug_renderer_info');
            if (ext) {
              vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '';
              renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
            }
            if (!renderer) renderer = gl.getParameter(gl.RENDERER) || '';
            if (!vendor) vendor = gl.getParameter(gl.VENDOR) || '';
          }
        } catch (_) {}
        return { vendor: String(vendor), renderer: String(renderer) };
      }

      function computeCanvasHash() {
        try {
          var c = document.createElement('canvas');
          c.width = 220;
          c.height = 44;
          var ctx = c.getContext('2d');
          ctx.textBaseline = 'top';
          ctx.font = '14px monospace';
          ctx.fillStyle = '#ec3750';
          ctx.fillRect(10, 8, 90, 22);
          ctx.fillStyle = '#0f172a';
          ctx.fillText('nest-hc#fp26', 14, 12);
          var raw = c.toDataURL();
          var hash = 2166136261;
          for (var i = 0; i < raw.length; i++) {
            hash ^= raw.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
          }
          return (hash >>> 0).toString(16).padStart(8, '0');
        } catch (_) {
          return '';
        }
      }

      var webgl = getWebglInfo();
      var canvasHash = computeCanvasHash();
      var autoFlags = detectAutomationFlags();

      document.getElementById('diag-gpu').textContent =
        webgl.renderer || 'Software / Unavailable';
      document.getElementById('diag-bot').textContent =
        navigator.webdriver || autoFlags.length ? 'Automation Flagged' : 'Clean Browser';
      document.getElementById('diag-canvas').textContent =
        canvasHash || 'Blocked';
      document.getElementById('diag-hw').textContent =
        (navigator.hardwareConcurrency || '?') + ' cores · ' + (navigator.plugins ? navigator.plugins.length : 0) + ' plugins';

      function collectFingerprint() {
        return {
          webdriver: Boolean(navigator.webdriver),
          automationFlags: detectAutomationFlags(),
          webglVendor: webgl.vendor,
          webglRenderer: webgl.renderer,
          canvasHash: canvasHash,
          outerWidth: window.outerWidth,
          outerHeight: window.outerHeight,
          screenWidth: window.screen ? window.screen.width : 0,
          screenHeight: window.screen ? window.screen.height : 0,
          languagesCount: navigator.languages ? navigator.languages.length : 0,
          pluginsCount: navigator.plugins ? navigator.plugins.length : 0,
          hardwareConcurrency: navigator.hardwareConcurrency || 0,
          platform: navigator.platform || '',
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          pointerEvents: pointerEvents,
          keyEvents: keyEvents,
          interactionMs: Date.now() - startedAt,
        };
      }

      function renderChallenge(ch) {
        challenge = ch;
        selectedOption = '';
        promptEl.textContent = ch.captchaPrompt;
        svgWrap.innerHTML = ch.captchaSvg;

        if (Array.isArray(ch.captchaOptions) && ch.captchaOptions.length > 0) {
          inputEl.style.display = 'none';
          optionsEl.style.display = 'grid';
          optionsEl.innerHTML = '';
          ch.captchaOptions.forEach(function (opt) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'opt-btn';
            btn.textContent = opt;
            btn.addEventListener('click', function () {
              selectedOption = opt;
              Array.prototype.forEach.call(optionsEl.children, function (c) {
                c.classList.toggle('selected', c === btn);
              });
            });
            optionsEl.appendChild(btn);
          });
        } else {
          optionsEl.style.display = 'none';
          inputEl.style.display = 'block';
          inputEl.value = '';
          if (manualMode) inputEl.focus();
        }
      }

      function showMandatoryCaptcha(reason) {
        manualMode = true;
        formEl.style.display = '';
        submitBtn.style.display = '';
        if (optBtn) optBtn.style.display = 'none';
        titleEl.textContent = 'Security CAPTCHA Required';
        if (reason) subEl.textContent = reason;
        renderChallenge(challenge);
      }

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

      async function solvePow(nonce, difficulty) {
        var prefix = '0'.repeat(difficulty);
        for (var counter = 0; counter < 250000; counter++) {
          var cand = counter.toString(36);
          var h = await sha256Hex(nonce + ':' + cand);
          if (h.startsWith(prefix)) return cand;
        }
        throw new Error('Proof timeout');
      }

      async function refreshChallenge() {
        statusEl.className = 'status';
        statusEl.textContent = 'Generating new randomized problem...';
        try {
          var url = '/api/security/challenge?scope=' + encodeURIComponent(challenge.scope || 'home');
          var res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          var data = await res.json();
          renderChallenge(data);
          statusEl.textContent = 'New problem ready.';
        } catch (err) {
          statusEl.className = 'status err';
          statusEl.textContent = 'Could not load new problem: ' + err.message;
        }
      }

      async function submitVerification(mode) {
        var answer = '';
        if (mode === 'captcha') {
          answer = challenge.captchaOptions ? selectedOption : inputEl.value.trim();
          if (!answer) {
            statusEl.className = 'status err';
            statusEl.textContent = 'Please enter or select your answer first.';
            return;
          }
        }

        submitBtn.disabled = true;
        statusEl.className = 'status';
        statusEl.textContent = mode === 'auto'
          ? 'Verifying GPU driver & browser integrity...'
          : 'Verifying CAPTCHA, GPU & fingerprint...';

        try {
          var solution = await solvePow(challenge.nonce, challenge.difficulty);
          var res = await fetch('/api/security/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              scope: challenge.scope || 'home',
              mode: mode,
              challengeToken: challenge.token,
              solution: solution,
              captchaAnswer: answer,
              fingerprint: collectFingerprint(),
            }),
          });
          var body = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            if (body.error && body.error.code === 'captcha_escalated') {
              showMandatoryCaptcha(body.error.message);
              statusEl.className = 'status err';
              statusEl.textContent = body.error.message;
              submitBtn.disabled = false;
              return;
            }
            throw new Error((body.error && body.error.message) || 'Verification rejected');
          }

          statusEl.className = 'status ok';
          statusEl.textContent = 'Verified — unlocking...';
          window.location.replace(window.location.pathname + window.location.search);
        } catch (err) {
          statusEl.className = 'status err';
          statusEl.textContent = err.message;
          submitBtn.disabled = false;
        }
      }

      newBtn.addEventListener('click', refreshChallenge);
      submitBtn.addEventListener('click', function () { submitVerification('captcha'); });
      document.getElementById('verify-form').addEventListener('submit', function (e) {
        e.preventDefault();
        submitVerification('captcha');
      });

      if (optBtn) {
        optBtn.addEventListener('click', function () {
          showMandatoryCaptcha('Optional CAPTCHA verification enabled.');
          statusEl.textContent = 'Solve the challenge above and click Verify & Continue.';
        });
      }

      renderChallenge(challenge);

      if (!challenge.captchaRequired) {
        setTimeout(function () {
          if (!manualMode) submitVerification('auto');
        }, 120);
      }
    })();
  </script>
</body>
</html>`;
}

module.exports = {
  RATE_LIMIT_API,
  RATE_LIMIT_PULL,
  hasValidClearance,
  hasValidRssClearance,
  hasValidApiKey,
  isBlockedScraperUa,
  getFraudState,
  checkRateLimit,
  createChallenge,
  verifyChallengeSolution,
  buildClearanceCookie,
  getSecurityHeaders,
  renderSecurityCheckHtml,
};
