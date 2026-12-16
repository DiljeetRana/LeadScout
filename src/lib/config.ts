export type IntegrationStatus = "configured" | "not configured";
export function getSupabaseStatus(env: Record<string, string | undefined>): IntegrationStatus {
 const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
 const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
 if (!url || !key) return "not configured";
 try { const parsed = new URL(url); return parsed.protocol === "https:" || (parsed.hostname === "localhost" && parsed.protocol === "http:") ? "configured" : "not configured"; } catch { return "not configured"; }
}
