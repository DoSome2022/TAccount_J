import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration } from "@/server/integration/http";


export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit")) || 50, 1), 200);
    const events = await prisma.integrationEvent.findMany({
      where: { companyId: client.companyId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        eventType: true,
        entity: true,
        entityId: true,
        status: true,
        attempts: true,
        lastError: true,
        createdAt: true,
        deliveredAt: true,
        payload: true,
      },
    });
    return NextResponse.json({ events });
  });
}
