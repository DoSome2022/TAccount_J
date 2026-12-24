/**
 * Integration crypto helpers:
 *  - API client secrets are encrypted at rest (AES-256-GCM)
 *  - Request signing / verification uses HMAC-SHA256
 *  - Webhook events are signed with the same per-client secret
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export type SecretBlob = { iv: string; tag: string; ciphertext: string };

function key(): Buffer {
  const raw = process.env.INTEGRATION_ENC_KEY || process.env.MFA_ENC_KEY;
  if (!raw) throw new Error("缺少 INTEGRATION_ENC_KEY（或 MFA_ENC_KEY）環境變數");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("INTEGRATION_ENC_KEY 必須是 32-byte base64");
  return buf;
}

export function encryptIntegrationSecret(secret: string): SecretBlob {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ct.toString("base64"),
  };
}

export function decryptIntegrationSecret(blob: unknown): string {
  const b = blob as SecretBlob;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(b.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(b.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(b.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function generateApiCredentials(): {
  keyId: string;
  secret: string;
  secretEnc: SecretBlob;
} {
  const keyId = `tacc_${randomBytes(8).toString("hex")}`;
  const secret = randomBytes(32).toString("base64url");
  return { keyId, secret, secretEnc: encryptIntegrationSecret(secret) };
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export type SignatureParts = {
  method: string;
  path: string;
  timestamp: string;
  bodyHash: string;
};

/** HMAC payload: `${timestamp}\n${METHOD}\n${path}\n${bodyHash}` */
export function integrationSigningPayload(parts: SignatureParts): string {
  return [
    parts.timestamp,
    parts.method.toUpperCase(),
    parts.path,
    parts.bodyHash,
  ].join("\n");
}

export function signIntegrationRequest(
  secret: string,
  parts: SignatureParts,
): string {
  return createHmac("sha256", secret)
    .update(integrationSigningPayload(parts))
    .digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function webhookSignaturePayload(timestamp: string, body: string): string {
  return `${timestamp}.${body}`;
}

export function signWebhookPayload(
  secret: string,
  timestamp: string,
  body: string,
): string {
  return createHmac("sha256", secret)
    .update(webhookSignaturePayload(timestamp, body))
    .digest("hex");
}
