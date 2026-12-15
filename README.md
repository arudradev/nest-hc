# Hack Club Events & Programs Hub (`nest-hc`)

Interactive web directory, timeline chart, and unified JSON API for all Hack Club programs.

## Features

- **Unified API & UI** combining:
  1. Official Hack Club Events (`https://hackclub.com/api/v1/events`)
  2. Hack Club Site Programs (`https://hackclub.com/api/site-programs`) for unlisted programs (`Carnival`, `Siege`, `Hackpad`, `Arcade`, etc.)
  3. On-demand website scraping (`POST /api/pull` & `GET /api/events/:slug?pull=1`)
- **Time Left & Indefinite Events Timeline Chart** (months on X-axis, events on Y-axis, `Today` marker, `≤14d` urgency highlighting, and `∞ Ongoing` bars)
- **Dark / Light Theme**, **Grid & Compact Table Views**, **Bookmarks**, **Keyboard Shortcuts** (`/` to search, `Escape` to close), and **Built-in API Playground**

## Project Structure

```text
nest-hc/
├── package.json
├── vercel.json             # Vercel static output + serverless rewrites
├── README.md
├── api/
│   └── index.js            # Vercel Serverless Function entrypoint
├── public/                 # Static assets
│   ├── styles.css          # Sharp glassy light/dark theme
│   ├── app.js              # Interactive filtering, timeline, bookmarks, and API UI
│   ├── rss.xsl             # Browser XSLT stylesheet for RSS feeds
│   └── robots.txt          # Disallows scraping crawlers & AI bots
├── src/                    # Shared Node.js HTTP server & API modules
│   ├── views/
│   │   └── index.html      # Main app shell (served only after security check)
│   ├── server.js           # Standalone Node HTTP entrypoint
│   ├── handler.js          # Shared router for Node & Vercel
│   ├── security.js         # Anti-scraping browser check, rate limiter & UA guard
│   ├── rss.js              # RSS 2.0 XML feed generator
│   ├── config.js           # Paths, port, cache TTL, MIME types
│   ├── puller.js           # Website metadata/date scraper & SSRF guard
│   └── store.js            # Upstream cache, site-programs & custom store
└── data/                   # Fallback snapshots & pulled programs
    ├── events.json
    ├── site-programs.json
    └── custom-events.json
```

---

## Hosting Guide

### Option 1: Vercel (Recommended — Full Website + API)

Vercel hosts both the static frontend (`public/`) and the Node.js Serverless API (`api/index.js`) via `vercel.json`.

#### Deploy via Vercel Dashboard
1. Go to [vercel.com/new](https://vercel.com/new) and import `arudradev/nest-hc`.
2. Leave **Framework Preset** as `Other` (`vercel.json` automatically configures `outputDirectory: "public"` and rewrites `/api/*` to `api/index.js`).
3. Click **Deploy**.

#### Deploy via Vercel CLI
```bash
npm i -g vercel
vercel --prod
```

> **Note on persistence on Vercel:** Vercel serverless functions have a read-only filesystem except `/tmp`. Pre-pulled entries committed in `data/custom-events.json` (like `Carnival`, `Siege`, `Slushies`) are always served. Newly pulled entries via `POST /api/pull` are saved to `/tmp/nest-hc-custom-events.json` for warm function invocations (ephemeral across cold starts). To make new pulls permanent across deployments, commit them to `data/custom-events.json` or add a database (e.g., Upstash Redis / Vercel KV).

---

### Option 2: Ubuntu / Hack Club Nest / VPS (Full Website + Persistent API)

Run directly with Node.js `>=18`:

```bash
npm start
# or
PORT=8080 HOST=0.0.0.0 node src/server.js
```

On Ubuntu, you can run it behind Nginx or Caddy as a `systemd` service; pulls via `POST /api/pull` persist permanently to `data/custom-events.json`.

---

### Option 3: Can It Work on GitHub Pages?

**Partially — frontend only (degraded static mode).**

GitHub Pages only serves static files and **cannot run Node.js (`src/server.js` or `api/index.js`)**.

| Feature | Vercel / Ubuntu Node | GitHub Pages (Static Only) |
| :--- | :--- | :--- |
| Official `v1/events` (314 events + timeline) | Works | Works (`hackclub.com/api/v1/events` sends `Access-Control-Allow-Origin: *`) |
| `site-programs` (106 extra programs) | Works | **Blocked** (`hackclub.com/api/site-programs` has no CORS header) |
| Pull unlisted websites (`POST /api/pull`) | Works | **Unavailable** (no backend proxy / CORS blocked) |
| `/api/events` & API Playground | Works | **Unavailable** |

If you still want a static-only GitHub Pages deploy of the official `v1/events` directory, publish only the `public/` directory (e.g. via GitHub Actions `actions/upload-pages-artifact` with `path: public`). `public/app.js` will automatically fall back from `./api/events` to `https://hackclub.com/api/v1/events`.

---

## Anti-Scraping Security Shield

- **Compulsory RSS Arithmetic CAPTCHA (`/api/v1/events/rss`):** Opening the RSS feed directly or via the UI modal requires solving a randomized lower-number `+`, `−`, `×`, or `÷` CAPTCHA + GPU/browser check to earn the signed `hc_rss_clearance` cookie.
- **Optional First-Visit Check + Fraud Escalation (`/`):** Clean first-time visitors on `/` auto-verify via WebGL GPU driver, canvas & browser integrity checks in ~120ms (with an optional "Solve Optional CAPTCHA" button). If fraudulent activity is detected (tampered cookie, rapid burst, missing browser headers, software/headless GPU, or failed attempts), solving a randomized CAPTCHA becomes mandatory.
- **Bot & Scraper Blocking:** Requests from known scraping/headless UAs (`curl`, `python-requests`, `scrapy`, `playwright`, `puppeteer`, `selenium`, etc.) are rejected with `403`.
- **Protected APIs & Rate Limits:** `/api/events`, `/api/pull`, `/api/custom-events/*`, and `/data/events.json` require a valid `hc_clearance` cookie (or optional `x-api-key` matching `API_ACCESS_KEY`) and enforce per-IP sliding-window rate limits (`429`).
- **Optional Env Vars:**
  - `SECURITY_SECRET`: Custom HMAC secret for signing clearance cookies.
  - `API_ACCESS_KEY`: Optional secret key allowing authorized scripts (`x-api-key` or `Authorization: Bearer <key>`) to query `/api/events` without a browser cookie.

## API Endpoints

- `GET /api/events` (aliases: `/api/v1/events`, `/api/programs`) — Merged programs list (`?status=ongoing|upcoming|ended|unlisted`, `?source=official|site-programs|pulled|unlisted`, `?format=online|in-person|both`, `?q=...`, `?limit=...`, `?refresh=1`)
- `GET /api/v1/events/rss` (alias: `/api/events/rss`) — RSS 2.0 feed for all programs, or live events with `?status=ongoing` / `?status=ongoing,upcoming`
- `GET /api/events/:slug` — Single program lookup (`?pull=1` auto-pulls from `https://<slug>.hackclub.com` if missing)
- `POST /api/pull` — Pull metadata/dates from `{ "target": "carnival" }` or `{ "target": "https://carnival.hackclub.com" }`
- `DELETE /api/custom-events/:slug` — Remove a pulled custom entry
- `GET /api/health` — Server status, persistence mode (`disk` vs `ephemeral-tmp`), and cache timestamps
