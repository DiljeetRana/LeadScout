import { z } from "zod";
export const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((x) => x.toLowerCase());
export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128);
export const uuidSchema = z.string().uuid();
export const roleSchema = z.enum(["admin", "member", "viewer"]);
export function safeNext(value: unknown, fallback = "/app"): string {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    /[\\\x00-\x20]/.test(value) ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return fallback;
  try {
    const decoded = decodeURIComponent(value);
    if (/[\\\x00-\x20]/.test(decoded) || decoded.startsWith("//"))
      return fallback;
    const url = new URL(value, "https://leadscout.invalid");
    if (url.origin !== "https://leadscout.invalid" || url.hash) return fallback;
    // Keep redirects within application entry points, including invitation acceptance.
    if (
      ![
        "/app",
        "/onboarding",
        "/account",
        "/reset-password",
        "/invites/accept",
      ].some((x) => url.pathname === x || url.pathname.startsWith(x + "/"))
    )
      return fallback;
    return url.pathname + url.search;
  } catch {
    return fallback;
  }
}
export function trustedOrigin(value: string | undefined): string {
  if (!value)
    throw new Error("Set NEXT_PUBLIC_APP_URL before using authentication.");
  const url = new URL(value);
  if (
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid application origin.");
  return url.origin;
}
