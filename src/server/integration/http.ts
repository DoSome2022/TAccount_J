import { NextRequest, NextResponse } from "next/server";
import { authenticateIntegrationRequest, type IntegrationClient } from "@/server/integration/auth";
import { toErrorResponse } from "@/server/integration/errors";

export async function readRawBody(req: NextRequest): Promise<Buffer> {
  const ab = await req.arrayBuffer();
  return Buffer.from(ab);
}

export async function withIntegration(
  req: NextRequest,
  handler: (args: {
    client: IntegrationClient;
    rawBody: Buffer;
    ip: string | null;
  }) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    const rawBody = await readRawBody(req);
    const client = await authenticateIntegrationRequest(req, rawBody);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
    return await handler({ client, rawBody, ip });
  } catch (error) {
    const { body, status } = toErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}

export function parseJsonBody(rawBody: Buffer): unknown {
  try {
    const text = rawBody.toString("utf8");
    return text ? JSON.parse(text) : {};
  } catch {
    return null;
  }
}
