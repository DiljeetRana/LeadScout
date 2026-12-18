"use server";

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { uuidSchema } from "@/lib/auth/validation";
import { supabaseEnvironment } from "@/lib/supabase/environment";
import { requireWorkspace } from "@/server/session";
import { assertOrigin } from "@/server/security";
import { pageSpeed, PageSpeedQuota, type Device } from "@/features/audits/pagespeed";
import { technicalAudit } from "@/features/audits/technical";
import type { AuditObservation } from "@/features/audits/types";
import type { ActionState } from "@/components/action-form";
import type { Database, Json } from "@/types/database";

const viewPath=(workspace:string)=>"/app/"+workspace+"/audits";

export async function manageAudit(workspace:string,leadId:string,operation:"start"|"cancel",itemId:string,_:ActionState,form:FormData):Promise<ActionState>{
  try{
    await assertOrigin();
    const target=uuidSchema.parse(workspace),lead=uuidSchema.parse(leadId),item=uuidSchema.parse(itemId);
    const {client,role}=await requireWorkspace(target);
    if(role==="viewer")return {error:"Your role allows viewing existing audits."};
    if(operation==="start"&&form.get("permitted")!=="on")return {error:"Confirm permission before starting an audit."};
    const performance=operation==="start"&&form.get("performance")==="on"&&!!process.env.PAGESPEED_API_KEY;
    const {error}=await client.rpc("manage_website_audit",{target,lead,operation,item,performance_enabled:performance});
    if(error)return {error:"The audit is unavailable. Check workspace permissions, exclusions, current runs, and limits."};
    revalidatePath(viewPath(target));
    return {success:operation==="start"?"Audit saved. Use Run next check to begin when a website is available.":"Audit cancelled."};
  }catch{return {error:"Check your session and workspace access."};}
}

type Claim={token:string;step:"technical"|Device;url:string};
function claimValue(value:Json):Claim|null{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  if(!uuidSchema.safeParse(value.token).success||typeof value.url!=="string"||!["technical","mobile","desktop"].includes(String(value.step)))return null;
  return {token:String(value.token),step:value.step as Claim["step"],url:value.url};
}

export async function runAuditStep(workspace:string,itemId:string):Promise<ActionState>{
  try{
    await assertOrigin();
    const target=uuidSchema.parse(workspace),item=uuidSchema.parse(itemId);
    const {user,role}=await requireWorkspace(target);
    if(role==="viewer")return {error:"Your role allows viewing existing audits."};
    const secret=process.env.SUPABASE_SECRET_KEY;
    if(!secret)return {error:"This environment needs the existing staging server secret to run audits."};
    const worker=createClient<Database>(supabaseEnvironment().url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await worker.rpc("claim_website_audit",{target,item,actor:user.id});
    if(error)return {error:"The check could not be claimed."};
    const claim=claimValue(data);
    if(!claim){revalidatePath(viewPath(target));return {error:"The check is already running, has finished, or cannot be retried yet."};}
    let observation:AuditObservation|{state:"retry"};
    try{
      observation=claim.step==="technical"?await technicalAudit(claim.url):await pageSpeed(claim.url,claim.step,process.env.PAGESPEED_API_KEY);
    }catch(error){
      observation=error instanceof PageSpeedQuota
        ? {state:"unavailable",summary:"PageSpeed Insights denied access or the quota was exhausted.",facts:{device:claim.step,provider:"Google PageSpeed Insights"},findings:[]}
        : {state:"retry"};
    }
    const stored=await worker.rpc("finish_website_audit",{target,item,lease_token:claim.token,observation});
    if(stored.error||!stored.data)return {error:"The lease expired or the audit changed before the result could be saved."};
    revalidatePath(viewPath(target));
    return {success:observation.state==="retry"?"Temporary failure. Wait before retrying the remaining check.":"Check recorded. Review the evidence or run the next check."};
  }catch{return {error:"Check workspace access and try again."};}
}
