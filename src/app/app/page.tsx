export const dynamic = "force-dynamic";
import Link from "next/link";
import { requireUser } from "@/server/session";
import { WorkspaceShell } from "@/components/workspace-shell";
export default async function Workspaces() {
  const { client, user } = await requireUser();
  const { data, error } = await client
    .from("workspaces")
    .select("id,name,created_at")
    .order("created_at");
  return (
    <WorkspaceShell email={user.email}>
      <h1 className="text-3xl font-bold">Your workspaces</h1>
      <p className="mt-3 text-slate-600">
        Choose a workspace to manage its team and settings.
      </p>
      {error ? (
        <p role="alert" className="mt-6 text-red-700">
          Could not load workspaces. Check that the Phase 1 migration has been
          applied, then try again.
        </p>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {data?.map((w) => (
            <Link
              href={"/app/" + w.id}
              key={w.id}
              className="rounded-xl border border-slate-200 bg-white p-6 hover:border-emerald-500"
            >
              <h2 className="text-xl font-bold">{w.name}</h2>
              <p className="mt-2 text-sm text-emerald-700">Open workspace →</p>
            </Link>
          ))}
          {!data?.length && (
            <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">
              You do not belong to a workspace yet. Create one or accept an
              invitation using the link your team sent.
            </p>
          )}
        </div>
      )}
      <Link
        href="/onboarding"
        className="mt-8 inline-block rounded-lg bg-emerald-700 px-5 py-3 font-semibold text-white"
      >
        ＋ Create a workspace
      </Link>
    </WorkspaceShell>
  );
}
