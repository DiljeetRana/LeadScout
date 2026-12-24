"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/server/session";
import { assertOrigin } from "@/server/security";
import { uuidSchema } from "@/lib/auth/validation";
import { deliveryAddress } from "@/features/delivery/resend";
import { deliveryConfiguration, deliveryDatabase, sendQueuedEmail } from "@/server/email-delivery";
import type { ActionState } from "@/components/action-form";

const operations=z.enum(["connect","pause","disconnect","test","queue","run","cancel","check","opt_in","revoke","reply"]);
const revisionSchema=z.string().regex(/^\d{1,9}$/).transform(Number).pipe(z.number().int().positive());

export async function emailAction(workspace:string, operation:z.infer<typeof operations>, _:ActionState, form:FormData):Promise<ActionState>{
  try {
    await assertOrigin();
    const target=uuidSchema.parse(workspace);
    const {client,user}=await requireWorkspace(target,"manage");
    const action=operations.parse(operation);
    const setup=deliveryConfiguration(target);
    const confirmed=form.get("confirmed")==="on";

    if(action==="connect"){
      if(!setup||!confirmed)return {error:"Confirm the sender address and check the Preview settings."};
      const {data,error}=await deliveryDatabase().rpc("configure_email_sender",{
        target,actor:user.id,address:setup.from,delivery_mode:setup.mode,cap:setup.limit,
      });
      if(error||!data)return {error:"The sender connection could not be enabled."};
    }
    if(action==="pause"||action==="disconnect"){
      const {data,error}=await client.rpc("manage_email_sender",{target,action:action==="pause"?"paused":"disconnected"});
      if(error||!data)return {error:"No sender connection is available."};
    }
    if(action==="opt_in"||action==="revoke"){
      if(!confirmed)return {error:"Confirm the permission record before saving."};
      const {error}=await client.rpc("record_email_permission",{
        target,lead:uuidSchema.parse(form.get("lead")),recipient:deliveryAddress.parse(form.get("recipient")),
        proof:z.string().trim().min(1).max(400).parse(form.get("proof")),opted_in:action==="opt_in",
      });
      if(error)return {error:"The recipient permission could not be recorded."};
    }
    if(action==="test"||action==="queue"){
      if(!setup||!confirmed)return {error:"Confirm the exact recipient and check the email configuration."};
      const recipient=deliveryAddress.parse(form.get("recipient"));
      const sendingTest=action==="test"&&setup.mode==="preview"&&recipient===setup.sink;
      const sendingApproved=action==="queue"&&setup.mode==="opt_in";
      if(!sendingTest&&!sendingApproved)return {error:"This recipient or mode is unavailable."};
      const {error}=await deliveryDatabase().rpc("queue_outbound_email",{
        target,actor:user.id,request_id:uuidSchema.parse(form.get("request")),
        recipient,from_address:setup.from,allowed_mode:setup.mode,sink:setup.sink,
        lead:sendingApproved?uuidSchema.parse(form.get("lead")):undefined,
        revision:sendingApproved?revisionSchema.parse(form.get("version")):undefined,
      });
      if(error)return {error:"Could not queue the email. Check sender status, recipient permission, suppression, and the approved version."};
    }
    if(action==="run"||action==="cancel"||action==="reply"||action==="check"){
      const item=uuidSchema.parse(form.get("message"));
      if(action==="run"){
        if(!confirmed)return {error:"Confirm this one email before starting delivery."};
        if(!await sendQueuedEmail(target,item,user.id))return {error:"Email unavailable. Check the sender, recipient, approval, and recent send limit."};
      } else {
        const rpc=action==="cancel"?"cancel_outbound_email":action==="check"?"check_outbound_email_status":"record_outbound_reply";
        const result=await client.rpc(rpc,{target,item});
        if(result.error||!result.data)return {error:"This email cannot be updated in its current state."};
      }
    }
    revalidatePath("/app/"+target+"/delivery");
    return {success:{connect:"Sender enabled.",pause:"Sender paused.",disconnect:"Sender disconnected.",test:"Test email queued.",
      queue:"Approved email queued.",run:"Delivery attempt recorded. Check the status below.",cancel:"Queued email cancelled.",check:"Delivery status refreshed.",
      opt_in:"Recipient permission recorded.",revoke:"Permission revoked and recipient suppressed.",reply:"Reply recorded."}[action]};
  } catch { return {error:"Check your workspace permissions and form values."}; }
}
