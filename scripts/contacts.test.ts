import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabase } from "./database-fixture.mjs";
import { extractEvidence, robotsPolicy } from "../src/features/contacts/evidence.ts";
import { publicAddress, publicUrl, readPublicPage } from "../src/features/contacts/safe-http.ts";
import { exportCsv, mapImport, parseCsv } from "../src/features/contacts/csv.ts";

test("safe fetch rejects encoded private IPs, mixed DNS, off-site redirects and oversized content", async () => {
  for (const url of ["http://0x7f000001/","http://0177.0.0.1","http://169.254.169.254","http://[::ffff:127.0.0.1]/","https://[fe80::1]/","https://[2002:7f00:1::]/","http://127.0.0.1.nip.io:8080","https://name:pass@example.com/","file:///abc"]) {
    assert.throws(()=>publicUrl(url),/Unsafe/);
  }
  for (const address of ["127.0.0.1","100.64.0.1","192.168.2.2","::1","::ffff:169.254.1.2","fc00::1","ff00::1","2001:db8::1"]) assert.equal(publicAddress(address),false);
  for (const address of ["93.184.216.34","2606:4700::1111"]) assert.equal(publicAddress(address),true);
  const opts={signal:AbortSignal.timeout(2000),limit:12,types:["text/html"]};
  const dns=async()=>[{address:"93.184.216.34",family:4}];
  await assert.rejects(readPublicPage("https://example.com",opts,{resolve:async()=>[...await dns(),{address:"127.0.0.1",family:4}],send:async()=>assert.fail("Unsafe address was used")}),/Unsafe DNS/);
  await assert.rejects(readPublicPage("https://example.com",opts,{resolve:dns,send:async()=>({status:302,type:"",body:"",location:"https://[::ffff:127.0.0.1]/"})}),/Unsafe public page/);
  await assert.rejects(readPublicPage("https://example.com",opts,{resolve:dns,send:async()=>({status:302,type:"",body:"",location:"https://other.example/"})}),/policy/);
  await assert.rejects(readPublicPage("https://example.com",opts,{resolve:dns,send:async()=>({status:200,type:"text/html",body:"too many response bytes"})}),/byte limit/);
  let resolves=0;
  await assert.rejects(readPublicPage("https://example.com",opts,{
    resolve:async()=>++resolves===1?await dns():[{address:"169.254.169.254",family:4}],
    send:async(_url,dest)=>{assert.equal(dest.address,"93.184.216.34");return {status:302,type:"",body:"",location:"/new"};},
  }),/Unsafe DNS/);
});

test("robots and explicit evidence distinguish role addresses, valid phones and missing fields",()=>{
  const rules=robotsPolicy("User-agent: *\nDisallow: /\nUser-agent: LeadScout\nDisallow: /hidden*\nAllow: /hidden-public$\n");
  assert.equal(rules(new URL("https://example.com/hidden-record")),false);
  assert.equal(rules(new URL("https://example.com/hidden-public")),true);
  assert.equal(rules(new URL("https://example.com/hidden-public?x=1")),false);
  assert.equal(robotsPolicy("User-agent: *\nCrawl-delay: 5")(new URL("https://example.com/")),false);
  const source=new URL("https://example.com/");
  const records=extractEvidence('<script>info@other.example</script><a href="mailto:Sales@example.com">Sales</a><a href="mailto:john@example.com">John</a><p>help@example.com</p><a href="tel:020 7946 0018">Call</a><a href="/contact-us">Contact</a>',source,"GB");
  assert.deepEqual(records.map(x=>x.value),["sales@example.com","help@example.com","+442079460018","https://example.com/contact-us"]);
  assert.deepEqual(extractEvidence("<h1>No contacts</h1>",source,"GB"),[]);
});

test("CSV handles Unicode and quoted values, rejects malformed rows and neutralizes formulas",()=>{
  const input=parseCsv("\uFEFFCompany,Site,Country,City\r\n\"Équipe, Ltd\",https://example.com,fr,Paris");
  assert.deepEqual(mapImport(input.rows,{name:0,website:1,country:2,city:3}),[{name:"Équipe, Ltd",website:"https://example.com/",country:"FR",city:"Paris",industry:""}]);
  assert.throws(()=>parseCsv('Name,Country\n"Unclosed,FR'),/unclosed/);
  assert.throws(()=>parseCsv("Name,Country\nNo"),/column count/);
  assert.throws(()=>parseCsv("Name,NAME\nFirst,Second"),/distinct/);
  assert.equal(exportCsv([["=1+1","  @SUM(1)","Équipe"]]),"\"'=1+1\",\"'  @SUM(1)\",\"Équipe\"\r\n");
});

