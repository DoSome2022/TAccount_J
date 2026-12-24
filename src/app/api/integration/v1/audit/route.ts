import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration } from "@/server/integration/http";

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit")) || 50, 1), 200);
    const sourceSystem = req.nextUrl.searchParams.get("sourceSystem");
    const logs = await prisma.auditLog.findMany({
      where: {
        companyId: client.companyId,
        ...(sourceSystem ? { sourceSystem } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        action: true,
        entity: true,
        entityId: true,
        details: true,
        ip: true,
        sourceSystem: true,
        externalActor: true,
        externalEntityId: true,
        createdAt: true,
        user: { select: { email: true, name: true } },
      },
    });
    return NextResponse.json({ auditLogs: logs });
  });
}
