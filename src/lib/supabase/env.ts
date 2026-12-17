/**
 * Public Supabase settings. These two values are designed to be public:
 * the anon key only grants what Row Level Security allows.
 * Never add a secret here, and never give a secret the NEXT_PUBLIC_ prefix.
 */
export function getSupabasePublicEnv() {
  // Literal property access so Next.js can inline the values in client bundles.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Copy .env.example to .env.local.",
    );
  }
  return { url, anonKey };
}
