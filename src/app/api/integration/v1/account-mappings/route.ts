import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { accountMappingSchema } from "@/server/integration/schemas";
import { IntegrationError } from "@/server/integration/errors";


export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const sourceSystem = req.nextUrl.searchParams.get("sourceSystem") || "claudecode";
    const mappings = await prisma.accountMapping.findMany({
      where: { companyId: client.companyId, sourceSystem },
      orderBy: { sourceCode: "asc" },
      select: { sourceSystem: true, sourceCode: true, targetCode: true, createdAt: true },
    });
    return NextResponse.json({ mappings });
  });
}

export async function PUT(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = accountMappingSchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    const { sourceSystem, mappings } = parsed.data;
    const targetCodes = [...new Set(mappings.map((m) => m.targetCode))];
    const accounts = await prisma.accountChart.findMany({
      where: {
        companyId: client.companyId,
        code: { in: targetCodes },
        isActive: true,
      },
      select: { code: true },
    });
    const valid = new Set(accounts.map((a) => a.code));
    const invalid = targetCodes.filter((c) => !valid.has(c));
    if (invalid.length) {
      throw new IntegrationError("INVALID_ACCOUNT", `目標科目不存在或未啟用：${invalid.join(", ")}`);
    }
    const saved = await prisma.$transaction(async (tx) => {
      for (const m of mappings) {
        await tx.accountMapping.upsert({
          where: {
            companyId_sourceSystem_sourceCode: {
              companyId: client.companyId,
              sourceSystem,
              sourceCode: m.sourceCode,
            },
          },
          create: {
            companyId: client.companyId,
            sourceSystem,
            sourceCode: m.sourceCode,
            targetCode: m.targetCode,
          },
          update: { targetCode: m.targetCode },
        });
      }
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "INTEGRATION_ACCOUNT_MAPPING",
          entity: "AccountMapping",
          entityId: sourceSystem,
          details: { count: mappings.length, sourceSystem },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
        },
      });
      return tx.accountMapping.findMany({
        where: { companyId: client.companyId, sourceSystem },
        orderBy: { sourceCode: "asc" },
        select: { sourceCode: true, targetCode: true },
      });
    });
    return NextResponse.json({ sourceSystem, mappings: saved });
  });
}
