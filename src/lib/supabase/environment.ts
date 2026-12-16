import { getSupabaseStatus } from "@/lib/config";
export function supabaseEnvironment() {
  if (getSupabaseStatus(process.env) !== "configured")
    throw new Error("Supabase is not configured. Open the setup guide.");
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  };
}
