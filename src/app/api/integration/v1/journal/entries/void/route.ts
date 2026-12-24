import { NextRequest, NextResponse } from "next/server";
import { withIntegration, parseJsonBody } from "@/server/integration/http";
import { voidJournalSchema } from "@/server/integration/schemas";
import { IntegrationError } from "@/server/integration/errors";
import { voidIntegrationJournalEntry } from "@/server/integration/service";
import { dispatchPendingEvents } from "@/server/integration/events";


export async function POST(req: NextRequest) {
  return withIntegration(req, async ({ client, rawBody, ip }) => {
    const parsed = voidJournalSchema.safeParse(parseJsonBody(rawBody));
    if (!parsed.success) {
      throw new IntegrationError("VALIDATION", parsed.error.issues.map((i) => i.message).join("; "));
    }
    const result = await voidIntegrationJournalEntry(client, parsed.data.sourceEntryId, { ip });
    void dispatchPendingEvents().catch(() => {});
    return NextResponse.json(result);
  });
}
