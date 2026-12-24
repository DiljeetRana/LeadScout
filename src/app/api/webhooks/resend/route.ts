import { boundedBody, verifyResendEvent } from "@/features/delivery/resend";
import { deliveryDatabase } from "@/server/email-delivery";

export const runtime="nodejs";
export const maxDuration=15;

export async function POST(request: Request) {
  const secret=process.env.RESEND_WEBHOOK_SECRET?.trim();
  if(!secret)return new Response(null,{status:503});
  let event;
  try { event=verifyResendEvent(await boundedBody(request,64_000),request.headers,secret); }
  catch { return new Response(null,{status:400}); }
  if(!event)return new Response(null,{status:204});
  try {
    const {error}=await deliveryDatabase().rpc("record_outbound_provider_event",{...event,message:event.message ?? undefined});
    return new Response(null,{status:error?503:204});
  } catch { return new Response(null,{status:503}); }
}
