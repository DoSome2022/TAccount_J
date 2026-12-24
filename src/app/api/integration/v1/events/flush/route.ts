import { NextRequest, NextResponse } from "next/server";
import { withIntegration } from "@/server/integration/http";
import { dispatchPendingEvents } from "@/server/integration/events";


export async function POST(req: NextRequest) {
  return withIntegration(req, async () => {
    const summary = await dispatchPendingEvents();
    return NextResponse.json({ ok: true, ...summary });
  });
}
