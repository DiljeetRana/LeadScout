import Link from "next/link";
import { randomUUID } from "node:crypto";
import { ActionForm, Field } from "@/components/action-form";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import { deliveryConfiguration, selectedEmailProvider } from "@/server/email-delivery";
import { emailAction } from "./actions";

export const dynamic="force-dynamic";
export const maxDuration=25;
const card="space-y-4 rounded-xl border border-slate-200 bg-white p-5";
const link="font-medium text-emerald-800 underline";
const pretty=(state:string)=>state.replaceAll("_"," ");
const format=(value:string)=>new Date(value).toISOString().slice(0,16).replace("T"," ")+" UTC";

export default async function DeliveryPage({params,searchParams}:{
  params:Promise<{workspaceId:string}>;searchParams:Promise<{lead?:string}>;
}){
  const {workspaceId:workspace}=await params;
  const {client,role}=await requireWorkspace(workspace);
  const base="/app/"+workspace;
  const manage=role==="owner"||role==="admin";
  const setup=manage?deliveryConfiguration(workspace):null;
  const selected=uuidSchema.safeParse((await searchParams).lead);
  const lead=selected.success?selected.data:null;
  if(role==="viewer")return <main className="mx-auto max-w-4xl p-6 space-y-4"><h1 className="text-3xl font-bold">Email delivery</h1><p>Delivery records are available to workspace members and administrators.</p><Link className={link} href={base}>Return to workspace</Link></main>;
  const [connection,messages,approval,permissions,suppressed]=await Promise.all([
    client.from("email_sender_connections").select("from_email,state,mode,daily_limit,last_accepted_at").eq("workspace_id",workspace).maybeSingle(),
    client.from("outbound_emails").select("id,kind,recipient,subject,state,created_at,replied_at,unsubscribed_at").eq("workspace_id",workspace).order("created_at",{ascending:false}).limit(30),
    lead?client.from("outreach_drafts").select("approved_version").eq("workspace_id",workspace).eq("lead_id",lead).maybeSingle():null,
    lead?client.from("email_recipient_permissions").select("address,status,confirmed_at").eq("workspace_id",workspace).eq("lead_id",lead).order("confirmed_at",{ascending:false}).limit(30):null,
    client.from("email_suppressions").select("address,reason,created_at").eq("workspace_id",workspace).order("created_at",{ascending:false}).limit(30),
  ]);
  const sender=connection.data;
  const ready=sender?.state==="active"&&setup!==null&&setup.from===sender.from_email&&setup.mode===sender.mode;
  const smtp=selectedEmailProvider()==="smtp";
  if([connection,messages,approval,permissions,suppressed].some(result=>result?.error))
    return <main className="mx-auto max-w-4xl space-y-4 p-6"><h1 className="text-3xl font-bold">Email delivery unavailable</h1><Link className={link} href={base}>Return to workspace</Link></main>;
  const existing=messages.data??[];
  const ids=existing.map(m=>m.id);
  const events=ids.length?await client.from("email_provider_events").select("message_id,event_id,event_type,occurred_at")
    .eq("workspace_id",workspace).in("message_id",ids).order("occurred_at",{ascending:false}).limit(100):null;
  return <main className="mx-auto max-w-5xl space-y-5 p-5 sm:py-8">
    <nav className="flex gap-4"><Link className={link} href={base}>Workspace</Link>{lead&&<Link className={link} href={base+"/outreach?lead="+lead}>Outreach draft</Link>}</nav>
    <h1 className="text-3xl font-bold">Email delivery</h1>
    <section className={card}>
      <h2 className="text-xl font-semibold">Sender connection</h2>
      <p>{sender?sender.from_email+" · "+sender.state:"No sender connected"}</p>
      {sender&&<p className="text-sm">{smtp?"SMTP":"Resend"} · {sender.mode==="preview"?"Controlled Preview test":"Opt-in delivery"} · {sender.daily_limit} attempts per rolling day</p>}
      {sender?.last_accepted_at?<p className="text-sm">Last accepted by the mail provider {format(sender.last_accepted_at)}.</p>:
        <p className="text-sm">Sender health awaits a successful provider submission.</p>}
      {manage&&!setup&&<p>Preview sending needs a configured pilot workspace, authorized sender, controlled mailbox and {smtp?"SMTP":"Resend"} credentials.</p>}
      {manage&&setup&&!ready&&<ActionForm action={emailAction.bind(null,workspace,"connect")} label="Enable sender">
        <p>Configured From address · {setup.from}</p>
        <label className="flex gap-2"><input name="confirmed" type="checkbox" required/>I confirm that {smtp?"the SMTP account has permission to use":"Resend has verified the domain for"} this From address.</label>
      </ActionForm>}
      {manage&&sender?.state==="active"&&<div className="flex flex-wrap gap-4">
        <ActionForm action={emailAction.bind(null,workspace,"pause")} label="Pause sending">{null}</ActionForm>
        <ActionForm action={emailAction.bind(null,workspace,"disconnect")} label="Disconnect sender" danger>{null}</ActionForm>
      </div>}
    </section>
    {ready&&setup.mode==="preview"&&<section className={card}>
      <h2 className="text-xl font-semibold">Controlled Preview test</h2>
      <p>Only {setup.sink} can receive the fixed Preview test message.</p>
      <ActionForm action={emailAction.bind(null,workspace,"test")} label="Queue test email">
        <input type="hidden" name="request" value={randomUUID()}/>
        <Field name="recipient" type="email" label="Confirm exact test mailbox" maxLength={254}/>
        <label className="flex gap-2"><input name="confirmed" type="checkbox" required/>I control this mailbox and authorize this delivery test.</label>
      </ActionForm>
    </section>}
    {lead&&manage&&<section className={card}>
      <h2 className="text-xl font-semibold">Recipient permission</h2>
      <p>Record explicit permission for this sender and type of email. A publicly listed address does not grant permission.</p>
      <ul>{permissions?.data?.map(permission=><li key={permission.address}>{permission.address} · {pretty(permission.status)} · {format(permission.confirmed_at)}</li>)}</ul>
      {(["opt_in","revoke"] as const).map(operation=><details key={operation}><summary className="cursor-pointer">{operation==="opt_in"?"Record opt-in":"Revoke permission"}</summary>
        <ActionForm action={emailAction.bind(null,workspace,operation)} label={operation==="opt_in"?"Save permission":"Revoke and suppress"}>
          <input type="hidden" name="lead" value={lead}/>
          <Field label="Recipient email" name="recipient" type="email" maxLength={254}/>
          <Field label="Evidence reference" name="proof" maxLength={400}/>
          <label className="flex gap-2"><input name="confirmed" type="checkbox" required/>I confirm this permission record.</label>
        </ActionForm>
      </details>)}
      {ready&&setup.mode==="opt_in"&&approval?.data?.approved_version&&<ActionForm action={emailAction.bind(null,workspace,"queue")} label="Queue approved email">
        <input type="hidden" name="lead" value={lead}/><input type="hidden" name="version" value={approval.data.approved_version}/>
        <input type="hidden" name="request" value={randomUUID()}/>
        <Field label="Confirm exact opted-in recipient" name="recipient" type="email" maxLength={254}/>
        <label className="flex gap-2"><input name="confirmed" type="checkbox" required/>I confirm the recipient and approved version {approval.data.approved_version}.</label>
      </ActionForm>}
    </section>}
    <section className={card}>
      <h2 className="text-xl font-semibold">Recent email activity</h2>
      {!existing.length&&<p>No email activity yet.</p>}
      {existing.map(message=><article className="space-y-2 border-b pb-4" key={message.id}>
        <h3 className="font-semibold">{message.subject}</h3>
        <p>{message.recipient} · {pretty(message.state)}{message.replied_at?" · Reply recorded":""}{message.unsubscribed_at?" · Unsubscribed":""}</p>
        <p className="text-sm">{format(message.created_at)} · {message.kind==="test"?"Preview test":"Approved draft"}</p>
        {message.state==="unknown"&&<p className="text-sm">{smtp?"Check the recipient inbox and SMTP provider logs before sending again.":"Check this message in Resend before any further action. A signed delivery event can resolve this status."}</p>}
        <ol className="text-sm">{events?.data?.filter(event=>event.message_id===message.id)
          .map(event=><li key={event.event_id}>{format(event.occurred_at)} · {pretty(event.event_type)}</li>)}</ol>
        {manage&&message.state==="queued"&&<div className="flex flex-wrap gap-4">
          {ready&&<ActionForm action={emailAction.bind(null,workspace,"run")} label="Send this queued email">
            <input type="hidden" name="message" value={message.id}/>
            <label className="flex gap-2"><input name="confirmed" type="checkbox" required/>Send one email to {message.recipient}.</label>
          </ActionForm>}
          <ActionForm action={emailAction.bind(null,workspace,"cancel")} label="Cancel queued email">
            <input type="hidden" name="message" value={message.id}/>
          </ActionForm>
        </div>}
        {manage&&message.state==="sending"&&<ActionForm action={emailAction.bind(null,workspace,"check")} label="Check delivery status">
          <input type="hidden" name="message" value={message.id}/>
        </ActionForm>}
        {manage&&!message.replied_at&&["accepted","delivered"].includes(message.state)&&<ActionForm action={emailAction.bind(null,workspace,"reply")} label="Record a reply received">
          <input type="hidden" name="message" value={message.id}/>
        </ActionForm>}
      </article>)}
    </section>
    <section className={card}>
      <h2 className="text-xl font-semibold">Suppression list</h2>
      {!(suppressed.data??[]).length&&<p>No addresses are suppressed in this workspace.</p>}
      <ul>{suppressed.data?.map(row=><li key={row.address}>{row.address} · {pretty(row.reason)}</li>)}</ul>
    </section>
  </main>;
}
