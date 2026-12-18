"use server";
import { redirect, unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  emailSchema,
  passwordSchema,
  safeNext,
  trustedOrigin,
} from "@/lib/auth/validation";
import { assertOrigin, limitAuth } from "@/server/security";
import { requireUser } from "@/server/session";
import type { ActionState } from "@/components/action-form";
function message(error: unknown) {
  unstable_rethrow(error);
  return error instanceof ZodError
    ? error.issues[0].message
    : error instanceof Error
      ? error.message
      : "Please try again.";
}
export async function login(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  let next = "/app";
  try {
    await assertOrigin();
    const email = emailSchema.parse(form.get("email"));
    const password = form.get("password");
    if (typeof password !== "string" || password.length > 128 || !password)
      throw new Error("Enter your password.");
    await limitAuth("login", email);
    const client = await createClient();
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error)
      return {
        error: "Sign-in failed. Check your details and verify your email.",
      };
    next = safeNext(form.get("next"));
  } catch (e) {
    return { error: message(e) };
  }
  redirect(next);
}
export async function signup(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const email = emailSchema.parse(form.get("email"));
    const password = passwordSchema.parse(form.get("newPassword"));
    await limitAuth("signup", email);
    const client = await createClient();
    const origin = trustedOrigin(process.env.NEXT_PUBLIC_APP_URL);
    const { error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo:
          origin +
          "/auth/callback?next=" +
          encodeURIComponent(safeNext(form.get("next"))),
      },
    });
    if (error)
      return {
        error:
          "Account registration could not be completed. Try again later or sign in if you already have an account.",
      };
    redirect("/verify-email?next=" + encodeURIComponent(safeNext(form.get("next"))));
  } catch (e) {
    return { error: message(e) };
  }
}
export async function forgotPassword(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const email = emailSchema.parse(form.get("email"));
    await limitAuth("recovery", email);
    const client = await createClient();
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo:
        trustedOrigin(process.env.NEXT_PUBLIC_APP_URL) +
        "/auth/callback?next=/reset-password",
    });
    if (error)
      return { error: "Recovery is temporarily unavailable. Try again later." };
    return {
      success:
        "If this address has an account, a password reset link is on its way.",
    };
  } catch (e) {
    return { error: message(e) };
  }
}
export async function resetPassword(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const { client, user } = await requireUser("/reset-password");
    const password = passwordSchema.parse(form.get("newPassword"));
    if (password !== form.get("confirmPassword"))
      throw new Error("Passwords do not match.");
    await limitAuth("change-password", user.id);
    const { error } = await client.auth.updateUser({ password });
    if (error)
      return {
        error:
          "Password update failed. Request a new reset link and try again.",
      };
    return {
      success:
        "Your password has been updated. You can now return to your workspaces.",
    };
  } catch (e) {
    return { error: message(e) };
  }
}
export async function signout(state: ActionState): Promise<ActionState> {
  void state;
  try {
    await assertOrigin();
    const client = await createClient();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) return { error: "Could not sign out. Please try again." };
  } catch (e) {
    return { error: message(e) };
  }
  redirect("/login");
}
export async function confirmEmail(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  let next = "/app";
  try {
    await assertOrigin();
    const token = form.get("token_hash"),
      type = form.get("type");
    if (
      typeof token !== "string" ||
      token.length > 512 ||
      !token ||
      !["email", "signup", "recovery"].includes(String(type))
    )
      throw new Error("Invalid confirmation link.");
    await limitAuth("confirm", token);
    const client = await createClient();
    const { error } = await client.auth.verifyOtp({
      token_hash: token,
      type: type as "email" | "signup" | "recovery",
    });
    if (error)
      return {
        error:
          "This link has expired or was already used. Request a new confirmation or recovery email.",
      };
    next = type === "recovery" ? "/reset-password" : safeNext(form.get("next"));
  } catch (e) {
    return { error: message(e) };
  }
  redirect(next);
}
export async function resendConfirmation(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const email = emailSchema.parse(form.get("email"));
    await limitAuth("resend", email);
    const client = await createClient();
    const { error } = await client.auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo:
          trustedOrigin(process.env.NEXT_PUBLIC_APP_URL) + "/auth/callback",
      },
    });
    if (error)
      return {
        error: "Confirmation is temporarily unavailable. Please try later.",
      };
    return {
      success: "If your account needs confirmation, a new email is on its way.",
    };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function verifySignupCode(
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    await assertOrigin();
    const email = emailSchema.parse(form.get("email"));
    const token = form.get("code");
    if (typeof token !== "string" || !/^[0-9]{6,10}$/.test(token.trim())) {
      return { error: "Enter the numeric code from your confirmation email." };
    }
    await limitAuth("verify-signup-code", email);

    const client = await createClient();
    const { data, error } = await client.auth.verifyOtp({
      email,
      token: token.trim(),
      type: "email",
    });
    if (error || !data.session) {
      return {
        error: "That code is invalid or expired. Use the latest code or request a new one.",
      };
    }
  } catch (error) {
    return { error: message(error) };
  }
  redirect(safeNext(form.get("next")));
}
