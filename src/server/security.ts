import "server-only";
import { headers } from "next/headers";
import { createHmac } from "node:crypto";
import { trustedOrigin } from "@/lib/auth/validation";
import { rateLimitClient } from "./supabase-admin";
export async function assertOrigin() {
  const h = await headers();
  if (h.get("origin") !== trustedOrigin(process.env.NEXT_PUBLIC_APP_URL))
    throw new Error("Request origin rejected. Reload this page.");
}
export async function limitAuth(operation: string, identity: string) {
  const h = await headers();
  const key =
    process.env.AUTH_RATE_LIMIT_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("Authentication rate limiting is not configured.");
  // Vercel overwrites its platform header. Self-hosted deployments must supply a trusted ingress.
  const ip = process.env.VERCEL
    ? h.get("x-vercel-forwarded-for")
    : "local-development";
  const client = rateLimitClient();
  for (const [scope, value, limit] of [
    ["ip", ip || "unknown", 30],
    ["identity", identity.toLowerCase(), 8],
  ] as const) {
    const bucket = createHmac("sha256", key)
      .update(operation + ":" + scope + ":" + value)
      .digest("hex");
    const { data, error } = await client.rpc("consume_auth_limit", {
      bucket_id: bucket,
      max_attempts: limit,
      window_seconds: 900,
    });
    if (error)
      throw new Error(
        "Authentication is temporarily unavailable. Check the database setup.",
      );
    if (!data) throw new Error("Too many attempts. Try again in 15 minutes.");
  }
}
