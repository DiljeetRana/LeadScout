import { parse } from "parse5";
import { robotsPolicy } from "../contacts/evidence.ts";
import { publicUrl, readPublicPage } from "../contacts/safe-http.ts";
import type { AuditObservation, Finding } from "./types.ts";

type ElementNode = { tagName?: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: ElementNode[] };
const hidden = new Set(["script","style","template","noscript","iframe"]);
const attribute = (node:ElementNode, key:string) => node.attrs?.find(x => x.name===key)?.value;
function text(node:ElementNode,limit=600) {
  let result="";
  const remaining=[node];
  for(let index=0;remaining.length&&result.length<limit&&index<500;index++){
    const current=remaining.pop()!;
    if(current.tagName&&hidden.has(current.tagName))continue;
    if(current.value)result+=current.value;
    remaining.push(...[...(current.childNodes??[])].reverse());
  }
  return result.replace(/\s+/g," ").trim().slice(0,limit);
}

export function inspectHtml(html:string,url:URL,headers:Record<string,string>={}) {
  const elements:ElementNode[]=[];
  const remaining=[parse(html) as ElementNode];
  let nodes=0;
  while(remaining.length&&nodes++<20000){
    const current=remaining.pop()!;
    if(current.tagName && (hidden.has(current.tagName)||attribute(current,"hidden")!==undefined)) continue;
    if(current.tagName)elements.push(current);
    remaining.push(...[...(current.childNodes??[])].reverse());
  }
  const complete=remaining.length===0;
  const select=(name:string)=>elements.filter(element=>element.tagName===name);
  const meta=(name:string)=>attribute(select("meta").find(element=>attribute(element,"name")?.toLowerCase()===name)??{},"content")?.trim()??"";
  const title=select("title").map(el=>text(el)).find(Boolean)??"";
  const description=meta("description");
  const viewport=meta("viewport");
  const robots=[meta("robots"),headers["x-robots-tag"]??""].join(" ");
  const canonical=select("link").find(el=>attribute(el,"rel")?.toLowerCase().split(/\s+/).includes("canonical"));
  const canonicalHref=attribute(canonical??{},"href")??"";
  const h1=select("h1").length;
  const headings=elements.filter(e=>/^h[1-6]$/.test(e.tagName??"")).map(e=>Number(e.tagName!.slice(1)));
  const headingSkip=headings.some((level,index)=>index>0&&level>headings[index-1]+1);
  const images=select("img");
  const missingAlt=images.filter(el=>attribute(el,"alt")===undefined).length;
  const anchors=select("a");
  const calls=anchors.some(el=>/\b(contact|quote|book|request|schedule|get in touch)\b/i.test(text(el,150)))||
    select("button").some(el=>/\b(contact|quote|book|request|schedule)\b/i.test(text(el,150)));
  const contact=anchors.some(el=>/^(?:mailto:|tel:)|(?:^|\/)contact(?:[/.#?-]|$)/i.test(attribute(el,"href")??""));
  const findings:Finding[]=[];
  const add=(code:string,severity:Finding["severity"],observed:string,fix:string,service:string,confidence:Finding["confidence"]="observed")=>
    findings.push({code,severity,observed,fix,service,confidence,url:url.href});
  if(complete){
    if(!title) add("title_missing","medium","No nonempty title element was found in the fetched HTML.","Add a descriptive page title.","SEO");
    else if(title.length>60) add("title_length","info",`Title length was ${title.length} characters.`,"Review the title for clarity and search display.","SEO","heuristic");
    if(!description) add("description_missing","low","No nonempty meta description was found.","Add a concise description for this page.","SEO");
    if(!h1||headingSkip) add("headings_review","low",`${h1} H1 elements; heading-level jump ${headingSkip?"observed":"not observed"}.`,"Review the page heading hierarchy.","Accessibility","heuristic");
    if(missingAlt) add("alt_missing","medium",`${missingAlt} of ${images.length} images lacked an alt attribute.`,"Add meaningful text alternatives where appropriate; decorative images may use empty alt text.","Accessibility");
    if(!viewport) add("viewport_missing","medium","No nonempty viewport declaration was found in HTML.","Add or review viewport settings, then test the rendered page on a mobile device.","Web development");
    if(!calls&&!contact) add("contact_review","info","The sample contained no recognized contact link or common call-to-action label.","Review the rendered page with a person to see whether its next step is clear.","Conversion","heuristic");
  }
  if(/(?:^|[\s,:])noindex(?:$|[\s,;])|(?:^|[\s,:])none(?:$|[\s,;])/i.test(robots)) add("noindex","medium","A noindex or none directive was present in robots metadata or an HTTP header.","Confirm whether excluding this page from indexes is intentional.","SEO");
  const links=new Set<string>();
  for(const anchor of anchors){
    const href=attribute(anchor,"href");
    if(!href||href.startsWith("#"))continue;
    try{
      const destination=publicUrl(new URL(href,url));
      if(destination.origin===url.origin&&!destination.search&&destination.href!==url.href&&destination.href.length<=500){
        links.add(destination.href);
        if(links.size>=4)break;
      }
    }catch{ /* External or unsupported links are outside the sample. */ }
  }
  return { facts:{htmlComplete:complete,titleLength:title.length,descriptionLength:description.length,h1Count:h1,images:images.length,missingAlt,viewportDeclared:!!viewport,canonicalDeclared:!!canonicalHref,contactLinkObserved:contact,ctaHintObserved:calls},findings,links:[...links] };
}

export async function technicalAudit(input:string,signal=AbortSignal.timeout(9500),read=readPublicPage):Promise<AuditObservation>{
  const page=publicUrl(input);
  const facts:AuditObservation["facts"]={requestedProtocol:page.protocol,requestedDomain:page.hostname,renderedLayout:"not checked"};
  try{
    const robots=await read(new URL("/robots.txt",page),{signal,limit:512000,types:["text/plain"]});
    facts.robotsStatus=robots.status;
    facts.sitemapDeclared=robots.status===200&&/^sitemap:\s*https?:\/\//im.test(robots.body);
    if(![200,404,410].includes(robots.status)) return {state:"inconclusive",summary:"The crawl policy could not be confirmed.",facts,findings:[]};
    const robotsAllows=robotsPolicy(robots.body);
    const allowed=(url:URL)=>!url.search&&robotsAllows(url);
    if(!allowed(page))return {state:"inconclusive",summary:"The page is excluded by the crawler policy.",facts,findings:[]};
    const observed=await read(page,{signal,limit:350000,types:["text/html","application/xhtml+xml"],allowed,stopOnBlockedRedirect:true});
    facts.httpStatus=observed.status;
    facts.finalUrl=observed.url.href;
    facts.redirectCount=observed.redirectCount;
    facts.blockedRedirect=observed.blockedRedirect??null;
    facts.tlsValidated=observed.url.protocol==="https:";
    if(observed.status!==200||observed.blockedRedirect) return {state:"inconclusive",summary:"A page response or redirect was observed, but HTML findings were unavailable.",facts,findings:[]};
    const scan=inspectHtml(observed.body,observed.url,observed.headers);
    Object.assign(facts,scan.facts);
    if(observed.url.protocol==="http:"){
      scan.findings.push({code:"unencrypted_transport",severity:"high",confidence:"observed",url:observed.url.href,observed:"The audited HTML was served over HTTP.",fix:"Serve the site over HTTPS and redirect HTTP traffic when appropriate.",service:"Web development"});
    }
    let checked=0,skipped=0;
    for(const link of scan.links){
      if(!allowed(new URL(link))){skipped++;continue;}
      try{
        const probe=await read(link,{signal,limit:0,types:[],allowed,headersOnly:true,stopOnBlockedRedirect:true});
        if(probe.blockedRedirect){skipped++;continue;}
        checked++;
        if(probe.status===404||probe.status===410)scan.findings.push({
          code:"broken_link_"+checked,severity:"medium",confidence:"observed",url:link,observed:`A same-origin sample link returned HTTP ${probe.status}.`,fix:"Update or remove the link, or restore the destination.",service:"Web development"
        });
        else if(probe.status>=400)skipped++;
      }catch{skipped++;}
    }
    if (!signal.aborted) {
      const alternate=new URL(page);
      alternate.protocol=page.protocol==="https:"?"http:":"https:";
      try{
        const probe=await read(alternate,{signal,limit:0,types:[],allowed:(url)=>url.href===alternate.href,headersOnly:true,stopOnBlockedRedirect:true});
        facts.alternateProtocol=alternate.protocol;
        facts.alternateHttpStatus=probe.status;
        facts.alternateRedirectTarget=probe.blockedRedirect??null;
      }catch{facts.alternateHttpStatus=null;}
    }
    facts.sampleLinksChecked=checked;
    facts.sampleLinksInconclusive=skipped;
    return {state:skipped||!scan.facts.htmlComplete?"partial":"observed",summary:"HTML and HTTP observations from a bounded sample.",facts,findings:scan.findings};
  }catch{
    return {state:"inconclusive",summary:"The site could not be fetched safely within the audit limits.",facts,findings:[]};
  }
}
