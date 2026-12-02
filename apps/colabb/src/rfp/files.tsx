import React, { useEffect, useState } from "react";
import { ArrowLeft, Download, FileText, Upload, X } from "lucide-react";
import { api } from "../api";
import { Button } from "./ui";
import type { RfpFile } from "../../../api/src/shared/rfp";
export const fileSize = (bytes: number) =>
  bytes < 1048576
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1048576).toFixed(1)} MB`;
export function UploadFiles({
  rfpId,
  ensureDraft,
  purpose,
  files,
  onChange,
  onBusyChange,
  label = "Upload files",
}: {
  rfpId?: string;
  ensureDraft?: () => Promise<string>;
  purpose: "brief" | "proposal";
  files: RfpFile[];
  onChange: (f: RfpFile[]) => void;
  onBusyChange: (busy: boolean) => void;
  label?: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  async function pick(list: FileList | null) {
    if (!list || busy) return;
    const selected = Array.from(list);
    if (files.length + selected.length > 20) {
      setError(
        "You can attach up to 20 files. Remove a file before adding more.",
      );
      return;
    }
    if (selected.some((f) => f.size > 90 * 1024 * 1024)) {
      setError("Choose files no larger than 90 MB each.");
      return;
    }
    setBusy(true);
    setError("");
    const added: RfpFile[] = [];
    try {
      const id = rfpId || (await ensureDraft?.());
      if (!id) throw Error("Save the RFP draft before uploading.");
      for (const file of selected) {
        const body = new FormData();
        body.append("purpose", purpose);
        body.append("file", file);
        const result = await api<{ file: RfpFile }>(`/rfps/${id}/files`, {
          method: "POST",
          body,
        });
        added.push(result.file);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (added.length) onChange([...files, ...added]);
      setBusy(false);
    }
  }
  return (
    <div className="rfp-upload-control">
      <label className={`rfp-upload-button ${busy ? "is-busy" : ""}`}>
        <Upload size={18} />
        <span>{busy ? "Uploading…" : label}</span>
        <input
          aria-label={label}
          type="file"
          multiple
          accept=".pdf,.dwg,.dxf,.zip,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
          disabled={busy}
          onChange={(e) => {
            void pick(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export function Attachments({
  files,
  onRemove,
  onView,
  compact = false,
}: {
  files: RfpFile[];
  onRemove?: (id: string) => void;
  onView: (file: RfpFile) => void;
  compact?: boolean;
}) {
  return (
    <div className={`rfp-files ${compact ? "compact" : ""}`}>
      {files.map((file) => (
        <div className="rfp-file" key={file.id}>
          <FileText size={18} />
          <button
            type="button"
            className="rfp-file-name"
            onClick={() => onView(file)}
          >
            <strong>{file.name}</strong>
            <span>{fileSize(file.bytes)}</span>
          </button>
          {onRemove && (
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${file.name}`}
              onClick={() => onRemove(file.id)}
            >
              <X size={15} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
export function useFileViewer() {
  const [file, setFile] = useState<RfpFile | null>(null);
  const close = () => setFile(null);
  return {
    view: setFile,
    viewer: file ? (
      <div
        className="rfp-file-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={file.name}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      >
        <header>
          <Button autoFocus onClick={close}>
            <ArrowLeft size={18} />
            Back
          </Button>
          <strong>{file.name}</strong>
          <a className="btn" href={file.url} download={file.name}>
            <Download size={17} />
            Download
          </a>
          <button
            className="icon-button"
            onClick={close}
            aria-label="Close file viewer"
          >
            <X />
          </button>
        </header>
        {file.type.startsWith("image/") ? (
          <img src={`${file.url}?preview=1`} alt={file.name} />
        ) : file.type === "application/pdf" ? (
          <iframe src={`${file.url}?preview=1`} title={file.name} />
        ) : (
          <div className="rfp-download-fallback">
            <FileText size={48} />
            <h2>{file.name}</h2>
            <p>
              Download this document to open it in its original application.
            </p>
            <a className="btn primary" href={file.url} download={file.name}>
              Download file
            </a>
          </div>
        )}
      </div>
    ) : null,
  };
}
