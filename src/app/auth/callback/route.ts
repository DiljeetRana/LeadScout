import { NextRequest, NextResponse } from "next/server";
import { getSupabaseStatus } from "@/lib/config";
import { createClient } from "@/lib/supabase/server";
import { safeNext, trustedOrigin } from "@/lib/auth/validation";
export async function GET(request: NextRequest) {
  if (
    getSupabaseStatus(process.env) !== "configured" ||
    !process.env.NEXT_PUBLIC_APP_URL
  )
    return NextResponse.redirect(new URL("/setup", request.url));
  const origin = trustedOrigin(process.env.NEXT_PUBLIC_APP_URL),
    code = request.nextUrl.searchParams.get("code");
  if (code && code.length <= 2048) {
    try {
      const client = await createClient();
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (!error) {
        const response = NextResponse.redirect(
          new URL(safeNext(request.nextUrl.searchParams.get("next")), origin),
        );
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Referrer-Policy", "no-referrer");
        return response;
      }
    } catch {
      /* Display a generic expired-link state without logging credentials. */
    }
  }
  return NextResponse.redirect(new URL("/login?notice=expired", origin));
}
