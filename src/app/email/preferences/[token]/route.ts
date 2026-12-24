import { boundedBody, verifyPreference } from "@/features/delivery/resend";
import { deliveryDatabase } from "@/server/email-delivery";

export const runtime="nodejs";
const privacy={"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex",
  "Content-Security-Policy":"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};

function page(body:string,status=200) {
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences</title><main><h1>Email preferences</h1>'+body+'</main></html>',
    {status,headers:{...privacy,"Content-Type":"text/html; charset=utf-8"}});
}

function token(value:string) {
  const secret=process.env.EMAIL_PREFERENCE_SECRET?.trim();
  return secret&&secret.length>=32&&value.length<=90 ? verifyPreference(value,secret) : null;
}

type Context={params:Promise<{token:string}>};

export async function GET(_request:Request,{params}:Context) {
  if(!token((await params).token))return page("<p>This preference link is unavailable.</p>",404);
  return page('<p>Confirm that you would like to stop email from this sender.</p><form method="post"><button name="List-Unsubscribe" value="One-Click">Unsubscribe</button></form>');
}

export async function POST(request:Request,{params}:Context) {
  const preference=token((await params).token);
  if(!preference)return page("<p>This preference link is unavailable.</p>",404);
  try {
    const data=new URLSearchParams(await boundedBody(request,256));
    if(data.get("List-Unsubscribe")!=="One-Click")return page("<p>Confirm the unsubscribe request.</p>",400);
    const result=await deliveryDatabase().rpc("unsubscribe_outbound_email",{preference});
    if(result.error)return page("<p>Unable to save your preferences. Please try again.</p>",503);
    return page("<p>If this link still identifies a valid email address, that address has been unsubscribed.</p>");
  } catch { return page("<p>Unable to save your preferences. Please try again.</p>",503); }
}
