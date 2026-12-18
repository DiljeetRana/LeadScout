"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { uuidSchema } from "@/lib/auth/validation";
import { supabaseEnvironment } from "@/lib/supabase/environment";
import type { Database } from "@/types/database";
import type { ActionState } from "@/components/action-form";
import { parseCsv,mapImport,importFields } from "@/features/contacts/csv";
import { observePublicPage } from "@/features/contacts/evidence";
import { publicUrl } from "@/features/contacts/safe-http";

function path(workspace:string){return "/app/"+workspace+"/leads";}
function refresh(workspace:string){revalidatePath(path(workspace));}
export async function change(workspace:string,operation:string,id:string|null,_:ActionState,form:FormData):Promise<ActionState>{
  try{
    await assertOrigin();
    const target=uuidSchema.parse(workspace);
    const {client,role}=await requireWorkspace(target);
    if(role==="viewer")return {error:"Your role allows viewing leads only."};
    const ids=id?[uuidSchema.parse(id)]:form.getAll("ids").map(value=>uuidSchema.parse(value));
    const op=operation==="bulk"?String(form.get("operation")):operation;
    if(operation==="bulk"&&!["status","tag","assign"].includes(op))return {error:"Choose a bulk action."};
    const value=String(form.get(op==="status"&&operation==="bulk"?"status":op==="assign"&&operation==="bulk"?"assignee":"value")??"");
    const {error}=await client.rpc("change_pipeline",{target,operation:op,payload:{ids,value,name:String(form.get("name")??""),status:String(form.get("viewStatus")??""),query:String(form.get("viewQuery")??"")}});
    if(error)return {error:"This change could not be saved. Check the selection and your permissions."};
    refresh(target);
    return {success:"Saved."};
  }catch{return {error:"Check your session and try again."};}
}

export async function contactScan(workspace:string,lead:string,_:ActionState,form:FormData):Promise<ActionState>{
  try{
    await assertOrigin();
    const target=uuidSchema.parse(workspace),id=uuidSchema.parse(lead);
    const {client,user,role}=await requireWorkspace(target);
    if(role==="viewer"||form.get("permitted")!=="on")return {error:"Confirm this business page permits automated access."};
    const [record,correction]=await Promise.all([
      client.from("leads").select("website,country").eq("workspace_id",target).eq("id",id).maybeSingle(),
      client.from("lead_website_corrections").select("website").eq("workspace_id",target).eq("lead_id",id).maybeSingle(),
    ]);
    const site=correction.data?.website??record.data?.website;
    if(!site||record.error||correction.error)return {error:"Add a verified business website before scanning for contacts."};
    const url=publicUrl(String(form.get("page")??""));
    if(url.href.length>500||url.origin!==publicUrl(site).origin||url.search)return {error:"Use a page on the recorded business site, without query parameters."};
    const secret=process.env.SUPABASE_SECRET_KEY;
    if(!secret)return {error:"Public contact scanning needs the staging server secret."};
    const allowed=await client.rpc("reserve_contact_scan",{target,lead:id,page_origin:url.origin});
    if(allowed.error||!allowed.data)return {error:"The lead is excluded, suppressed, or temporarily rate limited."};
    let found;
    try{ found=await observePublicPage(url.href,record.data?.country??""); }
    catch{return {error:"The page could not be read safely within the crawl policy and limits."};}
    const worker=createClient<Database>(supabaseEnvironment().url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const stored=await worker.rpc("record_contact_scan",{target,lead:id,actor:user.id,source:found.source,observations:found.evidence});
    if(stored.error)return {error:"The evidence could not be saved. Refresh and try again."};
    refresh(target);
    return {success:stored.data ? `Recorded ${stored.data} observations. Address syntax does not establish deliverability.` : "No explicit business contact evidence was found on this page."};
  }catch{return {error:"Check the business page URL and your workspace access."};}
}

export async function commitImport(workspace:string,previous:ActionState,form:FormData):Promise<ActionState>{
  void previous;
  try{
    await assertOrigin();
    const target=uuidSchema.parse(workspace);
    const {client}=await requireWorkspace(target,"manage");
    if(form.get("permitted")!=="on")return {error:"Confirm you have permission to store and export this data."};
    const input=parseCsv(String(form.get("csv")??""));
    const mapping=Object.fromEntries(importFields.flatMap(field=>{
      const raw=String(form.get(field)??"");
      const col=Number(raw);
      return raw&&Number.isInteger(col)&&col>=0&&col<input.headers.length?[[field,col]]:[];
    }));
    const records=mapImport(input.rows,mapping);
    const {data,error}=await client.rpc("import_leads",{target,entries:records,permitted:true});
    if(error)return {error:"The import was rolled back. Check the mapped values and workspace permissions."};
    if(!data||typeof data!=="object"||Array.isArray(data))return {error:"Import status unavailable. Refresh before retrying."};
    refresh(target);
    return {success:data.repeated?"This exact import was already processed.":`Imported ${data.inserted ?? 0}; skipped ${data.skipped ?? 0} duplicate or excluded rows.`};
  }catch(error){return {error:error instanceof Error?error.message:"Could not read this CSV."};}
}
