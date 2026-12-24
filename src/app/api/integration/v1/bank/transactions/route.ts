import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { bankTransactionsImportSchema } from "@/server/integration/schemas";
import { IntegrationError } from "@/server/integration/errors";
import { emitIntegrationEvent } from "@/server/integration/events";

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const status = req.nextUrl.searchParams.get("status");
    const month = req.nextUrl.searchParams.get("month");
    let dateFilter = {};
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split("-").map(Number);
      dateFilter = {
        txnDate: {
          gte: new Date(Date.UTC(y, m - 1, 1)),
          lt: new Date(Date.UTC(y, m, 1)),
        },
      };
    }
    const transactions = await prisma.bankTransaction.findMany({
      where: {
        companyId: client.companyId,
        ...(status === "UNMATCHED" || status === "MATCHED" ? { status } : {}),
        ...dateFilter,
      },
      orderBy: [{ txnDate: "desc" }, { createdAt: "desc" }],
      take: 500,
    });
    return NextResponse.json({
      transactions: transactions.map((t) => ({
        ...t,
        txnDate: t.txnDate.toISOString().slice(0, 10),
        amount: t.amount.toString(),
      })),
    });
  });
}

export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = bankTransactionsImportSchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    let created = 0;
    let updated = 0;
    await prisma.$transaction(async (tx) => {
      for (const t of parsed.data.transactions) {
        const existing = await tx.bankTransaction.findUnique({
          where: {
            companyId_sourceSystem_externalId: {
              companyId: client.companyId,
              sourceSystem: "claudecode",
              externalId: t.externalId,
            },
          },
          select: { id: true },
        });
        if (existing) {
          await tx.bankTransaction.update({
            where: { id: existing.id },
            data: {
              txnDate: new Date(`${t.txnDate}T00:00:00.000Z`),
              description: t.description,
              amount: new Prisma.Decimal(t.amount),
              reference: t.reference ?? null,
            },
          });
          updated += 1;
        } else {
          await tx.bankTransaction.create({
            data: {
              companyId: client.companyId,
              sourceSystem: "claudecode",
              externalId: t.externalId,
              txnDate: new Date(`${t.txnDate}T00:00:00.000Z`),
              description: t.description,
              amount: new Prisma.Decimal(t.amount),
              reference: t.reference ?? null,
            },
          });
          created += 1;
        }
      }
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "BANK_TXN_IMPORT",
          entity: "BankTransaction",
          entityId: null,
          details: { created, updated, total: parsed.data.transactions.length },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
        },
      });
      await emitIntegrationEvent(tx, {
        companyId: client.companyId,
        eventType: "bank.imported",
        entity: "BankTransaction",
        payload: { created, updated, total: parsed.data.transactions.length },
      });
    });
    return NextResponse.json({ ok: true, created, updated, total: created + updated });
  });
}
