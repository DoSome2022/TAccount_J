import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { dropbox, DropboxError } from "@/lib/dropbox";
import { companyDocsPath, safeFileName } from "@/lib/company-docs";
import { withIntegration } from "@/server/integration/http";
import { documentUploadMetaSchema } from "@/server/integration/schemas";
import { IntegrationError } from "@/server/integration/errors";
import { sha256Hex } from "@/server/integration/crypto";
import { dispatchPendingEvents } from "@/server/integration/events";


function pathSegment(v: string): string {
  return safeFileName(v).replace(/\s+/g, "-").toLowerCase();
}

export async function GET(req: NextRequest) {
  return withIntegration(req, async ({ client }) => {
    const documentType = req.nextUrl.searchParams.get("documentType");
    const documentNo = req.nextUrl.searchParams.get("documentNo");
    const documents = await prisma.documentRecord.findMany({
      where: {
        companyId: client.companyId,
        ...(documentType ? { documentType } : {}),
        ...(documentNo ? { documentNo } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        documentType: true,
        documentNo: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        sha256: true,
        dropboxPath: true,
        sourceSystem: true,
        sourceId: true,
        partyId: true,
        entryId: true,
        externalActor: true,
        createdAt: true,
      },
    });
    return NextResponse.json({ documents });
  });
}

export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    let form: FormData;
    try {
      const contentType = req.headers.get("content-type") ?? "";
      const parsed = new Request("http://integration.local/upload", {
        method: "POST",
        headers: { "content-type": contentType },
        body: new Uint8Array(rawBody),
      });
      form = await parsed.formData();
    } catch {
      throw new IntegrationError("VALIDATION", "Expected multipart/form-data body");
    }
    const f = form.get("file");
    if (!f || typeof f === "string") {
      throw new IntegrationError("VALIDATION", "Missing file field");
    }
    const file = f as File;
    const meta = documentUploadMetaSchema.safeParse({
      documentType: String(form.get("documentType") ?? ""),
      documentNo: String(form.get("documentNo") ?? "") || undefined,
      sourceId: String(form.get("sourceId") ?? "") || undefined,
      partyExternalId: String(form.get("partyExternalId") ?? "") || undefined,
      entrySourceId: String(form.get("entrySourceId") ?? "") || undefined,
      fileName: String(form.get("fileName") ?? "") || file.name || undefined,
    });
    if (!meta.success) {
      throw new IntegrationError("VALIDATION", meta.error.issues.map((i) => i.message).join("; "));
    }
    const m = meta.data;
    const fileName = safeFileName(m.fileName || file.name || "file");
    const buf = Buffer.from(await file.arrayBuffer());
    const sha256 = sha256Hex(buf);

    const existing = await prisma.documentRecord.findUnique({
      where: { companyId_sha256: { companyId: client.companyId, sha256 } },
    });
    if (existing) {
      return NextResponse.json({ document: existing, duplicate: true });
    }

    let partyId: string | null = null;
    if (m.partyExternalId) {
      const party = await prisma.party.findUnique({
        where: {
          companyId_externalId: {
            companyId: client.companyId,
            externalId: m.partyExternalId,
          },
        },
        select: { id: true },
      });
      if (!party) {
        throw new IntegrationError("NOT_FOUND", `找不到 Party ${m.partyExternalId}`);
      }
      partyId = party.id;
    }

    const rel = `${pathSegment(m.documentType)}/${m.documentNo ? pathSegment(m.documentNo) : "misc"}/${fileName}`;
    const dbxPath = dropbox.toDbxPath(companyDocsPath(client.companyCode, `documents/${rel}`));
    try {
      const res = await dropbox.content(
        "files/upload",
        { path: dbxPath, mode: "add", autorename: false, mute: false },
        new Uint8Array(buf),
      );
      if (!res.ok) {
        const text = await res.text();
        if (text.includes("conflict")) {
          throw new IntegrationError("DUPLICATE", "同名文件已存在");
        }
        throw new IntegrationError("INTERNAL", "文件上傳至雲端失敗");
      }
    } catch (e) {
      if (e instanceof IntegrationError) throw e;
      if (e instanceof DropboxError) {
        throw new IntegrationError(
          e.status === 409 ? "DUPLICATE" : "INTERNAL",
          e.message,
          e.status === 409 ? 409 : 500,
        );
      }
      throw e;
    }

    let entryId: string | null = null;
    if (m.entrySourceId) {
      const entry = await prisma.journalEntry.findFirst({
        where: {
          companyId: client.companyId,
          sourceSystem: "claudecode",
          sourceEntryId: m.entrySourceId,
        },
        select: { id: true },
      });
      if (!entry) {
        throw new IntegrationError("NOT_FOUND", `找不到來源分錄 ${m.entrySourceId}`);
      }
      entryId = entry.id;
    }

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.documentRecord.create({
        data: {
          companyId: client.companyId,
          documentType: m.documentType,
          documentNo: m.documentNo ?? null,
          fileName,
          mimeType: file.type || null,
          sizeBytes: buf.length,
          sha256,
          dropboxPath: dbxPath,
          sourceSystem: "claudecode",
          sourceId: m.sourceId ?? null,
          partyId,
          entryId,
          externalActor: client.externalActor,
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: client.companyId,
          action: "INTEGRATION_DOCUMENT_UPLOAD",
          entity: "DocumentRecord",
          entityId: created.id,
          details: {
            documentType: m.documentType,
            documentNo: m.documentNo ?? null,
            fileName,
            sha256,
            dropboxPath: dbxPath,
          },
          ip,
          sourceSystem: "claudecode",
          externalActor: client.externalActor,
          externalEntityId: m.sourceId ?? null,
        },
      });
      await tx.integrationEvent.create({
        data: {
          companyId: client.companyId,
          eventType: "document.uploaded",
          entity: "DocumentRecord",
          entityId: created.id,
          payload: {
            documentId: created.id,
            documentType: created.documentType,
            documentNo: created.documentNo,
            fileName: created.fileName,
            sha256: created.sha256,
            sourceSystem: "claudecode",
            sourceId: m.sourceId ?? null,
          },
        },
      });
      return created;
    });
    void dispatchPendingEvents().catch(() => {});
    return NextResponse.json(
      { document: record, duplicate: false },
      { status: 201 },
    );
  });
}
