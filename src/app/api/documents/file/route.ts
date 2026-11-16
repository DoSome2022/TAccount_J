import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { auth } from "@/auth";

const ROOT = path.join(process.cwd(), "data", "documents");

const MIME: Record<string, string> = {
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/** 單據下載：登入後才可讀取；檔案不在 public/，無法匿名直連 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const rel = (req.nextUrl.searchParams.get("path") || "").replace(/^\/+|\/+$/g, "");
  const full = path.resolve(ROOT, rel);

  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) {
    return NextResponse.json({ error: "invalid path" }, { status: 400 });
  }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const name = path.basename(full);
  const buf = await fs.promises.readFile(full);

  return new NextResponse(buf, {
    headers: {
      "Content-Type": MIME[path.extname(full).toLowerCase()] ?? "application/octet-stream",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
