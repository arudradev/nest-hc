# Hack Club Events & Programs Hub (`nest-hc`)

Unified web directory, interactive timeline chart, and JSON API that merges:
1. Official Hack Club Events API (`https://hackclub.com/api/v1/events`)
2. Hack Club Site Programs (`https://hackclub.com/api/site-programs`) for programs unlisted in `v1/events`
3. On-demand website scraping (`POST /api/pull` & `GET /api/events/:slug?pull=1`) for unlisted Hack Club programs like `carnival.hackclub.com`, `siege.hackclub.com`, and `slushies.hackclub.com`.

## Run

```bash
node server.js
# or
npm start
```

Server listens on `http://0.0.0.0:8080` by default (configurable via `PORT` and `HOST`).

## API Endpoints

- `GET /api/events` (aliases: `/api/v1/events`, `/api/programs`) — Merged programs list (`?status=ongoing|upcoming|ended|unlisted`, `?source=official|site-programs|pulled|unlisted`, `?format=online|in-person|both`, `?q=...`, `?limit=...`, `?refresh=1`)
- `GET /api/events/:slug` — Fetch single program; add `?pull=1` to auto-pull from `https://<slug>.hackclub.com` if missing
- `POST /api/pull` — Pull metadata/dates from `{ "target": "carnival" }` or `{ "target": "https://carnival.hackclub.com" }` and persist into `custom-events.json`
- `DELETE /api/custom-events/:slug` — Remove a pulled custom entry
- `GET /api/health` — Server status and cache info
