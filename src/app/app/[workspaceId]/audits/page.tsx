import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import { manageAudit,runAuditStep } from "./actions";

export const dynamic="force-dynamic";
export const maxDuration=30;
const card="space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const link="text-emerald-800 font-semibold underline";
const severities=["high","medium","low","info"];
const pretty=(value:string)=>value.replaceAll("_"," ");
const utc=(value:string)=>new Date(value).toISOString().slice(0,16).replace("T"," ")+" UTC";
const factLabels:Record<string,string>={
  requestedProtocol:"Requested protocol",requestedDomain:"Requested domain",finalUrl:"Final page",httpStatus:"HTTP status",
  redirectCount:"Same-origin redirects",blockedRedirect:"Unfollowed redirect",tlsValidated:"HTTPS connection validated",
  robotsStatus:"robots.txt status",sitemapDeclared:"Sitemap declared in robots.txt",titleLength:"Title characters",
  descriptionLength:"Description characters",h1Count:"H1 elements",images:"Images",missingAlt:"Images without alt attributes",
  viewportDeclared:"Viewport declaration",canonicalDeclared:"Canonical declaration",contactLinkObserved:"Contact link observed",
  ctaHintObserved:"CTA hint observed",sampleLinksChecked:"Sampled links with a response",sampleLinksInconclusive:"Skipped or inconclusive link checks",
  alternateProtocol:"Alternate protocol",alternateHttpStatus:"Alternate HTTP status",alternateRedirectTarget:"Alternate redirect",
  labScore:"Lighthouse lab score / 100",labLcpMs:"Lab LCP (ms)",labCls:"Lab CLS",labTotalBlockingTimeMs:"Lab total blocking time (ms)",
  fieldLcpP75Ms:"Field p75 LCP (ms)",fieldInpP75Ms:"Field p75 INP (ms)",fieldClsP75:"Field p75 CLS",reportTime:"Provider report time",
  lighthouseVersion:"Lighthouse version",renderedLayout:"Rendered layout",htmlComplete:"HTML sample within analysis limit",
};