test("CRM permissions, contact evidence, expiry and CSV rights stay tenant-scoped",async t=>{
  const db=await createDatabase();t.after(()=>db.close());
  const owner=randomUUID(),viewer=randomUUID(),outsider=randomUUID();
  const value=async <T>(sql:string,...params:unknown[])=>(await db.query<{v:T}>(sql,params)).rows[0]?.v;
  const login=(id:string)=>db.exec(`reset role; set request.jwt.claim.sub='${id}'; set role authenticated`);
  const service=()=>db.exec("reset role;set role service_role");
  await db.query("insert into auth.users values($1,'one@example.invalid',now()),($2,'view@example.invalid',now()),($3,'other@example.invalid',now())",[owner,viewer,outsider]);
  await login(owner);
  const workspace=await value<string>("select create_workspace('Pipeline') v");
  const entries=[{name:"Équipe",website:"https://example.com/",country:"GB",city:"London",industry:"Software"}];
  const importRows=(permitted=true,rows:object[]=entries)=>value("select import_leads($1,$2,$3) v",workspace,JSON.stringify(rows),permitted);
  await assert.rejects(importRows(false),/Import unavailable/);
  await assert.rejects(importRows(true,[...entries,{name:"Partial",country:"??"}]),/Invalid CSV/);
  assert.equal(await value("select count(*)::int v from leads"),0);
  assert.deepEqual(await importRows(),{inserted:1,skipped:0,repeated:false});
  assert.deepEqual(await importRows(),{inserted:1,skipped:0,repeated:true});
  const lead=await value<string>("select id v from leads");
  const change=(operation:string,payload:object)=>value("select change_pipeline($1,$2,$3) v",workspace,operation,payload);
  await change("status",{ids:[lead],value:"qualified"});
  assert.deepEqual((await value<{total:number}>("select pipeline_page($1,'Équipe','qualified') v",workspace)).total,1);
  const reserve=()=>value<boolean>("select reserve_contact_scan($1,$2,'https://example.com') v",workspace,lead);
  const save=()=>value<number>("select record_contact_scan($1,$2,$3,'https://example.com/contact',$4) v",workspace,lead,owner,JSON.stringify([{kind:"email",value:"sales@example.com",method:"mailto"},{kind:"email",value:"employee@example.com",method:"mailto"}]));
  assert.equal(await reserve(),true); assert.equal(await reserve(),false);
  await assert.rejects(save(),/permission denied/);
  await service(); assert.equal(await save(),1); assert.equal(await save(),1);
  await login(owner);
  assert.equal(await value("select count(*)::int v from contact_evidence"),1);
  await db.exec("reset role");
  await db.query("insert into public.memberships(workspace_id,user_id,role) values($1,$2,'viewer')",[workspace,viewer]);
  await db.query("insert into public.leads(workspace_id,provider_id,name,expires_at) values($1,'Q100','Restricted',now()+interval '1 day')",[workspace]);
  await login(viewer);
  await assert.rejects(change("tag",{ids:[lead],value:"tag"}),/denied/);
  await assert.rejects(value("select export_leads($1) v",workspace),/denied/);
  await login(outsider);
  assert.equal(await value("select count(*)::int v from contacts"),0);
  await assert.rejects(importRows(),/denied/);
  await assert.rejects(value("select pipeline_page($1) v",workspace),/denied/);
  await login(owner);
  assert.deepEqual(await value("select export_leads($1) v",workspace),[["Équipe","https://example.com/","GB","London","Software"]]);
  await change("status",{ids:[lead],value:"suppressed"});
  assert.equal(await value("select count(*)::int v from contacts"),0);
  assert.equal(await reserve(),false);
  assert.deepEqual(await value("select export_leads($1) v",workspace),[]);
  await db.exec("reset role;update contacts set expires_at=now()-interval '1 day'");
  await service();
  assert.equal(await value("select purge_expired_contacts() v"),1);
  await db.exec("reset role");
  assert.equal(await value("select count(*)::int v from contact_evidence"),0);
});
