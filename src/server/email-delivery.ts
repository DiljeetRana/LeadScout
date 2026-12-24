import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database";
import { supabaseEnvironment } from "@/lib/supabase/environment";
import { trustedOrigin } from "@/lib/auth/validation";
import { deliveryAddress, issuePreference, resendAdapter } from "@/features/delivery/resend";

export function deliveryDatabase() {
  const secret=process.env.SUPABASE_SECRET_KEY;
  if(!secret) throw new Error("Database worker unavailable");
  return createClient<Database>(supabaseEnvironment().url,secret,{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.any([AbortSignal.timeout(5000),...(init?.signal?[init.signal]:[])])})},
  });
}

export function deliveryConfiguration(workspace: string) {
  const mode=process.env.EMAIL_DELIVERY_MODE;
  const from=deliveryAddress.safeParse(process.env.RESEND_FROM_EMAIL);
  const sink=deliveryAddress.safeParse(process.env.EMAIL_PREVIEW_SINK);
  const apiKey=process.env.RESEND_API_KEY?.trim();
  const preferenceKey=process.env.EMAIL_PREFERENCE_SECRET?.trim();
  if(process.env.EMAIL_PILOT_WORKSPACE_ID!==workspace || !from.success || !apiKey || !process.env.SUPABASE_SECRET_KEY
    || !process.env.RESEND_WEBHOOK_SECRET?.trim().startsWith("whsec_")) return null;
  if(mode==="preview" && process.env.VERCEL_ENV==="preview" && sink.success)
    return {mode:"preview" as const,from:from.data,sink:sink.data,apiKey,limit:5};
  if(mode==="opt_in" && process.env.VERCEL_ENV==="production" && preferenceKey && preferenceKey.length>=32)
    return {mode:"opt_in" as const,from:from.data,sink:"",apiKey,limit:25,preferenceKey};
  return null;
}

const leaseSchema=z.object({
  token:z.uuid(),id:z.uuid(),kind:z.enum(["test","approved"]),recipient:deliveryAddress,from:deliveryAddress,
  subject:z.string(),body:z.string(),unsubscribe:z.uuid(),
});

export async function sendQueuedEmail(workspace: string, id: string, actor: string) {
  const setup=deliveryConfiguration(workspace);
  if(!setup) return false;
  const origin=setup.mode==="opt_in" ? trustedOrigin(process.env.NEXT_PUBLIC_APP_URL) : null;
  if(setup.mode==="opt_in"&&!origin?.startsWith("https://"))return false;
  const db=deliveryDatabase();
  const {data,error}=await db.rpc("claim_outbound_email",{target:workspace,item:id,actor,from_address:setup.from,allowed_mode:setup.mode,sink:setup.sink});
  if(error||!data)return false;
  const lease=leaseSchema.parse(data);
  const unsubscribeUrl=setup.mode==="opt_in" ? origin+"/email/preferences/"+issuePreference(lease.unsubscribe,setup.preferenceKey) : undefined;
  const result=await resendAdapter(setup.apiKey).send({...lease,unsubscribeUrl});
  const update=await db.rpc("finish_outbound_email",{
    target:workspace,item:id,fence:lease.token,outcome:result.state,
    receipt:result.state==="accepted"?result.receipt:undefined,
  });
  return !update.error&&update.data;
}
