import { publicUrl } from "../contacts/safe-http.ts";
import type { AuditObservation } from "./types.ts";
export type Device = "mobile" | "desktop";
const endpoint="https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const provider="Google PageSpeed Insights";
type ObjectValue=Record<string,unknown>;
const object=(value:unknown):ObjectValue=>value&&typeof value==="object"&&!Array.isArray(value)?value as ObjectValue:{};
const number=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;

export function summarizePageSpeed(result:unknown,device:Device):AuditObservation{
  const value=object(result);
  const lighthouse=object(value.lighthouseResult);
  const lab=object(lighthouse.audits);
  const field=object(object(value.loadingExperience).metrics);
  const score=number(object(object(lighthouse.categories).performance).score);
  const facts:AuditObservation["facts"]={
    provider,device,
    labScore:score!==null&&score<=1?Math.round(score*100):null,
    labLcpMs:number(object(lab["largest-contentful-paint"]).numericValue),
    labCls:number(object(lab["cumulative-layout-shift"]).numericValue),
    labTotalBlockingTimeMs:number(object(lab["total-blocking-time"]).numericValue),
    fieldSource:"CrUX page-level",
    fieldLcpP75Ms:number(object(field.LARGEST_CONTENTFUL_PAINT_MS).percentile),
    fieldInpP75Ms:number(object(field.INTERACTION_TO_NEXT_PAINT).percentile),
    fieldClsP75:null,
    reportTime:typeof lighthouse.fetchTime==="string"&&Number.isFinite(Date.parse(lighthouse.fetchTime))?lighthouse.fetchTime:null,
    lighthouseVersion:typeof lighthouse.lighthouseVersion==="string"?lighthouse.lighthouseVersion.slice(0,32):null,
  };
  const cls=number(object(field.CUMULATIVE_LAYOUT_SHIFT_SCORE).percentile);
  facts.fieldClsP75=cls===null?null:cls/100;
  const hasLab=facts.labScore!==null&&!lighthouse.runtimeError;
  const hasField=[facts.fieldLcpP75Ms,facts.fieldInpP75Ms,facts.fieldClsP75].some(x=>x!==null);
  if(!hasLab){facts.labScore=null;facts.labLcpMs=null;facts.labCls=null;facts.labTotalBlockingTimeMs=null;}
  return {
    state:hasLab?(hasField?"observed":"partial"):hasField?"partial":"inconclusive",
    summary:hasLab?(hasField?"Lab measurements and available page-level field metrics.":"Lab measurements only. Page-level field data was unavailable."):
      hasField?"Field metrics available. The lab run could not be verified.":"PageSpeed did not return usable performance measurements.",
    facts,findings:[],
  };
}
export class PageSpeedQuota extends Error {}

export async function pageSpeed(page:string,device:Device,key:string|undefined,request:typeof fetch=fetch):Promise<AuditObservation>{
  if(!key)return {state:"unavailable",summary:"PageSpeed Insights is unconfigured for this environment.",facts:{provider,device},findings:[]};
  const destination=publicUrl(page);
  if(destination.search)throw new Error("PageSpeed target must not include query parameters");
  const url=new URL(endpoint);
  url.search=new URLSearchParams({url:destination.href,strategy:device,category:"performance",key}).toString();
  const response=await request(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000),headers:{Accept:"application/json"}});
  if(response.status===429 || response.status===403){
    await response.body?.cancel();
    throw new PageSpeedQuota("PageSpeed quota or key access");
  }
  if(!response.ok || !response.body || !response.headers.get("content-type")?.includes("application/json")){
    await response.body?.cancel();
    return {state:"inconclusive",summary:"PageSpeed Insights returned an unsuccessful or unsupported response.",facts:{provider,device,httpStatus:response.status},findings:[]};
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let total=0,json="";
  try{
    for(;;){
      const chunk=await reader.read();
      if(chunk.done)break;
      total+=chunk.value.byteLength;
      if(total>4_000_000){await reader.cancel();throw new Error("PageSpeed response is too large");}
      json+=decoder.decode(chunk.value,{stream:true});
    }
    return summarizePageSpeed(JSON.parse(json+decoder.decode()),device);
  }finally{reader.releaseLock();}
}
