# Investor Portal

Investor portal for a turnkey real estate company (Alabama and Mississippi).
Project rules: [CLAUDE.md](CLAUDE.md). Product spec: [docs/SPEC.md](docs/SPEC.md).

## Requirements

Node 22+, Docker (for local Supabase), and npm. The Supabase CLI is a dev dependency (`npx supabase`).

## Run locally

```bash
npm install
npm run db:start                     # local Supabase in Docker; applies migrations
cp .env.example .env.local
npx supabase status -o env           # copy API_URL / ANON_KEY / SERVICE_ROLE_KEY into .env.local
npm run seed:users -- --target local  # synthetic users for every role, with TOTP enrolled
# Malware scanning for uploads (ClamAV + scan worker; first start takes about a minute):
export SCANNER_TOKEN=$(openssl rand -hex 32)   # also put it and SCANNER_URL=http://127.0.0.1:8090 in .env.local
docker compose -f scan-worker/docker-compose.yml up -d --wait
npm run dev                          # http://localhost:3000
```

Uploads land in a quarantine bucket, are checked by content (PDF, JPEG or PNG, 25 MB), scanned
by ClamAV, re-encoded if they are images (no EXIF or GPS), then stored in `investor-docs` or
`internal-docs`. Without the scanner they stay in quarantine until the daily rescan job can scan
them (make it hourly in `vercel.json` once on Vercel Pro; Hobby allows only daily cron jobs).
See [scan-worker/README.md](scan-worker/README.md) for hosting the scanner.

There is no public sign-up. The seed writes each user's password and TOTP secret to
`.seed-credentials.local.json` (gitignored). Add the secret to an authenticator app, or compute a
code with `node -e 'import("./scripts/lib/totp.mjs").then(m=>console.log(m.totp("SECRET")))'`.
With `EMAIL_TRANSPORT=log`, invitation and security emails go to `.outbox/emails.jsonl`.

Seeded users: admin, agent, crew; Magnolia Holdings LLC (owner and co-owner); Pat Example,
individual (owner and a CPA viewer); one deactivated investor; two spare crew users the
Playwright deactivation test uses; and two "fresh" investors who have not accepted the
first-login disclosures. Acknowledgments can never be deleted, so each seed run creates new
fresh investors: re-seed before re-running `tests/e2e/disclosures.spec.ts`.

## Tests

```bash
npm run verify       # typecheck, lint, Vitest, secret guard, pgTAP (needs db:start)
npm run test:e2e     # Playwright against a production build (needs db:start and seed:users)
```

## Environments

| Environment | Supabase project | Used by |
|---|---|---|
| local | Docker (`npm run db:start`) | development, CI |
| staging | hosted, linked to the CLI | Vercel previews |
| production | hosted, never linked from a dev machine | Vercel production |

Migrations reach staging with `npx supabase db push` after `npm run db:link:staging`.
Seed staging with `npm run seed:users -- --target staging`, with staging's URL and keys in
`.env.local`; it refuses any URL that is not `SUPABASE_STAGING_PROJECT_REF`.

Sessions end after 30 minutes idle or 12 hours. The app enforces both limits. On hosted projects,
Supabase's own session timebox and inactivity timeout (Auth settings) need the Pro plan; set them
to 12h and 30m on staging as a second layer.

## AI extraction (Phase 5)

Clean closing statements, estimated closing statements and appraisals are read by the AI after
the virus scan: `CLAUDE_MODEL_HAIKU` classifies the form and its pages, `CLAUDE_MODEL_SONNET`
extracts the fields into a versioned schema (`src/lib/ai`). Other document types are never sent.
Math checks run in the database; an admin reviews each extraction at `/admin/extractions`, and
approval is refused while any check fails. Approved investor-document values become the deal's
figures (`deal_financials`); internal statements only set the acquisition price.

- Needs `ANTHROPIC_API_KEY`, `CLAUDE_MODEL_HAIKU` and `CLAUDE_MODEL_SONNET` on the server. Without
  them, jobs fail with a code an admin can see, and can be run again.
- The queue runs right after an upload and every 15 minutes from
  `.github/workflows/extract-cron.yml` (set the repository variable `EXTRACTION_CRON_URL` and the
  secret `CRON_SECRET`); `vercel.json` adds a daily backstop because Vercel Hobby allows only daily
  crons.
- Every call's model, tokens and cost go to `ai_usage`; the monthly total is on `/admin/extractions`.
- `npm run eval:extract` measures field-level accuracy on `evals/` and fails below the saved
  baseline; CI runs it when `src/lib/ai` changes. See [evals/README.md](evals/README.md).
