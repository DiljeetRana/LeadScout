import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseEnvironment } from "@/lib/supabase/environment";
import type { Database, Json } from "@/types/database";
import { DraftProviderError, draftInputSchema, requestDraftPlan, supportedModels, type DraftModel } from "@/features/outreach/generation";
import { geminiModel, requestGeminiDraftPlan } from "@/features/outreach/gemini";

const claimSchema = draftInputSchema.extend({
  token: z.uuid(), model: z.enum(["gpt-6-luna","gpt-5.4-mini",geminiModel]), attempt: z.number().int().positive(),
});

export function selectedDraftProvider() {
  if (process.env.OUTREACH_PROVIDER === "gemini") return "gemini";
  return "openai";
}

function draftConfiguration() {
  if (selectedDraftProvider() === "gemini") {
    const key = process.env.GEMINI_API_KEY?.trim();
    return process.env.VERCEL_ENV === "preview" && key ? {provider:"gemini" as const,model:geminiModel,key} : null;
  }
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-6-luna";
  const key = process.env.OPENAI_API_KEY?.trim();
  return key && Object.hasOwn(supportedModels, model) ? {provider:"openai" as const,model:model as DraftModel,key} : null;
}

export function configuredDraftModel() {
  return draftConfiguration()?.model ?? null;
}

export async function processOutreachDraft(workspace: string, lead: string, job: string, actor: string) {
  const config = draftConfiguration();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!config || !secret) return false;
  const db = createClient<Database>(supabaseEnvironment().url,secret,{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.any([AbortSignal.timeout(5000),...(init?.signal?[init.signal]:[])])})},
  });
  const {data,error} = await db.rpc("claim_outreach_generation_for_model",{
    target:workspace,lead,job,actor,expected_model:config.model,
  });
  if(error || !data) return false;
  const claim = claimSchema.parse(data);
  let result: Json;
  try {
    const input = {context:claim.context,options:claim.options};
    const output = config.provider === "gemini"
      ? await requestGeminiDraftPlan(input,config.key)
      : await requestDraftPlan(input,{model:config.model,key:config.key});
    result = {...output,outcome:"success"};
  } catch (error) {
    result = error instanceof DraftProviderError && error.kind==="rate_limited"
      ? {outcome:"rate_limited",retryAfter:Math.min(86400,Math.ceil(error.retryAfter))}
      : {outcome:"failed"};
  }
  const saved = await db.rpc("finish_outreach_generation",{target:workspace,job,token:claim.token,result});
  return !saved.error && saved.data;
}
