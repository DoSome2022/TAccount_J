import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { PostingError, postEntry, voidEntry } from "@/server/services/posting";
import { IntegrationError } from "@/server/integration/errors";
import { emitIntegrationEvent } from "@/server/integration/events";
import {
  importJournalSchema,
  normalizePartyType,
  type ImportJournalInput,
} from "@/server/integration/schemas";
import type { IntegrationClient } from "@/server/integration/auth";

function mapPostingError(e: unknown): never {
  if (e instanceof PostingError) {
    const codeMap: Record<
      PostingError["code"],
      | "UNBALANCED"
      | "INVALID_ACCOUNT"
      | "CHAIN_CONFLICT"
      | "NOT_FOUND"
      | "PERIOD_CLOSED"
    > = {
      UNBALANCED: "UNBALANCED",
      INVALID_ACCOUNT: "INVALID_ACCOUNT",
      CHAIN_CONFLICT: "CHAIN_CONFLICT",
      NOT_FOUND: "NOT_FOUND",
      PERIOD_CLOSED: "PERIOD_CLOSED",
    };
    throw new IntegrationError(codeMap[e.code] ?? "VALIDATION", e.message);
  }
  throw e;
}

/** Integration entries are attributed to the company's owner/admin user. */
export async function resolveIntegrationActorUserId(
  companyId: string,
): Promise<string> {
  const membership =
    (await prisma.userCompany.findFirst({
      where: { companyId, role: "OWNER" },
      orderBy: { user: { createdAt: "asc" } },
      select: { userId: true },
    })) ??
    (await prisma.userCompany.findFirst({
      where: { companyId, role: "ADMIN" },
      orderBy: { user: { createdAt: "asc" } },
      select: { userId: true },
    }));
  if (!membership) {
    throw new IntegrationError(
      "FORBIDDEN",
      "公司沒有任何 OWNER/ADMIN 用戶可作為入帳操作者",
    );
  }
  return membership.userId;
}

/** Resolve source account codes using per-company mapping; pass-through accountCode. */
export async function resolveIntegrationLines(
  companyId: string,
  sourceSystem: string,
  lines: ImportJournalInput["lines"],
): Promise<{ accountCode: string; debit: string; credit: string; description?: string }[]> {
  const needed = [
    ...new Set(
      lines
        .filter((l) => !l.accountCode && l.sourceAccountCode)
        .map((l) => l.sourceAccountCode as string),
    ),
  ];
  const mappings = needed.length
    ? await prisma.accountMapping.findMany({
        where: {
          companyId,
          sourceSystem,
          sourceCode: { in: needed },
        },
        select: { sourceCode: true, targetCode: true },
      })
    : [];
  const map = new Map(mappings.map((m) => [m.sourceCode, m.targetCode]));
  return lines.map((l, index) => {
    let code = l.accountCode;
    if (!code) {
      if (!l.sourceAccountCode) {
        throw new IntegrationError(
          "ACCOUNT_NOT_MAPPED",
          `明細第 ${index + 1} 行缺少 accountCode / sourceAccountCode`,
        );
      }
      code = map.get(l.sourceAccountCode);
      if (!code) {
        throw new IntegrationError(
          "ACCOUNT_NOT_MAPPED",
          `科目 ${l.sourceAccountCode} 未有 mapping（來源系統 ${sourceSystem}）`,
        );
      }
    }
    return {
      accountCode: code,
      debit: l.debit || "0",
      credit: l.credit || "0",
      description: l.description,
    };
  });
}

export async function resolveOrCreateParty(
  companyId: string,
  input: {
    partyExternalId?: string;
    partyName?: string;
    partyType?: string;
  },
): Promise<string | null> {
  if (!input.partyExternalId) return null;
  const existing = await prisma.party.findUnique({
    where: {
      companyId_externalId: {
        companyId,
        externalId: input.partyExternalId,
      },
    },
    select: { id: true },
  });
  if (existing) return existing.id;
  if (!input.partyName) {
    throw new IntegrationError(
      "NOT_FOUND",
      `找不到 Party ${input.partyExternalId}，請先建立或提供 partyName`,
    );
  }
  const created = await prisma.party.create({
    data: {
      companyId,
      externalId: input.partyExternalId,
      name: input.partyName,
      type: normalizePartyType(input.partyType),
    },
    select: { id: true },
  });
  return created.id;
}

