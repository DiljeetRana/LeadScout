import { parse } from "parse5";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { publicUrl, readPublicPage } from "./safe-http.ts";

const roleLocal=/^(?:info|hello|contact|sales|support|office|admin|enquiries|inquiries|reception|bookings|service|customerservice|help|team)(?:[._+-].*)?$/i;
const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;
export const roleAddress=(email:string)=>email.length<=254 && emailPattern.test(email) && !email.includes("..") && roleLocal.test(email.split("@")[0]);
export type PublicEvidence={kind:"email"|"phone"|"contact_page";value:string;method:"mailto"|"tel"|"published_text"|"contact_link"};
const blockedTags=new Set(["head","script","style","template","noscript","iframe"]);
function normalizedPhone(value:string,country:string){
  if (!/^\+?[\d\s().-]{7,35}$/.test(value)) return null;
  const number=parsePhoneNumberFromString(value,{defaultCountry:country as CountryCode,extract:false});
  return number?.isValid() ? number.number : null;
}
export function extractEvidence(html:string,source:URL,country:string){
  type Tree={nodeName:string;tagName?:string;attrs?:{name:string;value:string}[];value?:string;childNodes?:Tree[]};
  const tree=parse(html) as Tree, found=new Map<string,PublicEvidence>();
  const add=(kind:PublicEvidence["kind"],value:string,method:PublicEvidence["method"])=>{
    if(found.size<20&&!found.has(kind+":"+value))found.set(kind+":"+value,{kind,value,method});
  };
  const blocks=[tree]; let nodes=0,textLength=0;
  while(blocks.length&&nodes++<15000){
    const node=blocks.pop()!;
    if(blockedTags.has(node.tagName??"")||node.attrs?.some(a=>a.name==="hidden"||(a.name==="aria-hidden"&&a.value==="true")))continue;
    if(node.tagName==="a"){
      const href=node.attrs?.find(attr=>attr.name==="href")?.value??"";
      try{
        if(/^mailto:/i.test(href)){
          const email=decodeURIComponent(href.slice(7).split("?")[0]).trim().toLowerCase();
          if(roleAddress(email))add("email",email,"mailto");
        } else if(/^tel:/i.test(href)){
          const phone=normalizedPhone(decodeURIComponent(href.slice(4)),country);
          if(phone)add("phone",phone,"tel");
        } else if(href && /(?:^|[\/_-])(?:contact(?:-us)?|get-in-touch)(?:[\/_?.#-]|$)/i.test(href)){
          const page=publicUrl(new URL(href,source));
          if(page.origin===source.origin&&!page.search&&page.href!==source.href)add("contact_page",page.href,"contact_link");
        }
      }catch{ /* Malformed links have no evidence value. */ }
    }
    if(node.nodeName==="#text"&&node.value&&textLength<60000){
      textLength+=node.value.length;
      for(const value of node.value.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)??[]){
        if(roleAddress(value))add("email",value.toLowerCase(),"published_text");
      }
    }
    for(const child of [...(node.childNodes??[])].reverse())blocks.push(child);
  }
  return [...found.values()];
}

export function robotsPolicy(body:string){
  const groups:{agents:string[];rules:{allow:boolean;path:string}[];delay:boolean}[]=[];
  let group=groups[0];
  for(const line of body.split(/\r?\n/)){
    const [directive,...rest]=line.split("#")[0].split(":");
    const field=directive.trim().toLowerCase(),value=rest.join(":").trim();
    if(field==="user-agent"&&value){
      if(!group||group.rules.length||group.delay){group={agents:[],rules:[],delay:false};groups.push(group);}
      group.agents.push(value.toLowerCase());
    } else if(group&&["allow","disallow"].includes(field)&&value.startsWith("/"))group.rules.push({allow:field==="allow",path:value});
    else if(group&&field==="crawl-delay"&&Number(value)>0)group.delay=true;
  }
  const specific=groups.filter(value=>value.agents.includes("leadscout"));
  const selected=specific.length?specific:groups.filter(value=>value.agents.includes("*"));
  return (url:URL)=>{
    if(selected.some(value=>value.delay))return false;
    const path=url.pathname+url.search;
    const canonical=(input:string)=>input.replace(/%[0-9a-f]{2}/gi,part=>{
      const letter=String.fromCharCode(parseInt(part.slice(1),16));
      return /[A-Za-z0-9._~-]/.test(letter)?letter:part.toUpperCase();
    });
    const matches=selected.flatMap(value=>value.rules).filter(rule=>{
      const target=canonical(rule.path);
      if(target.length>512)return false;
      const end=target.endsWith("$");
      const parts=(end?target.slice(0,-1):target).split("*");
      const pathname=canonical(path);
      if(parts.length===1)return end?pathname===parts[0]:pathname.startsWith(parts[0]);
      if(!pathname.startsWith(parts[0]))return false;
      const tail=end?(parts.pop()??""):"";
      if(end&&!pathname.endsWith(tail))return false;
      const limit=pathname.length-tail.length;
      let position=parts[0].length;
      for(const part of parts.slice(1)){
        const next=pathname.indexOf(part,position);
        if(next<0||next+part.length>limit)return false;
        position=next+part.length;
      }
      return position<=limit;
    }).sort((a,b)=>b.path.length-a.path.length||Number(b.allow)-Number(a.allow));
    return matches[0]?.allow??true;
  };
}

export async function observePublicPage(page:string,country:string,signal=AbortSignal.timeout(7500)){
  const target=publicUrl(page);
  const robots=await readPublicPage(new URL("/robots.txt",target),{signal,limit:512000,types:["text/plain"]});
  if(![200,404,410].includes(robots.status))throw new Error("Crawl policy could not be checked");
  const allowed=robotsPolicy(robots.body);
  const response=await readPublicPage(target,{signal,limit:350000,types:["text/html","application/xhtml+xml"],allowed:(url)=>!url.search&&allowed(url)});
  if(response.status!==200)throw new Error("Public page unavailable");
  return { source:response.url.href,evidence:extractEvidence(response.body,response.url,country) };
}
