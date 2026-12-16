import "server-only";
import type { Database } from "@/types/database";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseEnvironment } from "./environment";
export async function createClient() {
  const store = await cookies();
  const { url, key } = supabaseEnvironment();
  return createServerClient<Database>(url, key, {
    cookieOptions: {
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
    cookies: {
      getAll() {
        return store.getAll();
      },
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) =>
            store.set(name, value, options),
          );
        } catch {
          /* Read-only Server Components rely on proxy.ts for session refresh. */
        }
      },
    },
  });
}
