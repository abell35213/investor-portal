import "server-only";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";

/**
 * Service-role Supabase client. BYPASSES Row Level Security.
 *
 * Rules (see CLAUDE.md):
 * - Import only from files that themselves start with `import "server-only"`
 *   (enforced in CI by scripts/check-secrets.mjs).
 * - Never use it to serve investor-facing reads; those use the user's
 *   session client from ./server so RLS applies.
 * - Never return its results to the browser without filtering out internal data.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createClient<Database>(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
