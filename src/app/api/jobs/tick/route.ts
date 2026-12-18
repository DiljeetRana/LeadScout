import { createHash, timingSafeEqual } from "node:crypto";
import { runJobTick } from "@/server/job-worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = { "Cache-Control": "no-store" };
const hash = (value: string) => createHash("sha256").update(value).digest();

export async function GET(request: Request) {
  const token = process.env.CRON_SECRET;
  if (
    !token ||
    !timingSafeEqual(
      hash(request.headers.get("authorization") ?? ""),
      hash("Bearer " + token),
    )
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret)
    return Response.json(
      { error: "Worker is not configured" },
      { status: 503, headers },
    );
  try {
    return Response.json(await runJobTick(url, secret), { headers });
  } catch {
    console.error("job_tick_failed");
    return Response.json(
      { error: "Queue tick failed" },
      { status: 503, headers },
    );
  }
}
