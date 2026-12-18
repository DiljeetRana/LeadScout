import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { requireWorkspace } from "@/server/session";
import { manageJob } from "./actions";

export const dynamic = "force-dynamic";

const panel = "space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const dates = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export default async function JobsPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { client, role } = await requireWorkspace(workspaceId);
  const manager = role === "owner" || role === "admin";
  const [jobs, schedule, attempts] = await Promise.all([
    client
      .from("jobs")
      .select(
        "id,kind,state,checkpoint,attempts,error_category,created_at,finished_at",
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(25),
    client
      .from("job_schedules")
      .select("enabled,next_run_at,interval_minutes")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    client
      .from("job_attempts")
      .select("job_id,number,status,started_at,finished_at")
      .eq("workspace_id", workspaceId)
      .order("started_at", { ascending: false })
      .limit(125),
  ]);

  if (jobs.error || schedule.error || attempts.error) {
    return (
      <main className="mx-auto max-w-4xl space-y-4 p-6">
        <h1 className="text-2xl font-bold">Job monitor unavailable</h1>
        <p>Check that the jobs migration is applied, then reload this page.</p>
        <Link
          href={"/app/" + workspaceId}
          className="text-emerald-800 underline"
        >
          Return to workspace
        </Link>
      </main>
    );
  }

  const scheduleData = schedule.data;
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-5 py-8">
      <Link href={"/app/" + workspaceId} className="text-emerald-800 underline">
        Return to workspace
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Job monitor</h1>
        <a
          href=""
          className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold"
        >
          Refresh status
        </a>
      </div>
      <section className={panel}>
        <h2 className="text-xl font-bold">Queue diagnostic</h2>
        <p>
          Run a two-step check of the queue and its saved progress. Estimated
          cost is 0 provider units and 0 credits.
        </p>
        {manager && (
          <ActionForm
            action={manageJob.bind(
              null,
              workspaceId,
              "enqueue",
              randomUUID(),
              undefined,
            )}
            label="Queue diagnostic"
          >
            {null}
          </ActionForm>
        )}
      </section>
      <section className={panel}>
        <h2 className="text-xl font-bold">Diagnostic schedule</h2>
        <p>
          {scheduleData?.enabled
            ? "Due " + dates.format(new Date(scheduleData.next_run_at)) + " UTC"
            : "Paused"}
        </p>
        <p className="text-sm text-slate-700">
          Due jobs are queued when the configured scheduler calls the worker.
        </p>
        {manager && (
          <div className="flex flex-wrap gap-4">
            <ActionForm
              action={manageJob.bind(
                null,
                workspaceId,
                "schedule",
                undefined,
                undefined,
              )}
              label="Save schedule"
            >
              <label className="block text-sm font-medium">
                Interval
                <select
                  name="minutes"
                  defaultValue={scheduleData?.interval_minutes ?? 60}
                  className="ml-2 rounded-md border border-slate-300 p-2"
                >
                  <option value={15}>Every 15 minutes</option>
                  <option value={60}>Hourly</option>
                  <option value={1440}>Daily</option>
                </select>
              </label>
            </ActionForm>
            {scheduleData?.enabled && (
              <ActionForm
                action={manageJob.bind(
                  null,
                  workspaceId,
                  "pause",
                  undefined,
                  undefined,
                )}
                label="Pause schedule"
              >
                {null}
              </ActionForm>
            )}
          </div>
        )}
      </section>
      <section className={panel}>
        <h2 className="text-xl font-bold">Recent jobs</h2>
        {!jobs.data.length && <p>No jobs are queued yet.</p>}
        <ul className="space-y-3">
          {jobs.data.map((job) => (
            <li key={job.id} className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">
                    {job.kind === "diagnostic" ? "Queue diagnostic" : job.kind}{" "}
                    · {job.state === "dead" ? "Failed" : job.state}
                  </h3>
                  <p className="text-sm">
                    Checkpoint {job.checkpoint} · {job.attempts} attempts ·{" "}
                    {dates.format(new Date(job.created_at))} UTC
                  </p>
                  {job.finished_at && (
                    <p className="text-sm">
                      Finished {dates.format(new Date(job.finished_at))} UTC
                    </p>
                  )}
                  {job.error_category && (
                    <p className="text-sm">
                      Reason {job.error_category.replaceAll("_", " ")}
                    </p>
                  )}
                </div>
                {manager && ["queued", "running"].includes(job.state) && (
                  <ActionForm
                    action={manageJob.bind(
                      null,
                      workspaceId,
                      "cancel",
                      undefined,
                      job.id,
                    )}
                    label="Cancel job"
                    danger
                  >
                    {null}
                  </ActionForm>
                )}
                {manager && job.state === "dead" && (
                  <ActionForm
                    action={manageJob.bind(
                      null,
                      workspaceId,
                      "replay",
                      randomUUID(),
                      job.id,
                    )}
                    label="Replay job"
                  >
                    {null}
                  </ActionForm>
                )}
              </div>
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  Attempts and reference
                </summary>
                <p className="break-all">{job.id}</p>
                <ul>
                  {attempts.data
                    .filter((attempt) => attempt.job_id === job.id)
                    .map((attempt) => (
                      <li key={attempt.number}>
                        Attempt {attempt.number} ·{" "}
                        {attempt.status.replaceAll("_", " ")} ·{" "}
                        {dates.format(new Date(attempt.started_at))} UTC
                      </li>
                    ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
