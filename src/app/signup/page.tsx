export const dynamic = "force-dynamic";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, Field } from "@/components/action-form";
import { signup } from "@/app/auth/actions";
import { safeNext } from "@/lib/auth/validation";
export default async function Signup({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const p = await searchParams;
  return (
    <AuthShell title="Create your account">
      <ActionForm action={signup} label="Create account">
        <input type="hidden" name="next" value={safeNext(p.next)} />
        <Field
          name="email"
          label="Email address"
          type="email"
          maxLength={254}
        />
        <Field
          name="newPassword"
          label="Password · at least 12 characters"
          type="password"
          minLength={12}
          maxLength={128}
        />
      </ActionForm>
      <p className="mt-6 text-sm">
        Already registered?{" "}
        <Link
          className="text-emerald-700 underline"
          href={"/login?next=" + encodeURIComponent(safeNext(p.next))}
        >
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
