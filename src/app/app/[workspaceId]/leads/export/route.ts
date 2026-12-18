import { assertOrigin } from "@/server/security";
import { requireWorkspace } from "@/server/session";
import { exportCsv } from "@/features/contacts/csv";

export async function POST(_:Request,{params}:{params:Promise<{workspaceId:string}>}){
  const headers={"Cache-Control":"private, no-store"};
  try{
    await assertOrigin();
    const {workspaceId:target}=await params;
    const {client}=await requireWorkspace(target,"manage");
    const {data,error}=await client.rpc("export_leads",{target});
    if(error||!Array.isArray(data))return new Response("Export unavailable",{status:403,headers});
    const records=data.filter(Array.isArray).map(row=>row.map(value=>typeof value==="string"?value:null));
    const csv=exportCsv([["name","website","country","city","industry"],...records]);
    return new Response(csv,{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="leadscout-workspace-leads.csv"',"X-Content-Type-Options":"nosniff"}});
  }catch{return new Response("Export unavailable",{status:403,headers});}
}
