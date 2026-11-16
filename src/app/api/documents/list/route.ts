import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { auth } from "@/auth";

// 單據存放於 data/documents（不入 git、不入 Docker image），僅能透過此 API 存取
const ROOT = path.join(process.cwd(), "data", "documents");
const collator = new Intl.Collator("zh-Hant", { numeric: true });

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
  if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const entries = fs.readdirSync(full, { withFileTypes: true })
    .filter((d) => d.name !== ".DS_Store")
    .map((d) => ({ name: d.name, isDir: d.isDirectory() }))
    .sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return collator.compare(a.name, b.name);
    });

  return NextResponse.json({ path: rel, entries });
}
