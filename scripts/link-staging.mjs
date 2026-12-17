#!/usr/bin/env node
/**
 * Links the Supabase CLI to the STAGING project only (see CLAUDE.md: never connect to production).
 * Reads SUPABASE_STAGING_PROJECT_REF (and, to guard against mix-ups, SUPABASE_PRODUCTION_PROJECT_REF)
 * from the environment or .env.local. Prompts for the staging database password.
 *
 * Usage: npm run db:link:staging
 */
import { spawnSync } from "node:child_process";

const staging = process.env.SUPABASE_STAGING_PROJECT_REF?.trim();
const production = process.env.SUPABASE_PRODUCTION_PROJECT_REF?.trim();

if (!staging) {
  console.error("Set SUPABASE_STAGING_PROJECT_REF in .env.local (Dashboard > Project Settings > General).");
  process.exit(1);
}
if (!/^[a-z0-9]{20}$/.test(staging)) {
  console.error(`"${staging}" does not look like a Supabase project ref (20 lowercase letters/digits).`);
  process.exit(1);
}
if (production && production === staging) {
  console.error("Refusing: SUPABASE_STAGING_PROJECT_REF equals SUPABASE_PRODUCTION_PROJECT_REF. Only staging may be linked.");
  process.exit(1);
}

const result = spawnSync("npx", ["supabase", "link", "--project-ref", staging], { stdio: "inherit" });
process.exit(result.status ?? 1);
