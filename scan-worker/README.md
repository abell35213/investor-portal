# Scan worker (ClamAV)

Every upload is scanned before it leaves quarantine. The app (on Vercel) can't run ClamAV, so this
small container does: clamd plus a dependency-free HTTP front (`server.mjs`).

- `POST /scan` with `Authorization: Bearer $SCANNER_TOKEN` and the file bytes (max 26 MiB):
  `200 {"result":"clean"|"infected","signature"?,"scanner"}`, `502` if clamd fails, `401`, `413`.
- `GET /health`: `200` when clamd answers.

The app treats anything but a well-formed answer as "unavailable" and keeps the file in
quarantine; the daily `/api/cron/rescan-documents` job tries again (fail closed). On Vercel Pro,
change its schedule in `vercel.json` to hourly (`0 * * * *`); the Hobby plan allows only daily jobs.

## Local and CI

```bash
export SCANNER_TOKEN=$(openssl rand -hex 32)
docker compose -f scan-worker/docker-compose.yml up -d --wait   # http://127.0.0.1:8090
```

Uses the public `clamav/clamav:stable` (signatures included) and `node:22-alpine` images. clamd's
size limits are raised above 25 MB and `AlertExceedsMax` is on, so a file clamd can't fully scan
is reported as infected rather than passed.

## Production (staging first)

Build `scan-worker/Dockerfile` (clamd, freshclam and the worker in one container) and run it on
any host that runs containers with about 2 GB of memory and HTTPS in front, for example Fly.io,
Railway or Render (roughly $5–10 a month). Then:

1. Set `SCANNER_TOKEN` on the worker to 32+ random characters (`openssl rand -hex 32`).
2. In Vercel set `SCANNER_URL` (the worker's HTTPS URL) and the same `SCANNER_TOKEN`.
3. Check `GET /health`, then upload the EICAR test file through the portal: it must be blocked.

Never expose clamd's port 3310: it has no authentication. Keep the worker private to the app if
the host supports it. freshclam updates the signatures several times a day.
