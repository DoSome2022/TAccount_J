import { createHmac, timingSafeEqual } from "node:crypto";

export type BotAuthResult =
  | { ok: true; phone: string }
  | { ok: false; error: string; status: number };

/**
 * Service-to-service auth for the WhatsApp bot.
 * Signature payload: timestamp \n phone \n path \n depth \n limit
 * - Timestamp must be within 300s.
 * - Secret is server-side only (BOT_API_SECRET).
 */
export function verifyBotRequest(
  headers: Headers,
  path: string,
  depth: number,
  limit: number,
): BotAuthResult {
  const secret = process.env.BOT_API_SECRET;
  if (!secret) return { ok: false, error: "bot auth not configured", status: 503 };

  const ts = headers.get("x-bot-timestamp") ?? "";
  const sig = headers.get("x-bot-signature") ?? "";
  const phone = (headers.get("x-bot-phone") ?? "").replace(/\D/g, "");

  if (!ts || !sig) {
    return { ok: false, error: "missing bot auth headers", status: 401 };
  }

  const now = Math.floor(Date.now() / 1000);
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > 300) {
    return { ok: false, error: "stale bot request", status: 401 };
  }

  const payload = `${ts}\n${phone}\n${path}\n${depth}\n${limit}`;
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  const given = Buffer.from(sig, "hex");
  const want = Buffer.from(expected, "hex");

  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return { ok: false, error: "invalid bot signature", status: 401 };
  }

  return { ok: true, phone };
}
