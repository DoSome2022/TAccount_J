import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { bankMatchSchema } from "@/server/integration/schemas";
import { IntegrationError } from "@/server/integration/errors";
import { emitIntegrationEvent } from "@/server/integration/events";

export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = bankMatchSchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    const m = parsed.data;
    const txn = m.transactionId
      ? await prisma.bankTransaction.findFirst({
          where: { id: m.transactionId, companyId: client.companyId },
        })
      : await prisma.bankTransaction.findUnique({
          where: {
            companyId_sourceSystem_externalId: {
              companyId: client.companyId,
              sourceSystem: "claudecode",
              externalId: m.externalId!,
            },
          },
        });
    if (!txn) throw new IntegrationError("NOT_FOUND", "找不到銀行交易");
    const entry = m.entryId
      ? await prisma.journalEntry.findFirst({
          where: { id: m.entryId, companyId: client.companyId, status: "POSTED" },
          select: { id: true, entryNo: true },
        })
      : await prisma.journalEntry.findFirst({
          where: { companyId: client.companyId, entryNo: m.entryNo!, status: "POSTED" },
          select: { id: true, entryNo: true },
        });
    if (!entry) throw new IntegrationError("NOT_FOUND", "找不到可配對的正式分錄");
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.bankTransaction.update({
        where: { id: txn.id },
        data: { status: "MATCHED", matchedEntryId: entry.id, matchedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "BANK_TXN_MATCH",
          entity: "BankTransaction",
          entityId: saved.id,
          details: { externalId: saved.externalId, entryId: entry.id, entryNo: entry.entryNo },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
        },
      });
      await emitIntegrationEvent(tx, {
        companyId: client.companyId,
        eventType: "bank.matched",
        entity: "BankTransaction",
        entityId: saved.id,
        payload: {
          transactionId: saved.id,
          externalId: saved.externalId,
          entryId: entry.id,
          entryNo: entry.entryNo,
        },
      });
      return saved;
    });
    return NextResponse.json({
      matched: {
        transactionId: updated.id,
        externalId: updated.externalId,
        entryId: entry.id,
        entryNo: entry.entryNo,
        status: updated.status,
      },
    });
  });
}
