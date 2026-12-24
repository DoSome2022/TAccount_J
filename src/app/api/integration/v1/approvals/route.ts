import { NextRequest, NextResponse } from "next/server";
import { withIntegration } from "@/server/integration/http";
import { listPendingEntries } from "@/server/integration/service";

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const pending = await listPendingEntries(client.companyId, status);
    return NextResponse.json({
      approvals: pending.map((p) => ({
        id: p.id,
        sourceSystem: p.sourceSystem,
        sourceEntryId: p.sourceEntryId,
        status: p.status,
        payload: p.payload,
        submittedByExternal: p.submittedByExternal,
        reviewedById: p.reviewedById,
        reviewNote: p.reviewNote,
        postedEntryId: p.postedEntryId,
        createdAt: p.createdAt,
        reviewedAt: p.reviewedAt,
      })),
    });
  });
}
