import "server-only";
import type { Database } from "@/types/database";
import { createClient } from "@supabase/supabase-js";
import { supabaseEnvironment } from "@/lib/supabase/environment";
/** Restricted to server-side rate limiting. Never use this client for workspace queries. */
export function rateLimitClient() {
  const { url } = supabaseEnvironment();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret)
    throw new Error(
      "Authentication needs the server-only SUPABASE_SECRET_KEY for shared rate limits.",
    );
  return createClient<Database>(url, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
