"use client";

import { useEffect, useRef, useState } from "react";

type Entry = { name: string; isDir: boolean };

function encodePath(segments: string[]): string {
  return segments.map((s) => encodeURIComponent(s)).join("/");
}

export function DocumentsBrowser() {
  const [path, setPath] = useState<string[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const pathKey = encodePath(path);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/documents/list?path=${pathKey}`)
      .then((res) => {
        if (!res.ok) throw new Error("讀取失敗");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setEntries(data.entries as Entry[]);
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "讀取失敗");
        setEntries([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pathKey, tick]);

  async function api(url: string, init?: RequestInit) {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? body.message ?? "操作失敗");
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      setTick((t) => t + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗");
    } finally {
      setBusy(null);
    }
  }

  function createFolder() {
    const name = window.prompt("新資料夾名稱：");
    if (!name || !name.trim()) return;
    run("新增資料夾", () =>
      api("/api/documents/dir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pathKey, name: name.trim() }),
      }),
    );
  }

  function renameFolder(oldName: string) {
    const newName = window.prompt("新名稱：", oldName);
    if (!newName || !newName.trim() || newName.trim() === oldName) return;
    run("改名", () =>
      api("/api/documents/dir", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: encodePath([...path, oldName]), newName: newName.trim() }),
      }),
    );
  }

  function deleteFolder(name: string) {
    if (!window.confirm(`確定刪除資料夾「${name}」及入面所有檔案？`)) return;
    const target = encodePath([...path, name]);
    run("刪除資料夾", () =>
      api(`/api/documents/dir?path=${target}&recursive=true`, { method: "DELETE" }),
    );
  }

  function deleteFile(name: string) {
    if (!window.confirm(`確定刪除檔案「${name}」？`)) return;
    const target = encodePath([...path, name]);
    run("刪除檔案", () =>
      api(`/api/documents/file?path=${target}`, { method: "DELETE" }),
    );
  }

  function onUpload(file: File) {
    const form = new FormData();
    form.append("path", pathKey);
    form.append("file", file);
    run("上傳檔案", () => api("/api/documents/file", { method: "POST", body: form }));
  }

  const folders = entries.filter((e) => e.isDir);
  const files = entries.filter((e) => !e.isDir);

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center gap-1 text-sm">
        <button onClick={() => setPath([])} className="text-blue-600 hover:underline">
          根目錄
        </button>
        {path.map((seg, i) => (
          <span key={i} className="flex items-center gap-1">
            <span className="text-slate-400">/</span>
            <button
              onClick={() => setPath(path.slice(0, i + 1))}
              className="text-blue-600 hover:underline"
            >
              {seg}
            </button>
          </span>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={createFolder}
          disabled={busy !== null}
          className="rounded-lg bg-blue-600 text-white px-4 py-2 text-sm hover:bg-blue-700 disabled:opacity-50"
        >
          ＋ 新增資料夾
        </button>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy !== null}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
        >
          ⬆ 上傳檔案
        </button>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUpload(f);
            e.target.value = "";
          }}
        />
        {busy && <span className="text-sm text-slate-400">處理中…</span>}
      </div>

      {error && <p className="text-red-600 text-sm">{error}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {folders.map((f) => (
          <div
            key={f.name}
            className="bg-white border border-slate-200 rounded-lg p-3 hover:border-blue-400 transition"
          >
            <button onClick={() => setPath([...path, f.name])} className="w-full text-left">
              <div className="text-2xl">📁</div>
              <div className="text-sm font-medium text-slate-800 mt-1 break-all">{f.name}</div>
            </button>
            <div className="flex gap-3 mt-2 text-xs">
              <button
                onClick={() => renameFolder(f.name)}
                disabled={busy !== null}
                className="text-slate-500 hover:text-blue-600"
              >
                ✏️ 改名
              </button>
              <button
                onClick={() => deleteFolder(f.name)}
                disabled={busy !== null}
                className="text-slate-500 hover:text-red-600"
              >
                🗑️ 刪除
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {files.map((f) => {
          const href = `/api/documents/file?path=${encodePath([...path, f.name])}`;
          return (
            <div
              key={f.name}
              className="bg-white border border-slate-200 rounded-lg p-4 flex items-center gap-3 hover:border-blue-400 transition"
            >
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 flex-1"
              >
                <div className="text-2xl">📄</div>
                <div className="text-sm text-slate-800 break-all">{f.name}</div>
              </a>
              <button
                onClick={() => deleteFile(f.name)}
                disabled={busy !== null}
                className="text-slate-400 hover:text-red-600 text-sm"
              >
                🗑️
              </button>
            </div>
          );
        })}
      </div>

      {!loading && entries.length === 0 && !error && (
        <p className="text-slate-400 text-sm">（空資料夾）</p>
      )}
    </div>
  );
}
