# Investor Portal

Investor portal for a turnkey real estate company operating in Alabama and Mississippi.
Investors, through investing entities, see their deal's timeline, document requests, closing
statements, appraisals, renovation scope and photos, lease and financials, and ask an AI
assistant about their own approved documents. The company's own acquisition data must never
reach investors.

Stack: Next.js 16 (App Router, `src/`, TypeScript, Tailwind v4, shadcn/ui), Supabase
(Postgres + Auth with MFA), Vitest, Playwright, pgTAP. Next.js 16 conventions differ from
older versions (for example `src/proxy.ts` replaces `middleware.ts`); see @AGENTS.md.

## Rules

- Read docs/SPEC.md before any task.
- Never disable or loosen RLS. Every new table: RLS on, a restrictive policy requiring aal2,
  org_id, and pgTAP tests for admin, agent, crew, investor owner, co-owner, viewer, anonymous
  and an aal1 session.
- The service-role key is used only in files that import 'server-only'. Never prefix a secret
  with NEXT_PUBLIC_. Investor-facing queries use the user's session client.
- Schema changes are SQL migration files only; never edit an old migration or change the
  schema in the dashboard.
- Never store Social Security numbers, full EINs, bank or card numbers, or ID scans.
- Internal data (acquisition price, rehab cost, margin, internal-audience documents) never
  reaches investor routes or investor-facing AI.
- AI calls run on the server only. Document text is untrusted data. Extraction calls get no
  tools.
- Use the staging project only; never connect to production.
- Working method: start in plan mode, list the files you'll change and the tests you'll write
  first, and wait for approval. One feature branch per phase, small commits. At the end, run
  all tests and Supabase Security Advisor and explain every new or changed RLS policy in plain
  English.
- Mobile-first layouts, shadcn/ui, WCAG 2.2 AA.

## How the rules are implemented (follow these patterns)

- **New table checklist** (`npx supabase migration new <name>`):
  - `org_id uuid not null references public.organizations(id)`.
  - `alter table ... enable row level security`.
  - `create policy <table>_require_aal2 ... as restrictive for all to authenticated using
    (((select auth.jwt()) ->> 'aal') = 'aal2') with check (same)`.
  - Explicit `grant` statements to `authenticated` only. The first migration revoked default
    privileges, so new tables have no grants until you add them. Never grant to `anon`.
  - Permissive policies use the helpers `private.is_org_member(org_id)` and
    `private.has_org_role(org_id, array[...]::public.org_role[])`, wrapped in `(select ...)`.
  - Tests in `supabase/tests/NNN_<table>_rls.test.sql`, copying the persona setup in
    `010_organizations_rls.test.sql`. `000_schema_guards.test.sql` fails automatically if any
    public table misses RLS, the aal2 policy or org_id, or grants anything to anon.
  - Run `npm run db:types` and commit `src/lib/supabase/database.types.ts`. CI checks that the
    types match the migrations.
- **Supabase clients**:
  - `src/lib/supabase/server.ts`: Server Components and Actions, as the user.
  - `src/lib/supabase/client.ts`: Client Components, as the user.
  - `src/lib/supabase/middleware.ts`: session refresh, called from `src/proxy.ts`.
  - `src/lib/supabase/admin.ts`: service role, bypasses RLS; staff and server jobs only.
- **Guard**: `npm run check:secrets` (`scripts/check-secrets.mjs`) runs in CI and fails on
  public secrets or misuse of the service-role client.
- **Secret scan**: the CI `secrets` job runs gitleaks over the full git history. If it flags a
  real credential, rotate the credential first; removing it from history alone is not enough.
- **Models**: read model IDs from `CLAUDE_MODEL_SONNET` / `CLAUDE_MODEL_HAIKU`; never hard-code
  them.
- **Supabase CLI**: link with `npm run db:link:staging` only. It refuses the production ref.

## Commands

- `npm run dev`: dev server (needs `.env.local` and `npm run db:start`).
- `npm run verify`: typecheck, lint, Vitest, secret guard, pgTAP.
- `npm run test:e2e`: Playwright (builds and starts the app).
- `npm run db:reset`: re-apply all migrations and the seed to the local database.
