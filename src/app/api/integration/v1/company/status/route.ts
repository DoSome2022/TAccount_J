import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration } from "@/server/integration/http";

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const company = await prisma.company.findUniqueOrThrow({
      where: { id: client.companyId },
      select: {
        id: true,
        name: true,
        code: true,
        externalCompanyCode: true,
        subscriptionStatus: true,
        currentPeriodEnd: true,
        requireApprovalForIntegration: true,
        users: {
          include: {
            user: { select: { id: true, email: true, name: true, phone: true, isFrozen: true } },
          },
        },
      },
    });
    return NextResponse.json({
      company: {
        id: company.id,
        name: company.name,
        code: company.code,
        externalCompanyCode: company.externalCompanyCode,
        subscriptionStatus: company.subscriptionStatus,
        currentPeriodEnd: company.currentPeriodEnd,
        active: company.subscriptionStatus === "ACTIVE",
        requireApprovalForIntegration: company.requireApprovalForIntegration,
      },
      members: company.users.map((m) => ({
        userId: m.user.id,
        email: m.user.email,
        name: m.user.name,
        phone: m.user.phone,
        role: m.role,
        isFrozen: m.user.isFrozen,
      })),
    });
  });
}
