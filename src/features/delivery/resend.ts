import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const deliveryAddress = z.string().trim().toLowerCase().max(254).email();

export type Mail = {
  id: string; from: string; recipient: string; subject: string; body: string; unsubscribeUrl?: string;
};
export type SendResult = {state:"accepted";receipt:string}|{state:"failed"|"unknown"};
export interface EmailAdapter {
  send(mail: Mail): Promise<SendResult>;
}

export function resendAdapter(key: string, request = fetch): EmailAdapter {
  return {
    async send(mail) {
      try {
        const response = await request("https://api.resend.com/emails", {
          method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(8000),
          headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"leadscout/"+mail.id},
          body:JSON.stringify({
            from:mail.from,to:[mail.recipient],subject:mail.subject,
            text:mail.body+(mail.unsubscribeUrl?"\n\nUnsubscribe: "+mail.unsubscribeUrl:""),
            tags:[{name:"leadscout_message",value:mail.id}],
            ...(mail.unsubscribeUrl ? {headers:{"List-Unsubscribe":"<"+mail.unsubscribeUrl+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}} : {}),
          }),
        });
        if (!response.ok) {
          await response.body?.cancel();
          return {state:[400,401,403,404,422].includes(response.status) ? "failed" : "unknown"};
        }
        const raw = await boundedBody(response,8192);
        const result = z.object({id:z.uuid()}).safeParse(JSON.parse(raw));
        return result.success ? {state:"accepted",receipt:result.data.id} : {state:"unknown"};
      } catch {
        // A timeout or ambiguous response may follow provider acceptance.
        return {state:"unknown"};
      }
    },
  };
}

export async function boundedBody(source: Request | Response, max: number) {
  if (!source.body) return "";
  const reader = source.body.getReader();
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let bytes=0,text="";
  try {
    for (;;) {
      const next=await reader.read();
      if(next.done) break;
      bytes+=next.value.byteLength;
      if(bytes>max) throw new Error("Body limit exceeded");
      text+=decoder.decode(next.value,{stream:true});
    }
    return text+decoder.decode();
  } catch(error) {
    await reader.cancel().catch(()=>{});
    throw error;
  }
}

function matches(actual: Buffer, expected: Buffer) {
  return actual.length===expected.length && timingSafeEqual(actual,expected);
}
const hookEvent = z.object({
  type:z.string(),created_at:z.iso.datetime({offset:true}),
  data:z.object({
    email_id:z.uuid(),from:z.string().max(320),to:z.tuple([z.string().max(254)]),
    tags:z.record(z.string(),z.string()).optional(),
  }),
});

const statuses = {
  "email.sent":"accepted", "email.delivered":"delivered", "email.failed":"failed",
  "email.bounced":"bounced", "email.complained":"complained", "email.suppressed":"suppressed",
} as const;

export function verifyResendEvent(raw: string, headers: Headers, secret: string, now = Date.now()) {
  const id=headers.get("svix-id")??"", timestamp=headers.get("svix-timestamp")??"", signature=headers.get("svix-signature")??"";
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id)||!/^\d{1,12}$/.test(timestamp)||Math.abs(now-Number(timestamp)*1000)>300000
    || !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)||signature.length>2048) throw new Error("Invalid webhook");
  const signingKey=Buffer.from(secret.slice(6),"base64");
  if(signingKey.length<16) throw new Error("Invalid webhook");
  const mac=createHmac("sha256",signingKey).update(id+"."+timestamp+"."+raw).digest();
  if(!signature.split(/\s+/).some(entry=>/^v1,[A-Za-z0-9+/]+={0,2}$/.test(entry)&&matches(Buffer.from(entry.slice(3),"base64"),mac)))
    throw new Error("Invalid webhook");
  const value:unknown=JSON.parse(raw);
  const eventType=z.object({type:z.string()}).parse(value).type;
  if(!Object.hasOwn(statuses,eventType)) return null;
  const event=hookEvent.parse(value);
  const from=event.data.from.match(/<([^<>]+)>$/)?.[1]??event.data.from;
  const tag=event.data.tags?.leadscout_message;
  return { event_key:id, message:tag===undefined ? null : z.uuid().parse(tag),receipt:event.data.email_id,
    delivered_to:deliveryAddress.parse(event.data.to[0]),sent_from:deliveryAddress.parse(from),
    outcome:statuses[eventType as keyof typeof statuses],event_time:event.created_at };
}

export function issuePreference(id: string, key: string) {
  return id+"."+createHmac("sha256",key).update("leadscout-email-preferences:"+id).digest("base64url");
}

export function verifyPreference(value: string, key: string) {
  const [id,mac,...rest]=value.split(".");
  if(rest.length||!z.uuid().safeParse(id).success||!/^[A-Za-z0-9_-]{43}$/.test(mac??""))return null;
  const expected=issuePreference(id,key).split(".")[1];
  return matches(Buffer.from(mac),Buffer.from(expected)) ? id : null;
}
