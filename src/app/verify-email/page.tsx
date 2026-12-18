export const dynamic = "force-dynamic";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/action-form";
import { resendConfirmation, verifySignupCode } from "@/app/auth/actions";
import { safeNext } from "@/lib/auth/validation";

export default async function VerifyEmail({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await searchParams).next);
  return (
    <AuthShell title="Verify your email">
      <p className="mb-5 text-sm text-slate-600">
        Enter the email address you signed up with and the code from your confirmation email.
      </p>
      <ActionForm action={verifySignupCode} label="Verify email">
        <input type="hidden" name="next" value={next} />
        <Field name="email" label="Email address" type="email" maxLength={254} />
        <label className="block text-sm font-medium">
          Verification code
          <input
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6,10}"
            maxLength={10}
            required
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
          />
        </label>
      </ActionForm>
      <details className="mt-6 border-t border-slate-200 pt-4">
        <summary className="cursor-pointer text-sm font-medium">
          Didn&apos;t receive a code?
        </summary>
        <div className="mt-4">
          <ActionForm action={resendConfirmation} label="Send another code">
            <Field name="email" label="Email address" type="email" maxLength={254} />
          </ActionForm>
        </div>
      </details>
      <p className="mt-5 text-sm">
        Already verified?{" "}
        <Link className="text-emerald-700 underline" href={"/login?next=" + encodeURIComponent(next)}>
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
