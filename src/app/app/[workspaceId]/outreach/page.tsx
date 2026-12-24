import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm, Field } from "@/components/action-form";
import { uuidSchema } from "@/lib/auth/validation";
import { requireWorkspace } from "@/server/session";
import { configuredDraftModel, selectedDraftProvider } from "@/server/outreach-worker";
import { channels, channelLabels, contentSchema, contextSchema, languages, optionsSchema, tones, type DraftContent, type DraftContext, type DraftOptions } from "@/features/outreach/model";
import { updateOutreach } from "./actions";
import { CopyDraft } from "./copy";
import { TemplatePreview } from "./template-preview";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const card="space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const link="font-medium text-emerald-800 underline";
const control="block w-full rounded border border-slate-300 p-2";
const languageLabels={en:"English",es:"Spanish",fr:"French"};
const defaultOptions:DraftOptions={language:"en",tone:"direct",service:"",recipient:"",findings:[]};
const display = (text:string) => text.replaceAll("_"," ");
const time = (text:string) => new Date(text).toISOString().slice(0,16).replace("T"," ")+" UTC";

function Preferences({options,services,facts}:{options:DraftOptions;services:{name:string}[];facts:DraftContext["facts"]}){
  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Language<select className={control} name="language" defaultValue={options.language}>
        {languages.map(language=><option key={language} value={language}>{languageLabels[language]}</option>)}
      </select></label>
      <label>Tone<select className={control} name="tone" defaultValue={options.tone}>
        {tones.map(tone=><option key={tone} value={tone}>{tone}</option>)}
      </select></label>
      <label>Workspace service<select className={control} name="service" defaultValue={options.service}>
        <option value="">No selected service</option>{services.map(service=><option key={service.name}>{service.name}</option>)}
      </select></label>
      <Field name="recipient" label="Recipient name, if known" value={options.recipient} required={false} maxLength={80}/>
    </div>
    {facts.length>0&&<fieldset className="space-y-1"><legend>Audit findings to cite (up to three)</legend>
      {facts.map(fact=><label className="flex gap-2" key={fact.code}><input name="findings" type="checkbox" value={fact.code}
        defaultChecked={options.findings.includes(fact.code)}/>{display(fact.code)}</label>)}
    </fieldset>}
  </>;
}

function BodyFields({content,language,templates=false}:{content?:DraftContent;language:string;templates?:boolean}){
  return <div className="space-y-3">{channels.map(field=><label key={field} className="block">
    {channelLabels[field]}<textarea className={control} name={field} required rows={field==="subject"?1:4}
      spellCheck={!templates} lang={language} maxLength={field==="subject"?160:3000} defaultValue={content?.[field]}/>
  </label>)}</div>;
}

