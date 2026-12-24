import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { IntegrationError } from "@/server/integration/errors";
import { importJournalEntry } from "@/server/integration/service";
import { dispatchPendingEvents } from "@/server/integration/events";


export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const sourceNumber = req.nextUrl.searchParams.get("sourceNumber");
    const entries = await prisma.journalEntry.findMany({
      where: {
        companyId: client.companyId,
        ...(sourceNumber ? { sourceNumber } : {}),
      },
      orderBy: { entryNo: "desc" },
      take: 100,
      select: {
        id: true,
        entryNo: true,
        entryDate: true,
        description: true,
        status: true,
        hash: true,
        prevHash: true,
        sourceSystem: true,
        sourceEntryId: true,
        sourceType: true,
        sourceNumber: true,
        externalActor: true,
        partyId: true,
        createdAt: true,
        lines: {
          select: { accountCode: true, debit: true, credit: true, description: true },
        },
      },
    });
    return NextResponse.json({
      entries: entries.map((e) => ({
        ...e,
        entryDate: e.entryDate.toISOString().slice(0, 10),
        lines: e.lines.map((l) => ({
          ...l,
          debit: l.debit.toString(),
          credit: l.credit.toString(),
        })),
      })),
    });
  });
}

export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const body = parseJsonBody(rawBody);
    if (body === null) throw new IntegrationError("VALIDATION", "Invalid JSON body");
    const result = await importJournalEntry(client, body, { ip });
    // Best-effort webhook delivery; failures are retried via /events/flush.
    void dispatchPendingEvents().catch(() => {});
    return NextResponse.json(
      { entry: result, duplicate: result.duplicate },
      { status: result.duplicate ? 200 : 201 },
    );
  });
}
