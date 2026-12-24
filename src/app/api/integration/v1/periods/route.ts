import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { IntegrationError } from "@/server/integration/errors";
import { emitIntegrationEvent } from "@/server/integration/events";

const periodSchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/, "期間格式應為 YYYY-MM"),
  note: z.string().max(200).optional(),
});

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const locks = await prisma.periodLock.findMany({
      where: { companyId: client.companyId },
      orderBy: { period: "asc" },
      select: { period: true, note: true, lockedAt: true, lockedById: true },
    });
    return NextResponse.json({ periodLocks: locks });
  });
}

export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = periodSchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    const { period, note } = parsed.data;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM companies WHERE id = ${client.companyId} FOR UPDATE`;
      const existing = await tx.periodLock.findUnique({
        where: { companyId_period: { companyId: client.companyId, period } },
      });
      if (existing) return { lock: existing, created: false };
      const lock = await tx.periodLock.create({
        data: { companyId: client.companyId, period, note: note?.trim() || null },
      });
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "PERIOD_LOCK",
          entity: "PeriodLock",
          entityId: `${client.companyId}:${period}`,
          details: { period, note: note ?? null },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
        },
      });
      await emitIntegrationEvent(tx, {
        companyId: client.companyId,
        eventType: "period.locked",
        entity: "PeriodLock",
        entityId: `${client.companyId}:${period}`,
        payload: { period, note: note ?? null },
      });
      return { lock, created: true };
    });
    return NextResponse.json(
      { periodLock: result.lock, created: result.created },
      { status: result.created ? 201 : 200 },
    );
  });
}

export async function DELETE(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = periodSchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    const { period } = parsed.data;
    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.periodLock.findUnique({
        where: { companyId_period: { companyId: client.companyId, period } },
      });
      if (!existing) return false;
      await tx.periodLock.delete({ where: { id: existing.id } });
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "PERIOD_UNLOCK",
          entity: "PeriodLock",
          entityId: `${client.companyId}:${period}`,
          details: { period },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
        },
      });
      await emitIntegrationEvent(tx, {
        companyId: client.companyId,
        eventType: "period.unlocked",
        entity: "PeriodLock",
        entityId: `${client.companyId}:${period}`,
        payload: { period },
      });
      return true;
    });
    return NextResponse.json({ ok: true, removed: deleted });
  });
}
