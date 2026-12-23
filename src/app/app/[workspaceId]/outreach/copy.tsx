"use client";

import { useState } from "react";
import { channels, type DraftContent } from "@/features/outreach/model";

export const channelLabels = {subject:"Email subject",email:"Email body",followup:"Follow-up",whatsapp:"WhatsApp draft",call:"Cold-call script"};

export function CopyDraft({body}: {body:DraftContent}){
  const [status,setStatus]=useState("");
  return <div className="space-y-1">
    <div className="flex flex-wrap gap-2">{channels.map(key=><button key={key} type="button" className="rounded border px-2 py-1 text-sm"
      onClick={async()=>{try{await navigator.clipboard.writeText(body[key]);setStatus(channelLabels[key]+" copied.");}catch{setStatus("Clipboard unavailable. Select the draft text to copy it.");}}}>
      Copy {channelLabels[key].toLowerCase()}</button>)}</div>
    <p className="text-sm" aria-live="polite">{status}</p>
  </div>;
}
