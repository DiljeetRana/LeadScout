import Link from "next/link";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import { ActionForm,Field } from "@/components/action-form";
import { change,contactScan } from "./actions";
import { ImportLeads } from "./import";
import { LeadScore } from "../scoring/lead-score";
import { ranksSchema } from "../scoring/data";
import type { z } from "zod";

export const dynamic="force-dynamic";
const states=["new","qualified","contacted","replied","meeting","won","lost","suppressed"];
const card="space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const control="block rounded border border-slate-300 bg-white px-2 py-1";
const link="font-medium text-emerald-800 underline";
const utc=(value:string)=>new Date(value).toISOString().slice(0,16).replace("T"," ")+" UTC";
function safeLink(value:string|null|undefined){
  try{const url=new URL(value??"");return ["https:","http:"].includes(url.protocol)&&!url.username&&!url.password ? url.href:null;}
  catch{return null;}
}
type Listing={id:string;name:string;city:string|null;country:string|null;origin:string;status:string;owner_id:string|null};
type Filters={q?:string;status?:string;view?:string;list?:string;page?:string;lead?:string};
const trim=(value:unknown)=>typeof value==="string"?value.trim().slice(0,120):"";

export default async function Pipeline({params,searchParams}:{params:Promise<{workspaceId:string}>;searchParams:Promise<Filters>}){
  const {workspaceId:workspace}=await params;
  const {client,role}=await requireWorkspace(workspace);
  const path="/app/"+workspace+"/leads";
  const manager=role==="owner"||role==="admin", editable=role!=="viewer";
  const filter=await searchParams;
  const leadId=uuidSchema.safeParse(filter.lead);
  const [lists,members]=await Promise.all([
    client.from("lead_lists").select("id,name,filters").eq("workspace_id",workspace).order("name").limit(100),
    client.from("memberships").select("user_id,role").eq("workspace_id",workspace).limit(100),
  ]);
  const memberIds=members.data?.map(row=>row.user_id)??[];
  const profiles=memberIds.length?await client.from("profiles").select("id,display_name").in("id",memberIds):null;
  const labels=new Map(profiles?.data?.map(row=>[row.id,row.display_name]));
  const display=(id:string)=>labels.get(id)||id;
  const options=memberIds.map(id=><option key={id} value={id}>{display(id)}</option>);
  const named=(lists.data??[]).filter(value=>value.filters===null);
  const saved=(lists.data??[]).filter(value=>value.filters!==null);
  const selectedView=saved.find(value=>value.id===filter.view);
  const stored=selectedView?.filters;
  const snapshot=stored&&typeof stored==="object"&&!Array.isArray(stored)?stored:{};
  const q=trim(selectedView?snapshot.query:filter.q);
  const status=trim(selectedView?snapshot.status:filter.status);
  const page=Math.max(1,Math.min(1000,Math.floor(Number(filter.page)||1)));
  const selectedList=named.find(item=>item.id===filter.list);
  const pageLink=(number:number)=>path+"?"+new URLSearchParams({q,status,list:selectedList?.id??"",view:selectedView?.id??"",page:String(number)});
  const listing=leadId.success?null:await client.rpc("pipeline_page",{
    target:workspace,search:q,status_filter:states.includes(status)?status:undefined,list_filter:selectedList?.id,page_number:page
  });
  const parsed=listing?.data;
  const result=parsed&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed:{};
  const leads=(Array.isArray(result.rows)?result.rows:[]) as Listing[];
  const ranks=leads.length?ranksSchema.safeParse((await client.rpc("lead_rank_summary",{target:workspace,leads:leads.map(lead=>lead.id)})).data).data:undefined;
  const detail=leadId.success?<LeadDetail workspace={workspace} leadId={leadId.data} editable={editable} manager={manager} display={display} options={options} lists={named}/>:null;
  return <main className="mx-auto max-w-6xl space-y-5 p-5 sm:py-8">
    <div className="flex flex-wrap gap-5"><Link href={"/app/"+workspace} className={link}>Workspace</Link><Link href={"/app/"+workspace+"/discovery"} className={link}>Discovery</Link><Link href={"/app/"+workspace+"/scoring"} className={link}>Qualification dashboard</Link><Link href={path} className={link}>All leads</Link></div>
    <h1 className="text-3xl font-bold">Lead pipeline</h1>
    {lists.error||members.error||listing?.error?<p role="alert">Pipeline unavailable. Check that the Phase 5 migration is applied.</p>:null}
    {detail??<>
      <section className={card}>
        <form action={path} className="flex flex-wrap items-end gap-4">
          <label>Search<input name="q" className={control} defaultValue={q}/></label>
          <label>Status<select name="status" className={control} defaultValue={status}><option value="">All statuses</option>{states.map(value=><option key={value}>{value}</option>)}</select></label>
          <label>List<select name="list" className={control} defaultValue={selectedList?.id??""}><option value="">All lists</option>{named.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></label>
          <label>Saved view<select name="view" className={control} defaultValue={selectedView?.id??""}><option value="">None</option>{saved.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></label>
          <button className="rounded border px-3 py-1">Filter</button>
        </form>
        {editable&&<div className="grid gap-4 sm:grid-cols-2">
          <ActionForm action={change.bind(null,workspace,"list",null)} label="Create list"><Field name="name" label="New list name" maxLength={80}/></ActionForm>
          <ActionForm action={change.bind(null,workspace,"view",null)} label="Save these filters"><Field name="name" label="View name" maxLength={80}/><input type="hidden" name="viewStatus" value={status}/><input type="hidden" name="viewQuery" value={q}/></ActionForm>
        </div>}
      </section>
      <section className={card}>
        <h2 className="text-xl font-semibold">Leads</h2>
        {!leads.length&&<p>No leads match this view.</p>}
        {!!leads.length&&(editable?<ActionForm action={change.bind(null,workspace,"bulk",null)} label="Apply bulk change">
          <div className="flex flex-wrap gap-3">
            <label>Action<select name="operation" className={control}><option value="status">Set status</option><option value="tag">Add tag</option>{manager&&<option value="assign">Assign owner</option>}</select></label>
            <label>Status<select name="status" className={control}>{states.map(value=><option key={value}>{value}</option>)}</select></label>
            <label>Tag<input className={control} name="value" maxLength={40}/></label>
            {manager&&<label>Assignee<select className={control} name="assignee"><option value="">Unassigned</option>{options}</select></label>}
          </div>
          <LeadRows leads={leads} path={path} display={display} ranks={ranks} selectable/>
        </ActionForm>:<LeadRows leads={leads} path={path} display={display} ranks={ranks}/>)}
        <nav className="flex gap-4" aria-label="Lead pages">{page>1&&<Link className={link} href={pageLink(page-1)}>Previous</Link>}{Number(result.total??0)>page*20&&<Link className={link} href={pageLink(page+1)}>Next</Link>}</nav>
      </section>
      {manager&&<section className={card}>
        <h2 className="text-xl font-semibold">CSV transfers</h2><ImportLeads workspace={workspace}/>
        <form action={path+"/export"} method="post"><p className="text-sm">Exports up to 500 eligible workspace CSV records. Provider data, contact evidence, and suppressed leads are excluded.</p><button className="mt-2 rounded border px-3 py-1">Download eligible CSV</button></form>
      </section>}
    </>}
  </main>;
}

function LeadRows({leads,path,display,selectable,ranks}:{leads:Listing[];path:string;display:(id:string)=>string;selectable?:boolean;ranks?:z.infer<typeof ranksSchema>}){
  return <ul className="divide-y">{leads.map(lead=><li className="flex flex-wrap items-center gap-3 py-3" key={lead.id}>
    {selectable&&<input type="checkbox" name="ids" value={lead.id} aria-label={"Select "+lead.name}/>}
    <Link className={link} href={path+"?lead="+lead.id}>{lead.name}</Link>
    <span className="text-sm">{[lead.status,lead.city,lead.country,lead.owner_id&&display(lead.owner_id)].filter(Boolean).join(" · ")}</span>
    {ranks?.[lead.id] && <Link className="text-sm text-emerald-800 underline" href={path+"?lead="+lead.id+"#lead-score"}>
      {ranks[lead.id].score === null ? "Unscored" : `Score ${ranks[lead.id].score}/100`} · {ranks[lead.id].qualification}
    </Link>}
  </li>)}</ul>;
}

async function LeadDetail({workspace,leadId,editable,manager,display,options,lists}:{workspace:string;leadId:string;editable:boolean;manager:boolean;display:(id:string)=>string;options:React.ReactNode;lists:{id:string;name:string}[]}){
  const {client}=await requireWorkspace(workspace);
  const [record,stage,items,contacts,evidence,correction,memberships,duplicates,score]=await Promise.all([
    client.from("leads").select("name,website,industry,country,city,origin,observed_at,provenance").eq("workspace_id",workspace).eq("id",leadId).maybeSingle(),
    client.from("lead_pipeline").select("status,owner_id,merged_into").eq("workspace_id",workspace).eq("lead_id",leadId).maybeSingle(),
    client.from("lead_items").select("id,kind,body,done,actor_id,created_at").eq("workspace_id",workspace).eq("lead_id",leadId).order("created_at",{ascending:false}).limit(100),
    client.from("contacts").select("id,kind,value,checked,classification").eq("workspace_id",workspace).eq("lead_id",leadId).order("kind").limit(50),
    client.from("contact_evidence").select("contact_id,source_url,method,observed_at,expires_at").eq("workspace_id",workspace).eq("lead_id",leadId).order("observed_at",{ascending:false}).limit(150),
    client.from("lead_website_corrections").select("website,evidence_url").eq("workspace_id",workspace).eq("lead_id",leadId).maybeSingle(),
    client.from("lead_list_items").select("list_id").eq("workspace_id",workspace).eq("lead_id",leadId).limit(100),
    client.from("duplicate_reviews").select("lead_id,other_id").eq("workspace_id",workspace).eq("resolved",false).or("lead_id.eq."+leadId+",other_id.eq."+leadId).limit(10),
    client.rpc("lead_score_detail",{target:workspace,lead:leadId}),
  ]);
  if(!record.data||[record,stage,items,contacts,evidence,correction,memberships,duplicates].some(result=>result.error))return <p role="alert">This lead is unavailable or its source record has expired.</p>;
  const lead=record.data, state=stage.data;
  const website=safeLink(correction.data?.website??lead.website);
  const provenance=lead.provenance;
  const permissions=provenance&&typeof provenance==="object"&&!Array.isArray(provenance)?provenance.allowedUses:null;
  const source=safeLink(provenance&&typeof provenance==="object"&&!Array.isArray(provenance)&&typeof provenance.source==="string"?provenance.source:null);
  const detailPath="/app/"+workspace+"/leads?lead=";
  return <>
    <section className={card}>
      <h2 className="text-2xl font-bold">{lead.name}</h2>
      <p>{[lead.industry,lead.city,lead.country].filter(Boolean).join(" · ")}</p>
      <p>{website?<a className={link} href={website} rel="noreferrer">{website}</a>:"Website not supplied by source."}</p>
      <p>{source?<a className={link} href={source} rel="noreferrer">Wikidata business record</a>:"Workspace CSV"}{lead.observed_at&&" · "+utc(lead.observed_at)}</p>
      {safeLink(correction.data?.evidence_url)&&<a className={link} href={safeLink(correction.data?.evidence_url)!} rel="noreferrer">Website correction evidence</a>}
      <p>{state?.status??"new"} · {state?.owner_id?display(state.owner_id):"Unassigned"}</p>
      {state?.merged_into&&<p>Linked duplicate. <Link className={link} href={detailPath+state.merged_into}>Open primary record</Link></p>}
      {editable&&<div className="grid gap-4 sm:grid-cols-2">
        <ActionForm action={change.bind(null,workspace,"status",leadId)} label="Save status"><label>Status<select name="value" className={control} defaultValue={state?.status??"new"}>{states.map(value=><option key={value}>{value}</option>)}</select></label></ActionForm>
        {manager&&<ActionForm action={change.bind(null,workspace,"assign",leadId)} label="Assign owner"><label>Assignee<select name="value" className={control} defaultValue={state?.owner_id??""}><option value="">Unassigned</option>{options}</select></label></ActionForm>}
      </div>}
    </section>
    <LeadScore workspace={workspace} lead={leadId} detail={score.data} editable={editable}
      csvPermission={manager&&lead.origin==="customer_csv"?Array.isArray(permissions)&&permissions.includes("derive"):undefined}/>
    <section className={card}>
      <h2 className="text-xl font-semibold">Contact evidence</h2>
      <p className="text-sm">Public business contacts only. Syntax checks do not verify mailbox ownership, DNS/MX, deliverability, or permission to contact.</p>
      {!contacts.data?.length&&<p>{state?.status==="suppressed"?"Evidence is hidden for suppressed leads.":"No current contact evidence."}</p>}
      <ul className="space-y-4">{contacts.data?.map(contact=><li key={contact.id} className="border-b pb-3">
        <p className="break-all font-semibold">{contact.value}</p>
        <p className="text-sm">{contact.classification.replaceAll("_"," ")} · {contact.checked.replaceAll("_"," ")}</p>
        <ul>{evidence.data?.filter(entry=>entry.contact_id===contact.id).map(entry=><li key={entry.source_url} className="text-sm">
          {safeLink(entry.source_url)&&<a className={link} href={safeLink(entry.source_url)!} rel="noreferrer">Source page</a>} · {entry.method.replaceAll("_"," ")} · observed {utc(entry.observed_at)} · expires {utc(entry.expires_at)}
        </li>)}</ul>
        {editable&&<ActionForm action={change.bind(null,workspace,"contact_delete",leadId)} label="Remove evidence" danger><input type="hidden" name="value" value={contact.id}/></ActionForm>}
      </li>)}</ul>
      {editable&&website&&state?.status!=="suppressed"&&<details>
        <summary className="cursor-pointer font-semibold text-emerald-800">Observe a public business page</summary>
        <ActionForm action={contactScan.bind(null,workspace,leadId)} label="Check this page">
          <Field name="page" label="Page URL on the business site" type="url" value={website} maxLength={500}/>
          <label className="flex gap-2"><input name="permitted" type="checkbox" required/>I confirmed this public page permits automated access.</label>
        </ActionForm>
      </details>}
    </section>
    <section className={card}>
      <h2 className="text-xl font-semibold">Lists and duplicates</h2>
      {lists.filter(v=>memberships.data?.some(m=>m.list_id===v.id)).map(value=><div key={value.id} className="flex flex-wrap items-center gap-3"><span>{value.name}</span>
        {editable&&<ActionForm action={change.bind(null,workspace,"list_remove",leadId)} label="Remove from list"><input type="hidden" name="value" value={value.id}/></ActionForm>}
      </div>)}
      {editable&&lists.length>0&&<ActionForm action={change.bind(null,workspace,"list_add",leadId)} label="Add to list"><label>Choose list<select name="value" className={control}>{lists.map(value=><option key={value.id} value={value.id}>{value.name}</option>)}</select></label></ActionForm>}
      {duplicates.data?.map(value=>{
        const other=value.lead_id===leadId?value.other_id:value.lead_id;
        return <div key={other} className="space-y-2"><Link className={link} href={detailPath+other}>Review possible duplicate</Link>
          {manager&&<ActionForm action={change.bind(null,workspace,"merge",leadId)} label="Link under other record"><input type="hidden" name="value" value={other}/><p className="text-sm">Keeps both records and their source evidence.</p></ActionForm>}</div>;
      })}
      {!duplicates.data?.length&&<p>No unresolved duplicate matches.</p>}
    </section>
    <section id="lead-tasks" className={card}>
      <h2 className="text-xl font-semibold">Notes, tasks, and activity</h2>
      <ul className="space-y-3">{items.data?.map(item=><li className="border-b pb-3" key={item.id}>
        <p className="whitespace-pre-wrap break-words"><strong className="capitalize">{item.kind}</strong> · {item.body}{item.done&&" · Done"}</p>
        <p className="text-sm">{utc(item.created_at)}{item.actor_id&&" · "+display(item.actor_id)}</p>
        {editable&&item.kind==="task"&&!item.done&&<ActionForm action={change.bind(null,workspace,"complete",leadId)} label="Mark done"><input type="hidden" name="value" value={item.id}/></ActionForm>}
      </li>)}</ul>
      {!items.data?.length&&<p>No notes, tasks, or activity yet.</p>}
      {editable&&<div className="grid gap-4 sm:grid-cols-3">{["note","task","tag"].map(kind=><ActionForm key={kind} action={change.bind(null,workspace,kind,leadId)} label={"Add "+kind}><Field name="value" label={kind==="note"?"Note":kind==="task"?"Task":"Tag"} maxLength={kind==="tag"?40:2000}/></ActionForm>)}</div>}
    </section>
    <section className={card}><h2 className="text-xl font-semibold">Audits and outreach</h2>
      <div className="flex flex-wrap gap-4">
        <Link className={link} href={"/app/"+workspace+"/audits?lead="+leadId}>Open website audits</Link>
        <Link className={link} href={"/app/"+workspace+"/outreach?lead="+leadId}>Open outreach drafts</Link>
      </div>
    </section>
  </>;
}
