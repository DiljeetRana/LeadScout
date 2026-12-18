import Link from "next/link";
import { ActionForm } from "./action-form";
import { signout } from "@/app/auth/actions";
export function WorkspaceShell({
  children,
  email,
}: {
  children: React.ReactNode;
  email?: string;
}) {
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-5 px-6 py-4">
          <Link href="/app" className="mr-auto text-xl font-bold">
            <span className="text-emerald-700">◎</span> LeadScout
          </Link>
          <Link href="/app" className="text-sm text-emerald-700">
            Workspaces
          </Link>
          <Link href="/account" className="text-sm text-emerald-700">
            My profile
          </Link>
          <ActionForm action={signout} label="Sign out">
            <span className="sr-only">Signed in as {email}</span>
          </ActionForm>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-10">{children}</main>
    </>
  );
}
