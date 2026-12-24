import { prisma } from "@/server/db";
import {
  decryptIntegrationSecret,
  safeEqualHex,
  sha256Hex,
  signIntegrationRequest,
} from "@/server/integration/crypto";
import { IntegrationError } from "@/server/integration/errors";

export type IntegrationRequestLike = {
  headers: Headers;
  method: string;
  nextUrl: { pathname: string };
};

export type IntegrationClient = {
  apiClientId: string;
  keyId: string;
  name: string;
  companyId: string;
  companyName: string;
  companyCode: string;
  externalCompanyCode: string | null;
  webhookUrl: string | null;
  externalActor: string | null;
};

const MAX_SKEW_SECONDS = 300;

export function parseApiKeyHeader(
  header: string | null,
): { keyId: string; secret: string } | null {
  if (!header) return null;
  const token = header.replace(/^Bearer\s+/i, "").trim();
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  return { keyId: token.slice(0, dot), secret: token.slice(dot + 1) };
}

/**
 * Verify an integration API request.
 * Headers required:
 *   Authorization: Bearer <keyId>.<secret>
 *   x-timestamp: unix seconds (within ±300s)
 *   x-signature: hex HMAC-SHA256(secret, `${ts}\n${METHOD}\n${path}\n${sha256(body)}`)
 * Optional: x-external-actor (e.g. WhatsApp phone / group id)
 */
export async function authenticateIntegrationRequest(
  req: IntegrationRequestLike,
  rawBody: Buffer | string,
): Promise<IntegrationClient> {
  const creds = parseApiKeyHeader(req.headers.get("authorization"));
  if (!creds) {
    throw new IntegrationError("UNAUTHORIZED", "Missing or invalid Authorization header");
  }
  const ts = req.headers.get("x-timestamp") ?? "";
  const sig = req.headers.get("x-signature") ?? "";
  if (!ts || !sig) {
    throw new IntegrationError("UNAUTHORIZED", "Missing x-timestamp or x-signature");
  }
  const tsNum = Number(ts);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > MAX_SKEW_SECONDS) {
    throw new IntegrationError("UNAUTHORIZED", "Stale or invalid timestamp");
  }

  const client = await prisma.apiClient.findUnique({
    where: { keyId: creds.keyId },
    include: {
      company: {
        select: {
          id: true,
          name: true,
          code: true,
          externalCompanyCode: true,
        },
      },
    },
  });
  if (!client || !client.active) {
    throw new IntegrationError("UNAUTHORIZED", "Unknown or disabled API client");
  }

  let secret: string;
  try {
    secret = decryptIntegrationSecret(client.secretEnc);
  } catch {
    throw new IntegrationError("INTERNAL", "API client secret cannot be decrypted");
  }
  if (secret !== creds.secret) {
    throw new IntegrationError("UNAUTHORIZED", "Invalid API secret");
  }

  const expected = signIntegrationRequest(secret, {
    method: req.method,
    path: req.nextUrl.pathname,
    timestamp: ts,
    bodyHash: sha256Hex(rawBody),
  });
  if (!safeEqualHex(sig, expected)) {
    throw new IntegrationError("UNAUTHORIZED", "Invalid request signature");
  }

  // Best-effort usage tracking (never block the request).
  void prisma.apiClient
    .update({ where: { id: client.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  return {
    apiClientId: client.id,
    keyId: client.keyId,
    name: client.name,
    companyId: client.company.id,
    companyName: client.company.name,
    companyCode: client.company.code,
    externalCompanyCode: client.company.externalCompanyCode,
    webhookUrl: client.webhookUrl,
    externalActor: req.headers.get("x-external-actor")?.trim() || null,
  };
}