export default async function OutreachPage({params,searchParams}:{params:Promise<{workspaceId:string}>;searchParams:Promise<{lead?:string}>}){
  const {workspaceId:workspace}=await params;
  const {client,role}=await requireWorkspace(workspace);
  const base="/app/"+workspace;
  const leadId=uuidSchema.safeParse((await searchParams).lead);
  if(!leadId.success)return <main className="mx-auto max-w-4xl p-6"><h1 className="text-3xl font-bold">Outreach drafts</h1>
    <Link className={link} href={base+"/leads"}>Choose a lead from the pipeline</Link></main>;
  const lead=leadId.data;
  const manager=role==="owner"||role==="admin", editable=role!=="viewer";
  const [person,current,versions,generations,services,templates,review,defaultContext]=await Promise.all([
    client.from("leads").select("name,origin,provenance").eq("workspace_id",workspace).eq("id",lead).maybeSingle(),
    client.from("outreach_drafts").select("active_version,approved_version,reviewer_id,reviewed_at").eq("workspace_id",workspace).eq("lead_id",lead).maybeSingle(),
    client.from("outreach_draft_versions").select("version,origin,preferences,content,evidence,created_at").eq("workspace_id",workspace).eq("lead_id",lead).order("version",{ascending:false}).limit(20),
    client.from("outreach_generations").select("id,requested_model,actual_model,prompt_version,state,reason,attempts,cost_micros,input_tokens,output_tokens,used_finding,result_version,available_at").eq("workspace_id",workspace).eq("lead_id",lead).order("created_at",{ascending:false}).limit(10),
    client.from("service_offerings").select("name").eq("workspace_id",workspace).order("name").limit(50),
    client.from("outreach_templates").select("id,name,language,content").eq("workspace_id",workspace).order("name").limit(50),
    client.rpc("outreach_review_current",{target:workspace,lead}),
    client.rpc("outreach_page_context",{target:workspace,lead}),
  ]);
  const leadPath=base+"/leads?lead="+lead;
  const defaults=contextSchema.safeParse(defaultContext.data);
  if(!person.data||!defaults.success||[person,current,versions,generations,services,templates,review,defaultContext].some(result=>result.error))
    return <main className="mx-auto max-w-4xl space-y-4 p-6"><h1 className="text-3xl font-bold">Drafts unavailable</h1>
      <p>Check workspace access and lead eligibility.</p><Link className={link} href={leadPath}>Return to lead</Link></main>;
  const history=(versions.data??[]).flatMap(item=>{
    const body=contentSchema.safeParse(item.content),options=optionsSchema.safeParse(item.preferences),source=contextSchema.safeParse(item.evidence);
    return body.success&&options.success&&source.success?[{...item,body:body.data,options:options.data,source:source.data}]:[];
  });
  const activeVersion=current.data?.active_version??0;
  let active=history.find(item=>item.version===activeVersion);
  if(!active&&activeVersion>0){
    const saved=await client.from("outreach_draft_versions").select("version,origin,preferences,content,evidence,created_at")
      .eq("workspace_id",workspace).eq("lead_id",lead).eq("version",activeVersion).maybeSingle();
    const item=saved.data;
    if(item){
      const body=contentSchema.safeParse(item.content),options=optionsSchema.safeParse(item.preferences),source=contextSchema.safeParse(item.evidence);
      if(body.success&&options.success&&source.success)active={...item,body:body.data,options:options.data,source:source.data};
    }
  }
  const options=active?.options??defaultOptions;
  const context=options.service?contextSchema.safeParse((await client.rpc("outreach_page_context",{target:workspace,lead,service_name:options.service})).data).data??defaults.data:defaults.data;
  const sourceChanged=active&&(active.source.company!==context.company||active.source.sender!==context.sender||active.source.service!==context.service
    || active.source.caseStudy!==context.caseStudy||active.source.facts.some(f=>!context.facts.some(currentFact=>JSON.stringify(currentFact)===JSON.stringify(f))));
  const usable={...options,service:context.service,findings:options.findings.filter(code=>context.facts.some(fact=>fact.code===code))};
  const templateList=(templates.data??[]).flatMap(item=>{
    const body=contentSchema.safeParse(item.content);return body.success?[{...item,content:body.data}]:[];
  });
  const generation=generations.data?.[0];
  const pending=generation&&["queued","running"].includes(generation.state);
  const model=configuredDraftModel();
  const useGemini=selectedDraftProvider()==="gemini";
  const canGenerate=Boolean(model&&process.env.SUPABASE_SECRET_KEY);
  const provenance=person.data.provenance;
  const permitted=provenance&&typeof provenance==="object"&&!Array.isArray(provenance)&&Array.isArray(provenance.allowedUses)&&provenance.allowedUses.includes("outreach_draft");
  const state=review.data?"Approved":active?"Review needed":"No current version";
  const duplicate=active&&history.some(item=>item.version!==activeVersion&&item.body.email.replace(/\s+/g," ").trim().toLowerCase()===active.body.email.replace(/\s+/g," ").trim().toLowerCase());
  const meta=(version:number)=>generations.data?.find(item=>item.result_version===version);
  return <main className="mx-auto max-w-6xl space-y-5 p-5 sm:py-8">
    <nav className="flex flex-wrap gap-4"><Link className={link} href={leadPath}>Return to lead</Link><Link className={link} href={base+"/audits?lead="+lead}>Website audits</Link><Link className={link} href={base+"/delivery?lead="+lead}>Email delivery</Link></nav>
    <h1 className="text-3xl font-bold">Outreach drafts</h1>
    <p>{person.data.name} · {state}</p>
    {sourceChanged&&<p role="status" className="text-amber-800">Source evidence changed. Review the current evidence and save a new version.</p>}
    {duplicate&&<p role="status" className="text-amber-800">This email repeats an earlier version for this lead.</p>}
    <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
      <section className={card}>
        <h2 className="text-xl font-semibold">Draft editor</h2>
        {editable?<ActionForm key={activeVersion} action={updateOutreach.bind(null,workspace,lead,"manual")} label="Save draft version">
          <input type="hidden" name="version" value={activeVersion}/>
          <Preferences options={usable} services={services.data??[]} facts={context.facts}/>
          <BodyFields content={active?.body} language={usable.language}/>
        </ActionForm>:active&&<dl className="space-y-3">{channels.map(field=><div key={field}>
          <dt className="font-semibold">{channelLabels[field]}</dt><dd className="whitespace-pre-wrap break-words">{active.body[field]}</dd>
        </div>)}</dl>}
        {active&&editable&&!sourceChanged&&<CopyDraft body={active.body}/>}
        {active&&editable&&!sourceChanged&&!review.data&&<ActionForm action={updateOutreach.bind(null,workspace,lead,"approve")} label="Approve reviewed version">
          <input type="hidden" name="version" value={activeVersion}/><input type="hidden" name="candidate" value={activeVersion}/>
          <p className="text-sm">Confirm the saved wording, intended recipient, and evidence before approving.</p>
        </ActionForm>}
        {review.data&&current.data?.reviewed_at&&<p className="text-sm">Reviewed {time(current.data.reviewed_at)}.</p>}
      </section>
      <aside className={card}>
        <h2 className="text-xl font-semibold">Original evidence</h2>
        <p className="text-sm">Sender · {context.sender||"Workspace identity missing"}<br/>Company variable · {context.company||"Unavailable or restricted"}</p>
        {context.caseStudy&&<p className="text-sm">Workspace case study · {context.caseStudy}</p>}
        {context.facts.length===0&&<p>No current eligible findings.</p>}
        <ul className="space-y-2">{context.facts.map(fact=><li key={fact.code}><Link className={link} href={base+"/audits?lead="+lead+"&run="+fact.audit}>{display(fact.code)}</Link>
          <p className="text-sm">Observed {time(fact.observedAt)}</p></li>)}</ul>
        {manager&&person.data.origin==="customer_csv"&&<ActionForm action={updateOutreach.bind(null,workspace,lead,"permission")} label="Save draft source permission">
          <label className="flex gap-2 text-sm"><input name="permitted" type="checkbox" defaultChecked={Boolean(permitted)}/>
            I have permission to include the company name from this import in drafts.</label>
        </ActionForm>}
      </aside>
    </div>
    {editable&&<section className={card}>
      <h2 className="text-xl font-semibold">AI generation</h2>
      {!canGenerate&&<p>Set {useGemini?"GEMINI_API_KEY":"OPENAI_API_KEY"} in Vercel Preview to enable generation.</p>}
      {canGenerate&&<p className="text-sm">{useGemini?"Google Gemini":"OpenAI"} · {model}</p>}
      {canGenerate&&!pending&&<ActionForm action={updateOutreach.bind(null,workspace,lead,"queue")} label={active?"Queue alternative draft":"Queue draft generation"}>
        <input type="hidden" name="version" value={activeVersion}/><input type="hidden" name="request" value={randomUUID()}/>
        <Preferences options={usable} services={services.data??[]} facts={context.facts}/>
      </ActionForm>}
      {generation&&<p className="text-sm">Latest request · {display(generation.state)}{generation.reason&&" · "+display(generation.reason)} · {generation.attempts} attempts
        {generation.result_version&&" · version "+generation.result_version}
        {pending&&generation.state==="queued"&&generation.reason==="rate_limited"&&" · Retry after "+time(generation.available_at)}</p>}
      {pending&&<div className="flex flex-wrap gap-4">
        {canGenerate&&generation.requested_model!==model&&<p className="text-sm">Cancel this request to queue a draft with {useGemini?"Gemini":"OpenAI"}.</p>}
        {canGenerate&&generation.requested_model===model&&<ActionForm action={updateOutreach.bind(null,workspace,lead,"run")} label="Run queued generation">
          <input type="hidden" name="job" value={generation.id}/>
        </ActionForm>}
        <ActionForm action={updateOutreach.bind(null,workspace,lead,"cancel")} label="Cancel generation">
          <input type="hidden" name="job" value={generation.id}/>
        </ActionForm>
      </div>}
    </section>}
    {editable&&<section className={card}>
      <h2 className="text-xl font-semibold">Workspace templates</h2>
      {templateList.length?<TemplatePreview templates={templateList} context={context} options={usable} version={activeVersion}
        action={updateOutreach.bind(null,workspace,lead,"template")}/>:<p>No workspace templates yet.</p>}
      {manager&&<details>
        <summary className="cursor-pointer font-medium">Create a template</summary>
        <ActionForm action={updateOutreach.bind(null,workspace,lead,"create_template")} label="Save workspace template">
          <Field name="template_name" label="Template name" maxLength={80}/>
          <label>Language<select className={control} name="language" defaultValue={usable.language}>
            {languages.map(language=><option key={language} value={language}>{languageLabels[language]}</option>)}
          </select></label>
          <p className="text-sm">Variables available: {"{{company}}, {{sender}}, {{recipient}}, {{service}}, {{case_study}}"}.</p>
          <BodyFields language={usable.language} templates/>
        </ActionForm>
      </details>}
    </section>}
    <section className={card}>
      <h2 className="text-xl font-semibold">Version history</h2>
      {!history.length&&<p>No current draft versions.</p>}
      {history.map(item=>{
        const generation=meta(item.version);
        return <details key={item.version} className="space-y-2 border-b pb-2">
          <summary className="cursor-pointer">Version {item.version} · {item.origin}{item.version===activeVersion&&" · active"} · {time(item.created_at)}</summary>
          {generation&&<p className="text-sm">{generation.actual_model||generation.requested_model} · Prompt v{generation.prompt_version}
            {" · "}{generation.input_tokens??0} input / {generation.output_tokens??0} output tokens · {generation.cost_micros} µUSD estimated</p>}
          {generation?.used_finding&&<p className="text-sm">Cited finding · {display(generation.used_finding)}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><h3 className="font-semibold">Saved version</h3><dl className="space-y-2">{channels.map(field=><div key={field}>
              <dt className="font-semibold">{channelLabels[field]}</dt><dd className="whitespace-pre-wrap break-words">{item.body[field]}</dd>
            </div>)}</dl></div>
            {active&&item.version!==activeVersion&&<div><h3 className="font-semibold">Current version</h3>
              <dl className="space-y-2">{channels.map(field=><div key={field}><dt className="font-semibold">{channelLabels[field]}</dt>
                <dd className="whitespace-pre-wrap break-words">{active.body[field]}</dd></div>)}</dl></div>}
          </div>
          {editable&&item.version!==activeVersion&&<ActionForm action={updateOutreach.bind(null,workspace,lead,"restore")} label="Restore as new version">
            <input type="hidden" name="version" value={activeVersion}/><input type="hidden" name="candidate" value={item.version}/>
          </ActionForm>}
        </details>;
      })}
    </section>
  </main>;
}
