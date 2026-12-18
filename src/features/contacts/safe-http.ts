import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { request as http } from "node:http";
import { request as https } from "node:https";

const blocked4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],
  ["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],
  ["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",3],
] as const) blocked4.addSubnet(address,bits,"ipv4");
const global6 = new BlockList();
global6.addSubnet("2000::",3,"ipv6");
const blocked6 = new BlockList();
for (const [address,bits] of [["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20]] as const) {
  blocked6.addSubnet(address,bits,"ipv6");
}
export function publicAddress(address: string) {
  const version = isIP(address);
  return version===4 ? !blocked4.check(address,"ipv4")
    : version===6 && !address.includes("%") && global6.check(address,"ipv6") && !blocked6.check(address,"ipv6");
}
export function publicUrl(value: string | URL) {
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g,"").replace(/\.$/,"");
  if (!["https:","http:"].includes(url.protocol) || url.username || url.password || url.port ||
      (!isIP(host) && (!host.includes(".") || /(?:^|\.)(localhost|local|internal|home\.arpa)$/.test(host))) ||
      (isIP(host) && !publicAddress(host))) throw new Error("Unsafe public page URL");
  url.hash="";
  return url;
}
type Destination = { address:string; family:number };
type SafeResponse = { status:number; type:string; location?:string; body:string; url:URL; redirectCount:number; blockedRedirect?:string; headers:Record<string,string> };
type RequestOptions = { signal:AbortSignal; limit:number; types:readonly string[]; allowed?:(url:URL)=>boolean; headersOnly?:boolean; stopOnBlockedRedirect?:boolean };
type Transport = {
  resolve:(host:string,signal:AbortSignal)=>Promise<Destination[]>;
  send:(url:URL,address:Destination,options:RequestOptions)=>Promise<Omit<SafeResponse,"url"|"redirectCount"|"headers"> & {headers?:Record<string,string>}>;
};

function abortable<T>(promise:Promise<T>,signal:AbortSignal) {
  signal.throwIfAborted();
  return new Promise<T>((resolve,reject)=>{
    const stop=()=>reject(signal.reason);
    signal.addEventListener("abort",stop,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener("abort",stop));
  });
}
const transport:Transport = {
  resolve:(host,signal)=>abortable(lookup(host,{all:true}),signal),
  send(url,destination,{signal,limit,types,headersOnly}) {
    return new Promise((resolve,reject)=>{
      const responder=url.protocol==="https:"?https:http;
      const req=responder(url,{
        agent:false, family:destination.family, signal,
        lookup:(_hostname,_options,callback)=>callback(null,destination.address,destination.family),
        headers:{ "User-Agent":"LeadScout/0.1 (+https://github.com/DiljeetRana/LeadScout)", Accept:types.join(", "), "Accept-Encoding":"identity" },
        maxHeaderSize:8192,
      },res=>{
        const status=res.statusCode??0, location=res.headers.location;
        const type=(res.headers["content-type"]??"").split(";")[0].trim().toLowerCase();
        const headers={"x-robots-tag":String(res.headers["x-robots-tag"]??"").slice(0,350)};
        if (status!==200||headersOnly) { res.destroy(); resolve({status,type,location,body:"",headers}); return; }
        if (!types.includes(type) || (res.headers["content-encoding"]??"identity")!=="identity" ||
            Number(res.headers["content-length"]??0)>limit) {
          res.destroy(); reject(new Error("Unsupported or oversized response")); return;
        }
        const parts:Buffer[]=[];
        let total=0;
        res.on("data",(chunk:Buffer)=>{
          total+=chunk.length;
          if(total>limit){reject(new Error("Response exceeded byte limit"));res.destroy();return;}
          parts.push(chunk);
        });
        res.on("end",()=>resolve({status,type,location,body:Buffer.concat(parts).toString("utf8"),headers}));
        res.on("error",reject);
        res.on("aborted",()=>reject(new Error("Response interrupted")));
      });
      req.on("error",reject);
      req.end();
    });
  },
};

export async function readPublicPage(input:string | URL,options:RequestOptions,network:Transport=transport):Promise<SafeResponse> {
  const original=publicUrl(input);
  let url=original;
  for(let redirects=0;redirects<=2;redirects++){
    options.signal.throwIfAborted();
    if (url.origin!==original.origin || (options.allowed && !options.allowed(url))) throw new Error("Redirect or crawl policy rejected the page");
    const host=url.hostname.replace(/^\[|\]$/g,"").replace(/\.$/,"");
    const family=isIP(host);
    const answers=family?[{address:host,family}]:await network.resolve(host,options.signal);
    if (!answers.length || answers.some(item=>!publicAddress(item.address)||isIP(item.address)!==item.family)) throw new Error("Unsafe DNS address");
    const response=await network.send(url,answers[0],options);
    if (Buffer.byteLength(response.body)>options.limit) throw new Error("Response exceeded byte limit");
    const result={...response,url,redirectCount:redirects,headers:response.headers??{}};
    if (![301,302,303,307,308].includes(response.status)) return result;
    if (!response.location) throw new Error("Invalid redirect");
    let next:URL;
    try{next=publicUrl(new URL(response.location,url));}
    catch(error){if(options.stopOnBlockedRedirect)return {...result,blockedRedirect:"unsafe destination"};throw error;}
    if(options.stopOnBlockedRedirect&&(next.origin!==original.origin||(options.allowed&&!options.allowed(next)))){
      return {...result,blockedRedirect:next.origin};
    }
    url=next;
  }
  throw new Error("Too many redirects");
}
