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
npm run dev                          # http://localhost:3000
```

There is no public sign-up. The seed writes each user's password and TOTP secret to
`.seed-credentials.local.json` (gitignored). Add the secret to an authenticator app, or compute a
code with `node -e 'import("./scripts/lib/totp.mjs").then(m=>console.log(m.totp("SECRET")))'`.
With `EMAIL_TRANSPORT=log`, invitation and security emails go to `.outbox/emails.jsonl`.

Seeded users: admin, agent, crew; Magnolia Holdings LLC (owner and co-owner); Pat Example,
individual (owner and a CPA viewer); one deactivated investor; two spare crew users the
Playwright deactivation test uses.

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
