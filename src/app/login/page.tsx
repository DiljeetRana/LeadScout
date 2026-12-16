export const dynamic = "force-dynamic";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/action-form";
import { login } from "@/app/auth/actions";
import { safeNext } from "@/lib/auth/validation";
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const p = await searchParams,
    next = safeNext(p.next);
  return (
    <AuthShell title="Welcome back">
      {p.notice === "expired" && (
        <p role="alert" className="mb-5 text-sm text-red-700">
          Your link expired or your session could not be verified. Sign in or
          request a new email.
        </p>
      )}
      <ActionForm action={login} label="Sign in">
        <input type="hidden" name="next" value={next} />
        <Field
          name="email"
          label="Email address"
          type="email"
          maxLength={254}
        />
        <Field
          name="password"
          label="Password"
          type="password"
          maxLength={128}
        />
      </ActionForm>
      <div className="mt-6 space-y-3 text-sm">
        <p>
          <Link className="text-emerald-700 underline" href="/forgot-password">
            Forgot your password?
          </Link>
        </p>
        <p>
          New here?{" "}
          <Link
            className="text-emerald-700 underline"
            href={"/signup?next=" + encodeURIComponent(next)}
          >
            Create an account
          </Link>
        </p>
        <p>
          <Link className="text-emerald-700 underline" href="/verify-email">
            Resend confirmation email
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
