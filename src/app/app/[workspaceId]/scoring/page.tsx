import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { requireWorkspace } from "@/server/session";
import { dashboardSchema, componentLabels, countLabels, scoreFilters } from "./data";
import { saveScoring } from "./actions";

export const dynamic = "force-dynamic";
const card = "space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const link = "font-medium text-emerald-800 underline";

export default async function ScoringPage({ params, searchParams }: {
  params: Promise<{workspaceId: string}>;
  searchParams: Promise<{filter?: string; page?: string}>;
}) {
  const {workspaceId: workspace} = await params;
  const {client,role} = await requireWorkspace(workspace);
  const filters = await searchParams;
  const filter = scoreFilters.find(([value]) => value === filters.filter)?.[0] ?? "priority";
  const page = Math.max(1, Math.min(1000, Math.floor(Number(filters.page) || 1)));
  const [overview, settings] = await Promise.all([
    client.rpc("scoring_dashboard", {target: workspace, filter, page_number: page}),
    client.from("score_configs").select("version,preset,weights,threshold,minimum_confidence")
      .eq("workspace_id", workspace).order("version", {ascending: false}).limit(1).maybeSingle(),
  ]);
  const parsed = dashboardSchema.safeParse(overview.data);
  const scoreConfig = settings.data;
  const base = "/app/" + workspace;
  const detail = (lead: string) => base + "/leads?lead=" + lead + "#lead-score";
  const pagePath = (number: number) => base + "/scoring?filter=" + filter + "&page=" + number;
  return <main className="mx-auto max-w-6xl space-y-5 p-5 sm:py-8">
    <nav className="flex flex-wrap gap-4" aria-label="Workspace">
      <Link className={link} href={base}>Workspace</Link>
      <Link className={link} href={base+"/leads"}>Lead pipeline</Link>
      <Link className={link} href={base+"/jobs"}>Job monitor</Link>
    </nav>
    <h1 className="text-3xl font-bold">Qualification dashboard</h1>
    {!parsed.success ? <p role="alert">Qualification data could not be loaded.</p> : <>
      <section className={card}>
        <h2 className="text-xl font-semibold">Current lead coverage</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {countLabels.map(([key,label]) => <div key={key} className="rounded border border-slate-200 p-3">
            <dt className="text-sm text-slate-600">{label}</dt><dd className="text-2xl font-bold">{parsed.data.counts[key]}</dd>
          </div>)}
        </dl>
        <p className="text-sm text-slate-600">Point-in-time counts among active, eligible leads. Discovered counts provider leads, audited and contactable require current evidence, and qualified reflects the latest human decision. Outreach review readiness also requires a review confirmation and a current contact observation.</p>
      </section>
      <section className={card}>
        <h2 className="text-xl font-semibold">Lead priorities</h2>
        <form className="flex flex-wrap items-end gap-3">
          <label>View<select name="filter" defaultValue={filter} className="ml-2 rounded border p-2">
            {scoreFilters.map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label><button className="rounded border px-3 py-2">Apply filter</button>
        </form>
        <p className="text-sm">{parsed.data.total} matching leads</p>
        {parsed.data.rows.length ? <ul className="divide-y">
          {parsed.data.rows.map(row => <li key={row.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
            <Link className={link} href={detail(row.id)}>{row.name}</Link>
            <span className="text-sm capitalize">{row.qualification}</span>
            <span className="text-sm">{row.score === null ? "Score unavailable" : `Score ${row.score}/100 · Confidence ${row.confidence}%`}</span>
            {row.config_version && row.config_version !== scoreConfig?.version && <span className="text-sm">Config v{row.config_version}</span>}
          </li>)}
        </ul> : <p>No leads match this view.</p>}
        <nav className="flex gap-4" aria-label="Priority pages">
          {page > 1 && <Link className={link} href={pagePath(page-1)}>Previous</Link>}
          {parsed.data.total > page*20 && <Link className={link} href={pagePath(page+1)}>Next</Link>}
        </nav>
      </section>
      <section className={card}>
        <h2 className="text-xl font-semibold">My open tasks</h2>
        {!parsed.data.tasks.length && <p>No open tasks on leads assigned to you.</p>}
        <ul className="divide-y">{parsed.data.tasks.map(task => <li key={task.id} className="space-y-1 py-2">
          <Link className={link} href={base+"/leads?lead="+task.lead_id+"#lead-tasks"}>{task.name}</Link>
          <p className="whitespace-pre-wrap break-words">{task.body}</p>
        </li>)}</ul>
      </section>
    </>}
    <section className={card}>
      <h2 className="text-xl font-semibold">Scoring configuration</h2>
      {settings.error ? <p role="alert">Scoring settings could not be loaded.</p> : <>
        <p>{scoreConfig ? `Version ${scoreConfig.version} · ${scoreConfig.preset}` : "Software agency defaults until a configuration is saved"}</p>
        <dl className="flex flex-wrap gap-4 text-sm">
          {componentLabels.map((label,index) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{(scoreConfig?.weights ?? [25,20,35,10,10])[index]}%</dd></div>)}
        </dl>
        <p className="text-sm">Qualification threshold {scoreConfig?.threshold ?? 70} · Minimum confidence {scoreConfig?.minimum_confidence ?? 50}%</p>
        {(role === "owner" || role === "admin") && <ActionForm key={scoreConfig?.version ?? 0} action={saveScoring.bind(null,workspace)} label="Save new version">
          <input type="hidden" name="version" value={scoreConfig?.version ?? 0}/>
          <label>Weights preset<select className="ml-2 rounded border p-2" name="preset" defaultValue={scoreConfig?.preset ?? "software"}>
            <option value="software">Software agency</option><option value="marketing">Marketing agency</option><option value="custom">Custom weights</option>
          </select></label>
          <p className="text-sm">Choose Custom weights to use these values. Weights must total 100.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["industry","geography","opportunity","contactability","freshness"] as const).map((name,index) =>
              <Field key={name} name={name} type="number" label={componentLabels[index]} value={String((scoreConfig?.weights ?? [25,20,35,10,10])[index])}/>
            )}
            <Field name="threshold" type="number" label="Qualification threshold (1–100)" value={String(scoreConfig?.threshold ?? 70)}/>
            <Field name="confidence" type="number" label="Minimum confidence (1–100)" value={String(scoreConfig?.minimum_confidence ?? 50)}/>
          </div>
        </ActionForm>}
      </>}
    </section>
  </main>;
}
