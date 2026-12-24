import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { normalizePartyType, upsertPartySchema } from "@/server/integration/schemas";
import { IntegrationError } from "@/server/integration/errors";


export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const type = req.nextUrl.searchParams.get("type");
    const parties = await prisma.party.findMany({
      where: {
        companyId: client.companyId,
        ...(type
          ? { type: normalizePartyType(type) }
          : {}),
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        externalId: true,
        partyNo: true,
        name: true,
        type: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return NextResponse.json({ parties });
  });
}

export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = upsertPartySchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    const input = parsed.data;
    const type = normalizePartyType(input.type);
    const party = await prisma.$transaction(async (tx) => {
      const saved = await tx.party.upsert({
        where: {
          companyId_externalId: {
            companyId: client.companyId,
            externalId: input.externalId,
          },
        },
        create: {
          companyId: client.companyId,
          externalId: input.externalId,
          partyNo: input.partyNo ?? null,
          name: input.name,
          type,
        },
        update: {
          name: input.name,
          type,
          ...(input.partyNo !== undefined ? { partyNo: input.partyNo } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "INTEGRATION_PARTY_UPSERT",
          entity: "Party",
          entityId: saved.id,
          details: { externalId: input.externalId, name: input.name, type },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
          externalEntityId: input.externalId,
        },
      });
      return saved;
    });
    return NextResponse.json({ party }, { status: 200 });
  });
}
