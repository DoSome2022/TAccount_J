import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration } from "@/server/integration/http";


export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const accounts = await prisma.accountChart.findMany({
      where: { companyId: client.companyId, isActive: true },
      orderBy: { code: "asc" },
      select: { code: true, name: true, type: true, normal: true },
    });
    return NextResponse.json({ accounts });
  });
}
