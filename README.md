# Investor Portal

Investor portal for a turnkey real estate company (Alabama and Mississippi).
Project rules: [CLAUDE.md](CLAUDE.md). Product spec: [docs/SPEC.md](docs/SPEC.md).

## Requirements

Node 22+, Docker (for local Supabase), and npm. The Supabase CLI is a dev dependency (`npx supabase`).

## Run locally

```bash
npm install
npm run db:start                     # local Supabase in Docker; applies migrations
npx supabase status -o env           # copy API_URL / ANON_KEY / SERVICE_ROLE_KEY into .env.local
cp .env.example .env.local           # then fill it in
npm run dev                          # http://localhost:3000
```

## Tests

```bash
npm run verify       # typecheck, lint, Vitest, secret guard, pgTAP (needs db:start)
npm run test:e2e     # Playwright smoke test against a production build
```

## Environments

| Environment | Supabase project | Used by |
|---|---|---|
| local | Docker (`npm run db:start`) | development, CI |
| staging | hosted, linked to the CLI | Vercel previews |
| production | hosted, never linked from a dev machine | Vercel production |

Migrations reach staging with `npx supabase db push` after `npm run db:link:staging`.
