import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { IntegrationError, toErrorResponse } from "@/server/integration/errors";


const bodySchema = z.object({
  externalCompanyCode: z.string().min(1).max(40).nullable().optional(),
  requireApprovalForIntegration: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const company = await prisma.company.findUniqueOrThrow({
      where: { id: client.companyId },
      select: {
        id: true,
        name: true,
        code: true,
        externalCompanyCode: true,
        requireApprovalForIntegration: true,
        subscriptionStatus: true,
        currentPeriodEnd: true,
      },
    });
    return NextResponse.json({ company });
  });
}

export async function PUT(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    try {
      const parsed = bodySchema.safeParse(parseJsonBody(rawBody));
      if (!parsed.success) {
        throw new IntegrationError("VALIDATION", "Invalid company mapping body");
      }
      const updated = await prisma.$transaction(async (tx) => {
        const company = await tx.company.update({
          where: { id: client.companyId },
          data: {
            ...(parsed.data.externalCompanyCode !== undefined
              ? { externalCompanyCode: parsed.data.externalCompanyCode || null }
              : {}),
            ...(parsed.data.requireApprovalForIntegration !== undefined
              ? { requireApprovalForIntegration: parsed.data.requireApprovalForIntegration }
              : {}),
          },
          select: {
            id: true,
            name: true,
            code: true,
            externalCompanyCode: true,
            requireApprovalForIntegration: true,
          },
        });
        await tx.auditLog.create({
          data: {
            companyId: client.companyId,
            action: "INTEGRATION_COMPANY_MAPPING",
            entity: "Company",
            entityId: client.companyId,
            details: parsed.data,
            ip,
            sourceSystem: "claudecode",
            externalActor: client.externalActor,
          },
        });
        return company;
      });
      return NextResponse.json({ company: updated });
    } catch (e) {
      if (e && typeof e === "object" && "code" in e && (e as { code?: string }).code === "P2002") {
        const r = toErrorResponse(new IntegrationError("DUPLICATE", "externalCompanyCode already in use"));
        return NextResponse.json(r.body, { status: r.status });
      }
      throw e;
    }
  });
}
