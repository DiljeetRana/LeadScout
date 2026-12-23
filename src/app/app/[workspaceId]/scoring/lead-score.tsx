import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import type { Json } from "@/types/database";
import { componentLabels, dateLabel, detailSchema } from "./data";
import { scoreLead } from "./actions";

const link = "text-emerald-800 underline";
const label = (value: string) => value.replaceAll("_", " ");

export function LeadScore({workspace, lead, detail, editable, csvPermission}: {
  workspace: string; lead: string; detail: Json | null; editable: boolean; csvPermission?: boolean;
}) {
  const parsed = detailSchema.safeParse(detail);
  const path = "/app/" + workspace;
  if (!parsed.success) return <p role="alert">Scoring details are unavailable.</p>;
  if (!parsed.data.eligible) return <p id="lead-score">This lead is ineligible for qualification scoring.</p>;
  const data = parsed.data;
  const decision = data.decisions[0];
  const pending = data.job && ["queued","running"].includes(data.job.state) ? data.job : null;
  return <section id="lead-score" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-3">
      <h2 className="text-xl font-semibold">Score and qualification</h2>
      <Link className={link} href={path+"/scoring"}>Qualification dashboard</Link>
    </div>
    <p className="capitalize">{decision ? decision.decision : "Unreviewed"}{decision?.reviewed_for_outreach && " · Confirmed for outreach review"}</p>
    {decision && <p className="whitespace-pre-wrap break-words text-sm">{decision.reason}</p>}
    {data.job && <p className="text-sm">Latest recalculation · {data.job.state}</p>}
    {editable && <div className="flex flex-wrap gap-3">
      {!pending && <ActionForm action={scoreLead.bind(null,workspace,lead,"queue")} label="Queue score recalculation">
        <input type="hidden" name="request" value={randomUUID()}/>
      </ActionForm>}
      {pending?.state === "queued" && <ActionForm action={scoreLead.bind(null,workspace,lead,"run")} label="Run queued score">
        <input type="hidden" name="job" value={pending.id}/>
      </ActionForm>}
    </div>}
    {csvPermission !== undefined && <details>
      <summary className="cursor-pointer font-semibold">Imported data permissions</summary>
      <ActionForm action={scoreLead.bind(null,workspace,lead,"permission")} label="Save scoring permission">
        <label className="flex gap-2"><input key={String(csvPermission)} type="checkbox" name="permitted" defaultChecked={csvPermission}/>
          I have permission to use this imported record for derived scoring.</label>
      </ActionForm>
    </details>}
    {!data.history.length && <p>No current score snapshot. Queue a recalculation to assess the available evidence.</p>}
    {data.history.map((snapshot,index) => <details className="space-y-3 rounded border p-3" key={snapshot.job_id} open={index===0}>
      <summary className="cursor-pointer font-medium">
        {snapshot.score === null ? "Score unavailable" : `Score ${snapshot.score}/100`} · Confidence {snapshot.confidence}%
        {" · "}Config v{snapshot.config_version} · {dateLabel(snapshot.created_at)}
      </summary>
      {snapshot.config_version !== data.activeVersion && <p className="text-sm">A newer configuration is available.</p>}
      <p className="text-sm">Suggested qualification <strong className="capitalize">{label(snapshot.suggested_qualification)}</strong> · Threshold {snapshot.threshold} · Confidence floor {snapshot.minimum_confidence}%</p>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        {componentLabels.map((component,i) => <div key={component}>
          <dt>{component} ({snapshot.weights[i]}%)</dt>
          <dd className="font-semibold">{snapshot.components[i] ?? "Unknown"}</dd>
        </div>)}
      </dl>
      <p className="text-sm">Unknown components are omitted from the score. Confidence is the share of configured weight supported by observations.</p>
      <p className="text-sm">Evidence valid through {dateLabel(snapshot.valid_until)}.
        {snapshot.evidence.csvObservedAt && ` Workspace record observed ${dateLabel(snapshot.evidence.csvObservedAt)}.`}
        {snapshot.evidence.audit && <> <Link className={link} href={path+"/audits?lead="+lead+"&run="+snapshot.evidence.audit}>Technical audit evidence</Link>
          {snapshot.evidence.auditObservedAt && ` from ${dateLabel(snapshot.evidence.auditObservedAt)}`}.</>}
      </p>
      <h3 className="font-semibold">Recommended next action</h3>
      <p>{snapshot.recommendations.action}</p>
      <ul className="space-y-2">{snapshot.recommendations.matches.map(match => <li key={match.finding}>
        <strong>{match.service}</strong> · <Link className={link} href={path+"/audits?lead="+lead+"&run="+match.audit}>{label(match.finding)}</Link>
        {match.caseStudy && <p className="text-sm">Workspace case study · {match.caseStudy}</p>}
      </li>)}</ul>
    </details>)}
    {editable && <details>
      <summary className="cursor-pointer font-semibold">Record a qualification decision</summary>
      <ActionForm action={scoreLead.bind(null,workspace,lead,"decision")} label="Save qualification">
        <label>Decision<select className="ml-2 rounded border p-2" name="decision" defaultValue={decision?.decision ?? "review"}>
          <option value="review">Needs review</option><option value="qualified">Qualified</option><option value="disqualified">Disqualified</option>
        </select></label>
        <Field name="reason" label="Reason" maxLength={500}/>
        <label className="flex gap-2"><input type="checkbox" name="reviewed"/>I reviewed this business and confirm it can move to outreach review.</label>
      </ActionForm>
    </details>}
    {data.decisions.length>1 && <details><summary>Qualification history</summary><ul className="space-y-2 text-sm">
      {data.decisions.map(entry => <li key={entry.id}>{dateLabel(entry.created_at)} · {entry.decision} · {entry.reason}</li>)}
    </ul></details>}
  </section>;
}
