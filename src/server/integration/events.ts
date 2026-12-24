import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import {
  decryptIntegrationSecret,
  signWebhookPayload,
} from "@/server/integration/crypto";

type TxLike = Prisma.TransactionClient;

export type IntegrationEventInput = {
  companyId: string;
  eventType: string;
  entity: string;
  entityId?: string | null;
  payload: Record<string, unknown>;
};

/** Write an outbox event inside the caller's transaction. */
export async function emitIntegrationEvent(
  tx: TxLike,
  input: IntegrationEventInput,
): Promise<void> {
  await tx.integrationEvent.create({
    data: {
      companyId: input.companyId,
      eventType: input.eventType,
      entity: input.entity,
      entityId: input.entityId ?? null,
      payload: input.payload as Prisma.InputJsonValue,
    },
  });
}

export type DispatchSummary = {
  attempted: number;
  delivered: number;
  failed: number;
  skipped: number;
};

const MAX_ATTEMPTS = 5;

/**
 * Deliver pending/failed events to the company's active API client webhook.
 * Safe to call repeatedly; each event is marked DELIVERED only on 2xx.
 */
export async function dispatchPendingEvents(limit = 50): Promise<DispatchSummary> {
  const summary: DispatchSummary = {
    attempted: 0,
    delivered: 0,
    failed: 0,
    skipped: 0,
  };
  const events = await prisma.integrationEvent.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      attempts: { lt: MAX_ATTEMPTS },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  for (const event of events) {
    const client = await prisma.apiClient.findFirst({
      where: {
        companyId: event.companyId,
        active: true,
        webhookUrl: { not: null },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!client?.webhookUrl) {
      summary.skipped += 1;
      continue;
    }
    let secret: string;
    try {
      secret = decryptIntegrationSecret(client.secretEnc);
    } catch (e) {
      summary.skipped += 1;
      await prisma.integrationEvent.update({
        where: { id: event.id },
        data: {
          status: "FAILED",
          attempts: { increment: 1 },
          lastError: e instanceof Error ? e.message : "secret decrypt failed",
        },
      });
      continue;
    }
    summary.attempted += 1;
    const body = JSON.stringify({
      id: event.id,
      type: event.eventType,
      entity: event.entity,
      entityId: event.entityId,
      companyId: event.companyId,
      createdAt: event.createdAt.toISOString(),
      data: event.payload,
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signWebhookPayload(secret, timestamp, body);
    try {
      const res = await fetch(client.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-taccount-event": event.eventType,
          "x-taccount-event-id": event.id,
          "x-taccount-timestamp": timestamp,
          "x-taccount-signature": signature,
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`webhook HTTP ${res.status}`);
      summary.delivered += 1;
      await prisma.integrationEvent.update({
        where: { id: event.id },
        data: {
          status: "DELIVERED",
          attempts: { increment: 1 },
          deliveredAt: new Date(),
          lastError: null,
        },
      });
    } catch (e) {
      summary.failed += 1;
      await prisma.integrationEvent.update({
        where: { id: event.id },
        data: {
          status: "FAILED",
          attempts: { increment: 1 },
          lastError: e instanceof Error ? e.message : "delivery failed",
        },
      });
    }
  }
  return summary;
}