export type ImportJournalResult =
  | {
      status: "POSTED";
      duplicate: boolean;
      entryId: string;
      entryNo: number;
      hash: string;
      prevHash: string;
      sourceEntryId: string;
    }
  | {
      status: "PENDING_APPROVAL";
      duplicate: boolean;
      pendingId: string;
      sourceEntryId: string;
    };

type PendingPayload = {
  input: ImportJournalInput;
  resolvedLines: {
    accountCode: string;
    debit: string;
    credit: string;
    description?: string;
  }[];
  partyId: string | null;
};

export async function importJournalEntry(
  client: IntegrationClient,
  rawInput: unknown,
  meta: { ip?: string | null },
): Promise<ImportJournalResult> {
  const parsed = importJournalSchema.safeParse(rawInput);
  if (!parsed.success) {
    const msg = parsed.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    throw new IntegrationError("VALIDATION", msg);
  }
  const input = parsed.data;
  const sourceSystem = "claudecode";

  const existing = await prisma.journalEntry.findFirst({
    where: {
      companyId: client.companyId,
      sourceSystem,
      sourceEntryId: input.sourceEntryId,
    },
    select: { id: true, entryNo: true, hash: true, prevHash: true },
  });
  if (existing) {
    return {
      status: "POSTED",
      duplicate: true,
      entryId: existing.id,
      entryNo: existing.entryNo,
      hash: existing.hash,
      prevHash: existing.prevHash,
      sourceEntryId: input.sourceEntryId,
    };
  }

  const company = await prisma.company.findUniqueOrThrow({
    where: { id: client.companyId },
    select: { requireApprovalForIntegration: true },
  });
  const needsApproval =
    input.submitForApproval === true || company.requireApprovalForIntegration;

  if (needsApproval) {
    const existingPending = await prisma.pendingJournalEntry.findUnique({
      where: {
        companyId_sourceSystem_sourceEntryId: {
          companyId: client.companyId,
          sourceSystem,
          sourceEntryId: input.sourceEntryId,
        },
      },
      select: { id: true, status: true, postedEntryId: true },
    });
    if (existingPending) {
      if (existingPending.status === "APPROVED" && existingPending.postedEntryId) {
        const posted = await prisma.journalEntry.findUnique({
          where: { id: existingPending.postedEntryId },
          select: { id: true, entryNo: true, hash: true, prevHash: true },
        });
        if (posted) {
          return {
            status: "POSTED",
            duplicate: true,
            entryId: posted.id,
            entryNo: posted.entryNo,
            hash: posted.hash,
            prevHash: posted.prevHash,
            sourceEntryId: input.sourceEntryId,
          };
        }
      }
      return {
        status: "PENDING_APPROVAL",
        duplicate: true,
        pendingId: existingPending.id,
        sourceEntryId: input.sourceEntryId,
      };
    }
    const resolvedLines = await resolveIntegrationLines(
      client.companyId,
      sourceSystem,
      input.lines,
    );
    const partyId = await resolveOrCreateParty(client.companyId, input);
    const payload: PendingPayload = { input, resolvedLines, partyId };
    const pending = await prisma.$transaction(async (tx) => {
      const created = await tx.pendingJournalEntry.create({
        data: {
          companyId: client.companyId,
          sourceSystem,
          sourceEntryId: input.sourceEntryId,
          payload: payload as unknown as Prisma.InputJsonValue,
          submittedByExternal: client.externalActor,
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "INTEGRATION_JOURNAL_SUBMIT",
          entity: "PendingJournalEntry",
          entityId: created.id,
          details: {
            sourceEntryId: input.sourceEntryId,
            sourceType: input.sourceType ?? null,
            sourceNumber: input.sourceNumber ?? null,
          },
          ip: meta.ip ?? null,
          sourceSystem,
          externalActor: client.externalActor,
          externalEntityId: input.sourceEntryId,
        },
      });
      await emitIntegrationEvent(tx, {
        companyId: client.companyId,
        eventType: "journal.pending_approval",
        entity: "PendingJournalEntry",
        entityId: created.id,
        payload: {
          pendingId: created.id,
          sourceEntryId: input.sourceEntryId,
          sourceType: input.sourceType ?? null,
          sourceNumber: input.sourceNumber ?? null,
          entryDate: input.entryDate,
          description: input.description,
        },
      });
      return created;
    });
    return {
      status: "PENDING_APPROVAL",
      duplicate: false,
      pendingId: pending.id,
      sourceEntryId: input.sourceEntryId,
    };
  }

  const lines = await resolveIntegrationLines(
    client.companyId,
    sourceSystem,
    input.lines,
  );
  const partyId = await resolveOrCreateParty(client.companyId, input);
  const actorUserId = await resolveIntegrationActorUserId(client.companyId);

  try {
    const result = await postEntry({
      companyId: client.companyId,
      userId: actorUserId,
      entryDate: input.entryDate,
      description: input.description,
      lines,
      ip: meta.ip ?? null,
      sourceSystem,
      sourceEntryId: input.sourceEntryId,
      sourceType: input.sourceType ?? null,
      sourceNumber: input.sourceNumber ?? null,
      externalActor: client.externalActor,
      partyId,
    });
    return {
      status: "POSTED",
      duplicate: false,
      ...result,
      sourceEntryId: input.sourceEntryId,
    };
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      const raced = await prisma.journalEntry.findFirst({
        where: {
          companyId: client.companyId,
          sourceSystem,
          sourceEntryId: input.sourceEntryId,
        },
        select: { id: true, entryNo: true, hash: true, prevHash: true },
      });
      if (raced) {
        return {
          status: "POSTED",
          duplicate: true,
          entryId: raced.id,
          entryNo: raced.entryNo,
          hash: raced.hash,
          prevHash: raced.prevHash,
          sourceEntryId: input.sourceEntryId,
        };
      }
    }
    mapPostingError(e);
  }
}

