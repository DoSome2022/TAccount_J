import { DocumentsBrowser } from "@/components/documents-browser";

export default function DocumentsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">單據</h1>
        <p className="text-sm text-slate-500 mt-1">
          瀏覽單據檔案，撳資料夾逐層入，撳文件即可開啟。
        </p>
      </div>
      <DocumentsBrowser />
    </div>
  );
}