type Params={lead?:string;run?:string;severity?:string};
export default async function Audits({params,searchParams}:{params:Promise<{workspaceId:string}>;searchParams:Promise<Params>}){
  const {workspaceId:workspace}=await params;
  const {client,role}=await requireWorkspace(workspace);
  const query=await searchParams;
  const parsed=uuidSchema.safeParse(query.lead);
  if(!parsed.success)return <main className="mx-auto max-w-3xl space-y-4 p-6"><h1 className="text-3xl font-bold">Website audits</h1><Link className={link} href={"/app/"+workspace+"/leads"}>Choose a lead from the pipeline</Link></main>;
  const leadId=parsed.data,base="/app/"+workspace+"/audits?lead="+leadId;
  const [lead,runs,services]=await Promise.all([
    client.from("leads").select("name").eq("workspace_id",workspace).eq("id",leadId).maybeSingle(),
    client.from("website_audits").select("id,state,step,target_url,created_at,finished_at,retry_at").eq("workspace_id",workspace).eq("lead_id",leadId).order("created_at",{ascending:false}).limit(12),
    client.from("service_offerings").select("name").eq("workspace_id",workspace).order("name").limit(30),
  ]);
  if(!lead.data||lead.error||runs.error||services.error)return <main className="mx-auto max-w-3xl space-y-4 p-6"><h1 className="text-3xl font-bold">Audit unavailable</h1><p>Check the lead, permissions, and staging migration.</p><Link className={link} href={"/app/"+workspace+"/leads"}>Return to leads</Link></main>;
  const recent=runs.data;
  const requested=uuidSchema.safeParse(query.run);
  const recentSelection=recent.find(run=>run.id===query.run);
  const archived=requested.success&&!recentSelection
    ? await client.from("website_audits").select("id,state,step,target_url,created_at,finished_at,retry_at").eq("workspace_id",workspace).eq("lead_id",leadId).eq("id",requested.data).maybeSingle()
    : null;
  const selection=recentSelection??archived?.data??recent[0];
  const previous=selection&&recent.find(run=>run.created_at<selection.created_at&&run.state==="completed");
  const editable=role!=="viewer";
  const filter=typeof query.severity==="string"&&severities.includes(query.severity)?query.severity:"";
  const [evidence,findings,comparison]=selection?await Promise.all([
    client.from("website_audit_evidence").select("step,state,summary,facts,observed_at,tool_version").eq("workspace_id",workspace).eq("audit_id",selection.id),
    client.from("website_audit_findings").select("code,severity,confidence,affected_url,observed,suggested_fix,service").eq("workspace_id",workspace).eq("audit_id",selection.id).order("code"),
    previous?client.from("website_audit_evidence").select("state,facts").eq("workspace_id",workspace).eq("audit_id",previous.id).eq("step","technical").maybeSingle():null,
  ]):[null,null,null];
  const latest=evidence?.data?.find(item=>item.step==="technical");
  const getFact=(data:unknown,key:string)=>{
    if(!data||typeof data!=="object"||Array.isArray(data))return "Unavailable";
    const value=(data as Record<string,unknown>)[key];
    return value===null||value===undefined?"Unavailable":typeof value==="boolean"?value?"Yes":"No":String(value);
  };
  return <main className="mx-auto max-w-5xl space-y-5 px-5 py-8">
    <Link href={"/app/"+workspace+"/leads?lead="+leadId} className={link}>Return to lead</Link>
    <header><p className="font-semibold text-emerald-800">{lead.data.name}</p><h1 className="text-3xl font-bold">Website audit</h1></header>
    <section className={card}>
      <p>Checks use a bounded sample of public HTML and HTTP responses. Rendered layout, screenshots, and full accessibility compliance are outside this check.</p>
      {editable&&!recent.some(run=>["queued","running"].includes(run.state))&&<ActionForm action={manageAudit.bind(null,workspace,leadId,"start",randomUUID())} label={recent.length?"Queue re-audit":"Queue audit"}>
        <label className="flex gap-2"><input type="checkbox" name="permitted" required/>I have permission to audit this public business website.</label>
        {!!process.env.PAGESPEED_API_KEY?<label className="flex gap-2"><input type="checkbox" name="performance"/>Include mobile and desktop PageSpeed Insights checks</label>:<p className="text-sm text-slate-700">PageSpeed Insights needs an environment-specific API key.</p>}
      </ActionForm>}
    </section>
    <section className={card}><h2 className="text-xl font-bold">Audit history</h2>
      {!recent.length&&<p>No audits have been queued.</p>}
      <ul className="space-y-2">{recent.map(run=><li key={run.id}><Link href={base+"&run="+run.id} className={link} aria-current={selection?.id===run.id?"page":undefined}>{utc(run.created_at)}</Link> · {pretty(run.state)}</li>)}</ul>
    </section>
    {selection&&<section className={card}>
      <h2 className="text-xl font-bold">Report</h2>
      <p>{pretty(selection.state)}{selection.step!=="done"&&" · "+selection.step}</p>
      {selection.target_url&&<p className="break-all">Recorded website {selection.target_url}</p>}
      {selection.state==="missing_website"&&<p>No website was available on the lead. Website absence was not verified.</p>}

      {editable&&["queued","running"].includes(selection.state)&&<div className="flex flex-wrap gap-4">
        <ActionForm action={runAuditStep.bind(null,workspace,selection.id)} label="Run next check">{selection.retry_at&&<p>Retry after {utc(selection.retry_at)}.</p>}</ActionForm>
        <ActionForm action={manageAudit.bind(null,workspace,leadId,"cancel",selection.id)} label="Cancel audit" danger>{null}</ActionForm>
      </div>}
      {evidence?.error||findings?.error||comparison?.error?<p role="alert">Evidence could not be loaded.</p>:null}
      {!evidence?.data?.length&&selection.state==="completed"&&<p>Evidence expired or is unavailable.</p>}
      {evidence?.data?.map(entry=><div key={entry.step} className="space-y-2 border-t pt-4">
        <h3 className="font-bold capitalize">{entry.step} · {entry.state}</h3><p>{entry.summary}</p>
        <p className="text-sm text-slate-700">{entry.tool_version} · {utc(entry.observed_at)}</p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {entry.facts&&typeof entry.facts==="object"&&!Array.isArray(entry.facts)&&Object.entries(entry.facts).map(([key,value])=><div className="break-words" key={key}><dt className="font-medium">{factLabels[key]??pretty(key)}</dt><dd>{value===null?"Unavailable":typeof value==="boolean"?value?"Yes":"No":String(value)}</dd></div>)}
        </dl>
      </div>)}
      {previous&&comparison?.data&&latest&&["observed","partial"].includes(comparison.data.state)&&["observed","partial"].includes(latest.state)&&<div className="space-y-2 border-t pt-4">
        <h3 className="font-bold">Compare with the previous available audit</h3><Link className={link} href={base+"&run="+previous.id}>{utc(previous.created_at)}</Link>
        <ul>{["httpStatus","titleLength","descriptionLength","missingAlt","viewportDeclared"].map(key=><li key={key}>{factLabels[key]} · {getFact(comparison?.data?.facts,key)} → {getFact(latest.facts,key)}</li>)}</ul>
      </div>}
    </section>}
    {selection&&<section className={card}><div className="flex flex-wrap justify-between gap-3"><h2 className="text-xl font-bold">Findings and service opportunities</h2><nav aria-label="Severity" className="flex flex-wrap gap-3">
      {["",...severities].map(value=><Link key={value} className={link} href={base+"&run="+selection.id+(value?"&severity="+value:"")} aria-current={value===filter?"page":undefined}>{value||"All"}</Link>)}</nav></div>
      {!findings?.data?.some(finding=>!filter||finding.severity===filter)&&<p>No current findings match this view.</p>}
      <ul className="space-y-4">{findings?.data?.filter(finding=>!filter||finding.severity===filter).map(finding=>{
        const service=services.data?.find(row=>row.name.toLowerCase().includes(finding.service.toLowerCase()));
        return <li className="space-y-1 rounded border p-3 break-words" key={finding.code}>
          <p className="font-bold">{finding.severity} · {finding.confidence==="heuristic"?"Human review suggested":"Observed"}</p>
          <p>{finding.observed}</p><p>{finding.suggested_fix}</p>
          <p className="text-sm">{finding.affected_url}</p>
          {service&&<p className="text-sm">Relevant workspace service · {service.name}</p>}
        </li>;
      })}</ul>
    </section>}
  </main>;
}
