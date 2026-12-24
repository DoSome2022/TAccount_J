import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { dropbox, DropboxError } from "@/lib/dropbox";
import { companyDocsPath, companyForSession, safeRelPath } from "@/lib/company-docs";

type Entry = { ".tag": string; name: string };

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const ctxCompany = await companyForSession(session);
  if (!ctxCompany) return NextResponse.json({ error: "no active company" }, { status: 403 });

  const rel = safeRelPath(req.nextUrl.searchParams.get("path") || "");
  if (rel === null) return NextResponse.json({ error: "invalid path" }, { status: 400 });
  const dbxPath = dropbox.toDbxPath(companyDocsPath(ctxCompany.companyCode, rel));

  try {
    let entries: Entry[] = [];
    let res = await dropbox.rpc<{ entries: Entry[]; has_more: boolean; cursor?: string }>(
      "files/list_folder",
      { path: dbxPath, recursive: false, include_deleted: false, limit: 2000 },
    );
    entries = entries.concat(res.entries);
    while (res.has_more && res.cursor) {
      res = await dropbox.rpc<{ entries: Entry[]; has_more: boolean; cursor?: string }>(
        "files/list_folder/continue",
        { cursor: res.cursor },
      );
      entries = entries.concat(res.entries);
    }
    const list = entries
      .filter((e) => e[".tag"] === "folder" || e[".tag"] === "file")
      .map((e) => ({ name: e.name, isDir: e[".tag"] === "folder" }));
    return NextResponse.json({ path: rel, entries: list });
  } catch (e) {
    if (e instanceof DropboxError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: e instanceof Error ? e.message : "error" }, { status: 500 });
  }
}