export async function listPendingEntries(companyId: string, status?: string) {
  return prisma.pendingJournalEntry.findMany({
    where: {
      companyId,
      ...(status && ["PENDING", "APPROVED", "REJECTED"].includes(status.toUpperCase())
        ? { status: status.toUpperCase() as "PENDING" | "APPROVED" | "REJECTED" }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function approvePendingEntry(args: {
  companyId: string;
  pendingId: string;
  reviewerId: string;
  note?: string;
  ip?: string | null;
}): Promise<{ ok: true; entryId: string; entryNo: number; hash: string }> {
  const pending = await prisma.pendingJournalEntry.findFirst({
    where: { id: args.pendingId, companyId: args.companyId },
  });
  if (!pending) throw new IntegrationError("NOT_FOUND", "找不到待批核分錄");
  if (pending.status === "REJECTED") {
    throw new IntegrationError("VALIDATION", "此分錄已被拒絕");
  }
  if (pending.status === "APPROVED" && pending.postedEntryId) {
    const posted = await prisma.journalEntry.findUniqueOrThrow({
      where: { id: pending.postedEntryId },
      select: { id: true, entryNo: true, hash: true },
    });
    return { ok: true, entryId: posted.id, entryNo: posted.entryNo, hash: posted.hash };
  }
  const payload = pending.payload as unknown as PendingPayload;
  const input = payload.input;
  let posted;
  try {
    posted = await postEntry({
      companyId: args.companyId,
      userId: args.reviewerId,
      entryDate: input.entryDate,
      description: input.description,
      lines: payload.resolvedLines,
      ip: args.ip ?? null,
      sourceSystem: pending.sourceSystem,
      sourceEntryId: pending.sourceEntryId,
      sourceType: input.sourceType ?? null,
      sourceNumber: input.sourceNumber ?? null,
      externalActor: pending.submittedByExternal,
      partyId: payload.partyId,
      emitEvent: false,
    });
  } catch (e) {
    mapPostingError(e);
  }
  await prisma.$transaction(async (tx) => {
    await tx.pendingJournalEntry.update({
      where: { id: pending.id },
      data: {
        status: "APPROVED",
        reviewedById: args.reviewerId,
        reviewNote: args.note?.trim() || null,
        postedEntryId: posted.entryId,
        reviewedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        companyId: args.companyId,
        userId: args.reviewerId,
        action: "INTEGRATION_JOURNAL_APPROVE",
        entity: "PendingJournalEntry",
        entityId: pending.id,
        details: {
          sourceEntryId: pending.sourceEntryId,
          entryNo: posted.entryNo,
          hash: posted.hash,
        },
        ip: args.ip ?? null,
        sourceSystem: pending.sourceSystem,
        externalActor: pending.submittedByExternal,
        externalEntityId: pending.sourceEntryId,
      },
    });
    await emitIntegrationEvent(tx, {
      companyId: args.companyId,
      eventType: "journal.approved",
      entity: "JournalEntry",
      entityId: posted.entryId,
      payload: {
        entryId: posted.entryId,
        entryNo: posted.entryNo,
        hash: posted.hash,
        prevHash: posted.prevHash,
        sourceSystem: pending.sourceSystem,
        sourceEntryId: pending.sourceEntryId,
        sourceNumber: input.sourceNumber ?? null,
      },
    });
  });
  return { ok: true, entryId: posted.entryId, entryNo: posted.entryNo, hash: posted.hash };
}

export async function rejectPendingEntry(args: {
  companyId: string;
  pendingId: string;
  reviewerId: string;
  note?: string;
  ip?: string | null;
}): Promise<{ ok: true }> {
  const pending = await prisma.pendingJournalEntry.findFirst({
    where: { id: args.pendingId, companyId: args.companyId },
  });
  if (!pending) throw new IntegrationError("NOT_FOUND", "找不到待批核分錄");
  if (pending.status === "APPROVED") {
    throw new IntegrationError("VALIDATION", "已批核的分錄不可拒絕");
  }
  await prisma.$transaction(async (tx) => {
    await tx.pendingJournalEntry.update({
      where: { id: pending.id },
      data: {
        status: "REJECTED",
        reviewedById: args.reviewerId,
        reviewNote: args.note?.trim() || null,
        reviewedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        companyId: args.companyId,
        userId: args.reviewerId,
        action: "INTEGRATION_JOURNAL_REJECT",
        entity: "PendingJournalEntry",
        entityId: pending.id,
        details: { sourceEntryId: pending.sourceEntryId, note: args.note ?? null },
        ip: args.ip ?? null,
        sourceSystem: pending.sourceSystem,
        externalActor: pending.submittedByExternal,
        externalEntityId: pending.sourceEntryId,
      },
    });
    await emitIntegrationEvent(tx, {
      companyId: args.companyId,
      eventType: "journal.rejected",
      entity: "PendingJournalEntry",
      entityId: pending.id,
      payload: {
        pendingId: pending.id,
        sourceSystem: pending.sourceSystem,
        sourceEntryId: pending.sourceEntryId,
        note: args.note ?? null,
      },
    });
  });
  return { ok: true };
}

export async function voidIntegrationJournalEntry(
  client: IntegrationClient,
  sourceEntryId: string,
  meta: { ip?: string | null },
): Promise<{ ok: true; alreadyVoid: boolean; entryId: string; entryNo: number }> {
  const entry = await prisma.journalEntry.findFirst({
    where: {
      companyId: client.companyId,
      sourceSystem: "claudecode",
      sourceEntryId,
    },
    select: { id: true, entryNo: true, status: true },
  });
  if (!entry) {
    throw new IntegrationError(
      "NOT_FOUND",
      `找不到來源分錄 ${sourceEntryId}`,
    );
  }
  if (entry.status === "VOID") {
    return {
      ok: true,
      alreadyVoid: true,
      entryId: entry.id,
      entryNo: entry.entryNo,
    };
  }
  const actorUserId = await resolveIntegrationActorUserId(client.companyId);
  await voidEntry({
    companyId: client.companyId,
    userId: actorUserId,
    entryId: entry.id,
    ip: meta.ip ?? null,
    sourceSystem: "claudecode",
    sourceEntryId,
    externalActor: client.externalActor,
  });
  return {
    ok: true,
    alreadyVoid: false,
    entryId: entry.id,
    entryNo: entry.entryNo,
  };
}
