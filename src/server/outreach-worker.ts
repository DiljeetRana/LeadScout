import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseEnvironment } from "@/lib/supabase/environment";
import type { Database, Json } from "@/types/database";
import { DraftProviderError, draftInputSchema, requestDraftPlan, supportedModels, type DraftModel } from "@/features/outreach/generation";

const claimSchema = draftInputSchema.extend({
  token: z.uuid(), model: z.enum(["gpt-6-luna","gpt-5.4-mini"]), attempt: z.number().int().positive(),
});

export function configuredDraftModel(): DraftModel | null {
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-6-luna";
  return process.env.OPENAI_API_KEY?.trim() && Object.hasOwn(supportedModels, model) ? model as DraftModel : null;
}

export async function processOutreachDraft(workspace: string, lead: string, job: string, actor: string) {
  const model = configuredDraftModel();
  const key = process.env.OPENAI_API_KEY?.trim();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!model || !key || !secret) return false;
  const db = createClient<Database>(supabaseEnvironment().url,secret,{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.any([AbortSignal.timeout(5000),...(init?.signal?[init.signal]:[])])})},
  });
  const {data,error} = await db.rpc("claim_outreach_generation",{target:workspace,lead,job,actor});
  if(error || !data) return false;
  const claim = claimSchema.parse(data);
  let result: Json;
  try {
    const output = await requestDraftPlan({context:claim.context,options:claim.options},{model:claim.model,key});
    result = {...output,outcome:"success"};
  } catch (error) {
    result = error instanceof DraftProviderError && error.kind==="rate_limited"
      ? {outcome:"rate_limited",retryAfter:Math.min(86400,Math.ceil(error.retryAfter))}
      : {outcome:"failed"};
  }
  const saved = await db.rpc("finish_outreach_generation",{target:workspace,job,token:claim.token,result});
  return !saved.error && saved.data;
}
