export const dynamic = "force-dynamic";
export function GET() {
 return Response.json({ status:"ok", application:"leadscout", phase:1 }, {headers:{"Cache-Control":"no-store"}});
}
