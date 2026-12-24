/**
 * Read-only document tree for the WhatsApp bot.
 * Auth: HMAC service token (see src/lib/bot-auth.ts).
 * Data: Dropbox app folder via src/lib/dropbox.ts.
 *
 * GET /api/bot/documents/tree?path=&depth=3&limit=200
 */
import { connection, NextRequest, NextResponse } from "next/server";
import { dropbox, DropboxError } from "@/lib/dropbox";
import { verifyBotRequest } from "@/lib/bot-auth";

// cacheComponents：此 route 必須每個請求即時執行。
export const instant = false;

const MAX_RAW_ENTRIES = 5000;

type DbxEntry = {
  ".tag": string;
  name: string;
  path_display?: string;
  path_lower?: string;
  size?: number;
  server_modified?: string;
};

function clampInt(value: string | null, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

/** Sanitize a user-supplied relative path. Returns null for traversal attempts. */
function safePath(raw: string): string | null {
  const p = raw.replace(/^\/+|\/+$/g, "");
  if (!p) return "";
  const parts = p.split("/").filter(Boolean);
  if (parts.some((part) => part === "." || part === "..")) return null;
  return parts.join("/");
}

export async function GET(req: NextRequest) {
  await connection();

  const path = safePath(req.nextUrl.searchParams.get("path") ?? "");
  if (path === null) {
    return NextResponse.json({ error: "invalid path" }, { status: 400 });
  }
  const depth = clampInt(req.nextUrl.searchParams.get("depth"), 3, 1, 6);
  const limit = clampInt(req.nextUrl.searchParams.get("limit"), 200, 1, 500);

  const auth = verifyBotRequest(req.headers, path, depth, limit);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const root = dropbox.toDbxPath(path);
    let res = await dropbox.rpc<{
      entries: DbxEntry[];
      has_more: boolean;
      cursor?: string;
    }>("files/list_folder", {
      path: root,
      recursive: true,
      include_deleted: false,
      limit: 2000,
    });

    const raw: DbxEntry[] = [...res.entries];
    let scanTruncated = false;
    while (res.has_more && res.cursor && raw.length < MAX_RAW_ENTRIES) {
      res = await dropbox.rpc<{
        entries: DbxEntry[];
        has_more: boolean;
        cursor?: string;
      }>("files/list_folder/continue", { cursor: res.cursor });
      raw.push(...res.entries);
    }
    if (raw.length > MAX_RAW_ENTRIES) {
      raw.length = MAX_RAW_ENTRIES;
      scanTruncated = true;
    }
    if (res.has_more) scanTruncated = true;

    const rootParts = path.split("/").filter(Boolean);
    const rootLower = rootParts.join("/").toLowerCase();

    const entries = raw
      .filter((e) => e[".tag"] === "folder" || e[".tag"] === "file")
      .map((e) => {
        const display = String(e.path_display ?? e.path_lower ?? "").replace(/^\/+/, "");
        const lower = String(e.path_lower ?? e.path_display ?? "")
          .replace(/^\/+/, "")
          .toLowerCase();
        if (!display || !lower) return null;
        if (path && (lower === rootLower || !lower.startsWith(rootLower + "/"))) return null;

        const displayParts = display.split("/").filter(Boolean);
        const relParts = path ? displayParts.slice(rootParts.length) : displayParts;
        const rel = relParts.join("/");
        if (!rel) return null;

        return {
          path: rel,
          name: e.name,
          isDir: e[".tag"] === "folder",
          size: typeof e.size === "number" ? e.size : null,
          modified: e.server_modified ?? null,
          depth: relParts.length,
        };
      })
      .filter((e): e is NonNullable<typeof e> => !!e && e.depth <= depth)
      .sort((a, b) =>
        a.isDir === b.isDir ? a.path.localeCompare(b.path) : a.isDir ? -1 : 1,
      );

    const truncated = entries.length > limit;
    return NextResponse.json({
      root: path,
      depth,
      total: entries.length,
      truncated,
      scan_truncated: scanTruncated,
      entries: truncated ? entries.slice(0, limit) : entries,
    });
  } catch (e) {
    console.error("[bot/documents/tree]", e);
    if (e instanceof DropboxError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return NextResponse.json({ error: "tree failed" }, { status: 500 });
  }
}
