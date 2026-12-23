"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { configuredDraftModel, processOutreachDraft } from "@/server/outreach-worker";
import { uuidSchema } from "@/lib/auth/validation";
import type { ActionState } from "@/components/action-form";
import { channels, contentSchema, contextSchema, languages, optionsSchema, renderTemplate, safeDraftField } from "@/features/outreach/model";
import { templateVariables } from "@/features/outreach/generation";

const integer = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative());
const parseBody = (form: FormData) => contentSchema.parse(Object.fromEntries(channels.map(key=>[key,form.get(key)])));
const parseOptions = (form: FormData) => optionsSchema.parse({language:form.get("language"),tone:form.get("tone"),service:form.get("service"),
  recipient:form.get("recipient"),findings:form.getAll("findings")});

export async function updateOutreach(workspace: string, id: string, operation: "manual" | "template" | "create_template" | "approve" | "restore" | "queue" | "run" | "cancel" | "permission", _: ActionState, form: FormData): Promise<ActionState> {
  try {
    await assertOrigin();
    const target = uuidSchema.parse(workspace), lead = uuidSchema.parse(id);
    const {client,user,role} = await requireWorkspace(target);
    if(role==="viewer") return {error:"Your role allows viewing drafts only."};
    if(operation==="run" || operation==="cancel"){
      const job = uuidSchema.parse(form.get("job"));
      if(operation==="run"){
        if(!configuredDraftModel())return {error:"The configured AI provider is unavailable in this environment."};
        if(!await processOutreachDraft(target,lead,job,user.id))return {error:"The job is unavailable. Refresh to check its status, retry time, or workspace limits."};
      }else{
        const {error,data} = await client.rpc("cancel_outreach_generation",{target,lead,job});
        if(error || !data)return {error:"This request can no longer be cancelled."};
      }
    }else if(operation==="permission"){
      const {error} = await client.rpc("set_outreach_data_permission",{target,lead,permitted:form.get("permitted")==="on"});
      if(error)return {error:"An owner or admin can update permission for customer-owned imports."};
    }else if(operation==="create_template"){
      const name=z.string().trim().min(1).max(80).parse(form.get("template_name"));
      const language=z.enum(languages).parse(form.get("language"));
      const {error}=await client.rpc("save_outreach_template",{target,template_name:name,template_language:language,template_content:parseBody(form)});
      if(error)return {error:"Use a unique template name and plain text variables."};
    }else{
      const expected = integer.parse(form.get("version"));
      if(operation==="queue"){
        const model = configuredDraftModel();
        if(!model)return {error:"The configured AI provider needs an available API key and supported model."};
        const {error}=await client.rpc("queue_outreach_generation",{target,lead,expected,request_id:uuidSchema.parse(form.get("request")),model,options:parseOptions(form)});
        if(error)return {error:"Could not queue generation. Refresh the draft and confirm your service and evidence selections."};
      }else if(operation==="approve" || operation==="restore"){
        const candidate=integer.parse(form.get("candidate"));
        const {error}=await client.rpc("write_outreach_draft",{target,lead,expected,candidate,operation,body:{},options:{}});
        if(error)return {error:"This version or its source evidence changed. Refresh, then save a current version for review."};
      }else{
        const options = parseOptions(form);
        let body: ReturnType<typeof parseBody>;
        const source = await client.rpc("outreach_page_context",{target,lead,service_name:options.service});
        const context = contextSchema.parse(source.data);
        if(operation==="template"){
          const template=uuidSchema.parse(form.get("template"));
          const selected=await client.from("outreach_templates").select("language,content").eq("workspace_id",target).eq("id",template).single();
          if(selected.error || selected.data.language!==options.language)return {error:"Choose a template in your selected language."};
          try {body=renderTemplate(contentSchema.parse(selected.data.content),templateVariables({context,options}));}
          catch(error){ return {error:error instanceof Error ? error.message : "Template could not be evaluated."}; }
        }else body=parseBody(form);
        if(!channels.every(key=>safeDraftField(body[key])))return {error:"Use plain text without links, email addresses, or unresolved template variables."};
        const {error}=await client.rpc("write_outreach_draft",{target,lead,expected,operation,body,options});
        if(error)return {error:"Your draft or its source changed. Refresh before saving another version."};
      }
    }
    revalidatePath("/app/"+target+"/outreach");
    return {success:{manual:"Draft version saved.",template:"Template draft saved.",create_template:"Workspace template saved.",
      approve:"Version approved for review.",restore:"Version restored as a new draft.",queue:"Generation queued.",run:"Request processed. See generation status below.",
      cancel:"Generation cancelled.",permission:"Draft source permission updated."}[operation]};
  }catch{
    return {error:"Check your workspace access and fill the required draft fields."};
  }
}
