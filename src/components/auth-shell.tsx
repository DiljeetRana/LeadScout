import { getSupabaseStatus } from "@/lib/config";
import Link from "next/link";
export function AuthShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto max-w-md px-6 py-14">
      <Link href="/" className="text-2xl font-bold">
        <span className="text-emerald-700">◎</span> LeadScout
      </Link>
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <h1 className="mb-6 text-2xl font-bold">{title}</h1>
        {getSupabaseStatus(process.env) === "configured" ? (
          children
        ) : (
          <div>
            <p className="text-sm leading-relaxed text-slate-600">
              Connect Supabase and apply the Phase 1 migration to enable
              accounts and workspaces.
            </p>
            <Link
              href="/setup"
              className="mt-5 inline-block text-emerald-700 underline"
            >
              Open setup guide →
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
