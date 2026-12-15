const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const HOME_HTML_PATH = path.join(ROOT_DIR, 'src', 'views', 'index.html');

module.exports = {
  PORT: Number(process.env.PORT || 8080),
  HOST: process.env.HOST || '0.0.0.0',
  ROOT_DIR,
  PUBLIC_DIR,
  DATA_DIR,
  HOME_HTML_PATH,
  UPSTREAM_API_URL: 'https://hackclub.com/api/v1/events',
  SITE_PROGRAMS_API_URL: 'https://hackclub.com/api/site-programs',
  FALLBACK_EVENTS_PATH: path.join(DATA_DIR, 'events.json'),
  FALLBACK_SITE_PROGRAMS_PATH: path.join(DATA_DIR, 'site-programs.json'),
  CUSTOM_EVENTS_PATH: path.join(DATA_DIR, 'custom-events.json'),
  CACHE_TTL_MS: 5 * 60 * 1000,
  MAX_PULL_BYTES: 2 * 1024 * 1024,
  MAX_BODY_BYTES: 64 * 1024,
  MIME_TYPES: {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.xsl': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
  },
  FORMAT_MAP: {
    'In-Person Only': 'in-person',
    'Online Only': 'online',
    Both: 'both',
  },
};
