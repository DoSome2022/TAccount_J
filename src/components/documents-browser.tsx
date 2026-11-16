"use client";

import { useEffect, useState } from "react";

type Entry = { name: string; isDir: boolean };

function encodePath(segments: string[]): string {
  return segments.map((s) => encodeURIComponent(s)).join("/");
}

export function DocumentsBrowser() {
  const [path, setPath] = useState<string[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loadedPath, setLoadedPath] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const pathKey = encodePath(path);
  const loading = loadedPath !== pathKey;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/documents/list?path=${pathKey}`)
      .then((res) => {
        if (!res.ok) throw new Error("讀取失敗");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setEntries(data.entries as Entry[]);
        setLoadedPath(pathKey);
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "讀取失敗");
        setEntries([]);
        setLoadedPath(pathKey);
      });
    return () => {
      cancelled = true;
    };
  }, [pathKey]);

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

      {loading && <p className="text-slate-500 text-sm">載入中…</p>}
      {error && <p className="text-red-600 text-sm">{error}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {folders.map((f) => (
          <button
            key={f.name}
            onClick={() => setPath([...path, f.name])}
            className="bg-white border border-slate-200 rounded-lg p-4 text-left hover:border-blue-400 hover:shadow-sm transition"
          >
            <div className="text-2xl">📁</div>
            <div className="text-sm font-medium text-slate-800 mt-1 break-all">{f.name}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {files.map((f) => {
          const href = `/api/documents/file?path=${encodePath([...path, f.name])}`;
          return (
            <a
              key={f.name}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white border border-slate-200 rounded-lg p-4 flex items-center gap-3 hover:border-blue-400 hover:shadow-sm transition"
            >
              <div className="text-2xl">📄</div>
              <div className="text-sm text-slate-800 break-all">{f.name}</div>
            </a>
          );
        })}
      </div>

      {!loading && folders.length === 0 && files.length === 0 && (
        <p className="text-slate-400 text-sm">（空資料夾）</p>
      )}
    </div>
  );
}
