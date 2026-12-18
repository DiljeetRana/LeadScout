"use client";

import {useState} from "react";
import {ActionForm} from "@/components/action-form";
import {importFields,parseCsv} from "@/features/contacts/csv";
import {commitImport} from "./actions";

export function ImportLeads({workspace}:{workspace:string}){
  const [source,setSource]=useState("");
  const [problem,setProblem]=useState("");
  let parsed:ReturnType<typeof parseCsv>|null=null;
  if(source){try{parsed=parseCsv(source);}catch{}}
  return <details className="space-y-3">
    <summary className="cursor-pointer font-semibold text-emerald-800">Import workspace CSV</summary>
    <p className="text-sm">Up to 100 business rows and 100 KB. Preview and map columns before importing. This import accepts business records without contact data.</p>
    <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={async event=>{
      setSource("");setProblem("");
      const file=event.currentTarget.files?.[0];
      if(!file)return;
      if(file.size>100000){setProblem("Choose a CSV file 100 KB or smaller.");return;}
      try{const candidate=await file.text();parseCsv(candidate);setSource(candidate);}
      catch(error){setProblem(error instanceof Error?error.message:"Could not read CSV.");}
    }} />
    {problem&&<p role="alert" className="text-red-800">{problem}</p>}
    {parsed&&<>
      <p>{parsed.rows.length} rows. Preview shows up to three.</p>
      <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead><tr>{parsed.headers.map(h=><th className="px-2 text-left" key={h}>{h}</th>)}</tr></thead><tbody>
        {parsed.rows.slice(0,3).map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j} className="px-2">{cell}</td>)}</tr>)}
      </tbody></table></div>
      <ActionForm action={commitImport.bind(null,workspace)} label="Confirm import">
        <input type="hidden" name="csv" value={source}/>
        <div className="grid gap-3 sm:grid-cols-3">{importFields.map(field=>{
          const found=parsed.headers.findIndex(header=>header.toLowerCase()===field);
          return <label key={field} className="capitalize">{field}<select className="ml-2 rounded border px-2 py-1" name={field} defaultValue={found<0?"":found} required={field==="name"}>
            <option value="">Skip</option>{parsed.headers.map((header,index)=><option value={index} key={header}>{header}</option>)}
          </select></label>;
        })}</div>
        <label className="flex gap-2"><input name="permitted" type="checkbox" required/>I have permission to store and export these business records.</label>
      </ActionForm>
    </>}
  </details>;
}
