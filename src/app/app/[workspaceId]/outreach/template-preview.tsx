"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import type { FormAction } from "@/components/action-form";
import { channels, renderTemplate, type DraftContent, type DraftContext, type DraftOptions } from "@/features/outreach/model";
import { channelLabels } from "./copy";

export function TemplatePreview({templates,context,options,version,action}:{
  templates:{id:string;name:string;language:string;content:DraftContent}[];
  context:DraftContext;options:DraftOptions;version:number;action:FormAction;
}){
  const [selected,setSelected]=useState("");
  const [recipient,setRecipient]=useState(options.recipient);
  const current=templates.find(item=>item.id===selected);
  let preview:DraftContent|undefined;
  let problem="";
  if(current){
    try{preview=renderTemplate(current.content,{company:context.company,service:context.service,sender:context.sender,
      recipient,case_study:context.caseStudy});}
    catch(error){problem=error instanceof Error?error.message:"Preview unavailable.";}
  }
  const selection=<>
    <label>Template<select name="template" className="ml-2 rounded border p-2" value={selected} onChange={event=>setSelected(event.target.value)}>
      <option value="">Choose a template</option>
      {templates.map(item=><option key={item.id} value={item.id}>{item.name} · {item.language}</option>)}
    </select></label>
    <label className="block">Recipient name, if known <input name="recipient" className="ml-2 rounded border p-2" maxLength={80}
      value={recipient} onChange={event=>setRecipient(event.target.value)}/></label>
  </>;
  return <div className="space-y-3">
    {preview&&current?<ActionForm action={action} label="Save preview as new version">
      {selection}
      <input type="hidden" name="version" value={version}/>
      <input type="hidden" name="language" value={current.language}/>
      <input type="hidden" name="tone" value={options.tone}/>
      <input type="hidden" name="service" value={options.service}/>
      {options.findings.map(code=><input key={code} type="hidden" name="findings" value={code}/>)}
    </ActionForm>:selection}
    {problem&&<p role="alert" className="text-red-800">{problem}</p>}
    {preview&&<dl className="space-y-2">{channels.map(key=><div key={key}><dt className="font-semibold">{channelLabels[key]}</dt>
      <dd className="whitespace-pre-wrap break-words">{preview[key]}</dd></div>)}</dl>}
  </div>;
}
