import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import { estimate, pageCap, resultCap } from "@/features/discovery/wikidata";
import { changeLead, runDiscovery } from "./actions";
import { ranksSchema } from "../scoring/data";

export const dynamic = "force-dynamic";

const panel = "space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const input = "mt-1 block rounded border border-slate-300 px-3 py-2";
const link = "text-emerald-800 underline";
const date = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const pageSize = 15;
type Filters = {
  q?: string;
  country?: string;
  city?: string;
  industry?: string;
  saved?: string;
  sort?: string;
  page?: string;
  run?: string;
};
const filterText = (value: unknown) =>
  typeof value === "string"
    ? value
        .trim()
        .slice(0, 120)
        .replace(/[%_*\\]/g, "")
    : "";
function url(value: string | null | undefined) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return ["http:", "https:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}
function field(data: unknown, key: string) {
  if (!data || typeof data !== "object" || !(key in data)) return null;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

export default async function DiscoveryPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Filters>;
}) {
  const { workspaceId } = await params;
  const { client, role } = await requireWorkspace(workspaceId);
  const filters = await searchParams;
  const path = "/app/" + workspaceId + "/discovery";
  const page = Math.max(
    1,
    Math.min(1000, Math.floor(Number(filters.page) || 1)),
  );
  const run = uuidSchema.safeParse(filters.run);
  const [searches, runs, jobs, matches] = await Promise.all([
    client
      .from("saved_searches")
      .select("id,name,version")
      .eq("workspace_id", workspaceId)
      .eq("archived", false)
      .order("name")
      .limit(100),
    client
      .from("discovery_runs")
      .select(
        "id,search_name,search_version,result_count,result_limit,created_at",
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(10),
    client
      .from("jobs")
      .select("id,state,checkpoint,error_category")
      .eq("workspace_id", workspaceId)
      .eq("kind", "discovery")
      .order("created_at", { ascending: false })
      .limit(20),
    run.success
      ? client
          .from("discovery_results")
          .select("lead_id")
          .eq("workspace_id", workspaceId)
          .eq("run_id", run.data)
          .limit(resultCap)
      : null,
  ]);
  let request = client
    .from("leads")
    .select(
      "id,name,industry,country,city,website,details,provenance,observed_at,expires_at,saved",
      { count: "exact" },
    )
    .eq("workspace_id", workspaceId);
  if (run.success)
    request = request.in(
      "id",
      matches?.data?.map((row) => row.lead_id).length
        ? matches.data.map((row) => row.lead_id)
        : ["00000000-0000-0000-0000-000000000000"],
    );
  if (filterText(filters.q))
    request = request.ilike("name", "%" + filterText(filters.q) + "%");
  if (filterText(filters.country))
    request = request.eq("country", filterText(filters.country).toUpperCase());
  if (filterText(filters.city))
    request = request.ilike("city", "%" + filterText(filters.city) + "%");
  if (filterText(filters.industry))
    request = request.ilike(
      "industry",
      "%" + filterText(filters.industry) + "%",
    );
  if (filters.saved === "1") request = request.eq("saved", true);
  const leads = await request
    .order(filters.sort === "recent" ? "observed_at" : "name", {
      ascending: filters.sort !== "recent",
    })
    .order("id")
    .range((page - 1) * pageSize, page * pageSize - 1);
  const leadIds = leads.data?.map((lead) => lead.id) ?? [];
  const ranks = leadIds.length
    ? ranksSchema.safeParse((await client.rpc("lead_rank_summary", {target: workspaceId, leads: leadIds})).data).data
    : undefined;
  const [corrections, reviews] = leadIds.length
    ? await Promise.all([
        client
          .from("lead_website_corrections")
          .select("lead_id,website,evidence_url,observed_at")
          .eq("workspace_id", workspaceId)
          .in("lead_id", leadIds),
        client
          .from("duplicate_reviews")
          .select("lead_id,other_id")
          .eq("workspace_id", workspaceId)
          .eq("resolved", false)
          .in("lead_id", leadIds)
          .limit(50),
      ])
    : [null, null];
  const manager = role === "owner" || role === "admin";
  const editable = role !== "viewer";
  const pageUrl = (next: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters))
      if (typeof value === "string" && key !== "page") query.set(key, value);
    query.set("page", String(next));
    return path + "?" + query + "#leads";
  };

  if (
    [searches, runs, jobs, matches, leads, corrections, reviews].some(
      (row) => row?.error,
    )
  )
    return (
      <main className="mx-auto max-w-4xl space-y-4 p-6">
        <h1 className="text-2xl font-bold">Discovery unavailable</h1>
        <p>Check the discovery migration and reload this page.</p>
        <Link href={"/app/" + workspaceId} className={link}>
          Return to workspace
        </Link>
      </main>
    );

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-5 py-8">
      <Link className={link} href={"/app/" + workspaceId}>
        Return to workspace
      </Link>
      <h1 className="text-3xl font-bold">Business discovery</h1>
      <section className={panel}>
        <h2 className="text-xl font-bold">Run a saved search</h2>
        <p>
          Wikidata searches use indexed English names and recorded locations.
          Results are limited to {resultCap} businesses across {pageCap} pages.
          Radius is unsupported and is ignored.
        </p>
        <p>
          Estimated provider cost {estimate.providerMicros} · {estimate.credits}{" "}
          credits.
        </p>
        {manager &&
          (searches.data?.length ? (
            <details>
              <summary className="cursor-pointer font-semibold text-emerald-800">
                Choose a saved search
              </summary>
              <ActionForm
                action={runDiscovery.bind(
                  null,
                  workspaceId,
                  "start",
                  null,
                  randomUUID(),
                )}
                label="Queue discovery"
              >
                <label className="block">
                  Saved search
                  <select
                    className={input}
                    name="search"
                    required
                    defaultValue=""
                  >
                    <option value="">Select a search</option>
                    {searches.data.map((search) => (
                      <option key={search.id} value={search.id}>
                        {search.name} · Version {search.version}
                      </option>
                    ))}
                  </select>
                </label>
              </ActionForm>
            </details>
          ) : (
            <Link
              className={link}
              href={"/app/" + workspaceId + "/settings#searches"}
            >
              Create a saved search
            </Link>
          ))}
      </section>
      <section className={panel}>
        <div className="flex flex-wrap justify-between gap-3">
          <h2 className="text-xl font-bold">Run history</h2>
          <Link className={link} href={path}>
            Refresh runs
          </Link>
        </div>
        {!runs.data?.length && <p>No discovery runs yet.</p>}
        <ul className="space-y-3">
          {runs.data?.map((row) => {
            const job = jobs.data?.find((candidate) => candidate.id === row.id);
            return (
              <li
                key={row.id}
                className="space-y-2 rounded-lg border border-slate-200 p-4"
              >
                <h3 className="font-semibold">
                  {row.search_name} · Version {row.search_version}
                </h3>
                <p className="text-sm">
                  {job?.state ?? "Status unavailable"} · {row.result_count}/
                  {row.result_limit} results ·{" "}
                  {date.format(new Date(row.created_at))} UTC
                </p>
                {job?.error_category && (
                  <p className="text-sm">
                    Reason {job.error_category.replaceAll("_", " ")}
                  </p>
                )}
                <Link
                  className={link}
                  href={path + "?run=" + row.id + "#leads"}
                >
                  View run results
                </Link>
                {manager &&
                  job &&
                  ["queued", "running"].includes(job.state) && (
                    <ActionForm
                      action={runDiscovery.bind(
                        null,
                        workspaceId,
                        "cancel",
                        row.id,
                        undefined,
                      )}
                      label="Cancel run"
                      danger
                    >
                      {null}
                    </ActionForm>
                  )}
                {manager &&
                  job &&
                  ["dead", "cancelled"].includes(job.state) && (
                    <ActionForm
                      action={runDiscovery.bind(
                        null,
                        workspaceId,
                        "retry",
                        row.id,
                        randomUUID(),
                      )}
                      label="Retry original search"
                    >
                      {null}
                    </ActionForm>
                  )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className={panel} id="leads">
        <h2 className="text-xl font-bold">Lead explorer</h2>
        {run.success && (
          <p>
            Showing one discovery run.{" "}
            <Link className={link} href={path + "#leads"}>
              Show all leads
            </Link>
          </p>
        )}
        <form
          action={path + "#leads"}
          className="flex flex-wrap items-end gap-3"
        >
          {run.success && <input type="hidden" name="run" value={run.data} />}
          {(
            [
              ["q", "Business name"],
              ["country", "Country code"],
              ["city", "City"],
              ["industry", "Industry"],
            ] as const
          ).map(([key, label]) => (
            <label className="text-sm font-medium" key={key}>
              {label}
              <input
                className={input}
                name={key}
                defaultValue={filterText(filters[key])}
              />
            </label>
          ))}
          <label className="text-sm font-medium">
            Sort
            <select
              className={input}
              name="sort"
              defaultValue={filters.sort === "recent" ? "recent" : "name"}
            >
              <option value="name">Name</option>
              <option value="recent">Recently observed</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              name="saved"
              value="1"
              defaultChecked={filters.saved === "1"}
            />
            Saved leads
          </label>
          <button className="rounded-md border border-slate-300 px-4 py-2">
            Filter
          </button>
        </form>
        <p className="text-sm text-slate-700">
          Business data from Wikidata · CC0 structured data. The source may omit
          websites, contact details, and branches.
        </p>
        {!leads.data?.length && <p>No leads match this view.</p>}
        <ul className="space-y-3">
          {leads.data?.map((lead) => {
            const correction = corrections?.data?.find(
              (row) => row.lead_id === lead.id,
            );
            const website = url(correction?.website ?? lead.website);
            const source = url(field(lead.provenance, "source"));
            const duplicate = reviews?.data?.find(
              (row) => row.lead_id === lead.id,
            );
            return (
              <li
                key={lead.id}
                className="space-y-3 rounded-lg border border-slate-200 p-4"
              >
                <h3 className="font-bold"><Link className={link} href={"/app/" + workspaceId + "/leads?lead=" + lead.id}>{lead.name}</Link></h3>
                {ranks?.[lead.id] && <Link className={link+" text-sm"} href={"/app/" + workspaceId + "/leads?lead=" + lead.id + "#lead-score"}>
                  {ranks[lead.id].score === null ? "Unscored" : `Score ${ranks[lead.id].score}/100`} · {ranks[lead.id].qualification}
                </Link>}
                <p>
                  {[lead.industry, lead.city, lead.country]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {website ? (
                  <p className="break-all">
                    <a className={link} href={website} rel="noreferrer">
                      {website}
                    </a>
                    {correction && " · Workspace correction"}
                  </p>
                ) : (
                  <p>Website not supplied by source.</p>
                )}
                <details className="space-y-3">
                  <summary className="cursor-pointer font-semibold">
                    Source and evidence
                  </summary>
                  {source && (
                    <p>
                      <a className={link} href={source} rel="noreferrer">
                        Wikidata item
                      </a>{" "}
                      ·{" "}
                      {lead.observed_at &&
                        date.format(new Date(lead.observed_at)) + " UTC"}
                    </p>
                  )}
                  {lead.expires_at && (
                    <p className="text-sm">
                      Refresh after {date.format(new Date(lead.expires_at))}{" "}
                      UTC.
                    </p>
                  )}
                  {field(lead.details, "region") && (
                    <p>Recorded region {field(lead.details, "region")}</p>
                  )}
                  {field(lead.details, "address") && (
                    <p>Recorded address {field(lead.details, "address")}</p>
                  )}
                  {field(lead.details, "phone") && (
                    <p>
                      Recorded business phone {field(lead.details, "phone")}
                    </p>
                  )}
                  {correction && url(correction.evidence_url) && (
                    <p>
                      <a
                        className={link}
                        href={url(correction.evidence_url)!}
                        rel="noreferrer"
                      >
                        Workspace website evidence
                      </a>{" "}
                      · {date.format(new Date(correction.observed_at))} UTC
                    </p>
                  )}
                  {editable && (
                    <ActionForm
                      action={changeLead.bind(
                        null,
                        workspaceId,
                        lead.id,
                        "correct_website",
                        undefined,
                      )}
                      label="Save website correction"
                    >
                      <Field
                        label="Website"
                        name="website"
                        type="url"
                        value={correction?.website ?? lead.website ?? ""}
                      />
                      <Field
                        label="Evidence URL"
                        name="evidence"
                        type="url"
                        value={correction?.evidence_url}
                      />
                    </ActionForm>
                  )}
                </details>
                {editable && (
                  <ActionForm
                    action={changeLead.bind(
                      null,
                      workspaceId,
                      lead.id,
                      lead.saved ? "unsave" : "save",
                      undefined,
                    )}
                    label={lead.saved ? "Remove from saved leads" : "Save lead"}
                  >
                    {null}
                  </ActionForm>
                )}
                {duplicate && (
                  <p className="text-sm">
                    Possible duplicate from a shared domain and city. Both
                    records remain separate.
                  </p>
                )}
                {editable && duplicate && (
                  <ActionForm
                    action={changeLead.bind(
                      null,
                      workspaceId,
                      lead.id,
                      "keep_separate",
                      duplicate.other_id,
                    )}
                    label="Keep records separate"
                  >
                    {null}
                  </ActionForm>
                )}
              </li>
            );
          })}
        </ul>
        <nav aria-label="Lead pages" className="flex gap-4">
          {page > 1 && (
            <Link className={link} href={pageUrl(page - 1)}>
              Previous
            </Link>
          )}
          {(leads.count ?? 0) > page * pageSize && (
            <Link className={link} href={pageUrl(page + 1)}>
              Next
            </Link>
          )}
        </nav>
      </section>
    </main>
  );
}
