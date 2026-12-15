# Hack Club Events & Programs Hub (`nest-hc`)

Interactive web directory, timeline chart, and unified JSON API for all Hack Club programs.

## Project Structure

```text
nest-hc/
├── package.json
├── README.md
├── public/                 # Static frontend UI
│   ├── index.html          # Main layout, modals, and API playground
│   ├── styles.css          # Light/dark theme, cards, table, and timeline CSS
│   └── app.js              # Interactive filtering, timeline, bookmarks, and API UI
├── src/                    # Node.js HTTP server & API modules
│   ├── server.js           # Server entrypoint & route handlers
│   ├── config.js           # Paths, port, cache TTL, MIME types
│   ├── puller.js           # Website metadata/date scraper & SSRF guard
│   └── store.js            # Upstream API cache, site-programs & custom store
└── data/                   # Local fallback snapshots & pulled programs
    ├── events.json         # Fallback snapshot of /api/v1/events
    ├── site-programs.json  # Fallback snapshot of /api/site-programs
    └── custom-events.json  # Unlisted programs pulled via /api/pull
```

## Run

```bash
npm start
# or
node src/server.js
```

Listens on `http://0.0.0.0:8080` by default (configurable via `PORT` and `HOST`).

## API Endpoints

- `GET /api/events` (aliases: `/api/v1/events`, `/api/programs`) — Merged programs list (`?status=ongoing|upcoming|ended|unlisted`, `?source=official|site-programs|pulled|unlisted`, `?format=online|in-person|both`, `?q=...`, `?limit=...`, `?refresh=1`)
- `GET /api/events/:slug` — Single program lookup (`?pull=1` auto-pulls from `https://<slug>.hackclub.com` if missing)
- `POST /api/pull` — Pull metadata/dates from `{ "target": "carnival" }` or `{ "target": "https://carnival.hackclub.com" }` into `data/custom-events.json`
- `DELETE /api/custom-events/:slug` — Remove a pulled custom entry
- `GET /api/health` — Server status and cache timestamps
