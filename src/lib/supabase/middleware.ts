import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import type { Database } from "./database.types";
import { getSupabasePublicEnv } from "./env";

/**
 * Refreshes the user's Supabase session on every matched request and writes
 * the refreshed auth cookies to both the request and the response.
 * Called from src/proxy.ts (Next.js 16 renamed middleware.ts to proxy.ts).
 */
export async function updateSession(request: NextRequest) {
  const { url, anonKey } = getSupabasePublicEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        // Responses that set auth cookies must never be cached by a CDN.
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Do not put code between createServerClient and getClaims(): getClaims()
  // validates the JWT and triggers the refresh. Route protection (sign-in and
  // the aal2 / MFA step-up redirect) will be added here with the auth phase.
  await supabase.auth.getClaims();

  return response;
}
