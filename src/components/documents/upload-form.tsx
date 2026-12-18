"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

import { finishUploadAction, startUploadAction } from "@/app/(app)/documents/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { isAllowedMimeType, MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";
import { AUDIENCE_LABEL, DOCUMENT_TYPE_LABEL, type DocumentType } from "@/lib/documents/types";
import { createClient } from "@/lib/supabase/client";

type Audience = "investor" | "lender" | "internal";

/**
 * Uploads one file. The browser sends it straight to the quarantine bucket with a one-time
 * signed upload URL from the server, then asks the server to check and scan it. The server
 * re-checks everything (type by content, size, malware); the checks here only save a wasted
 * upload. Status messages are announced to screen readers.
 */
export function UploadForm({
  entityId,
  dealId,
  requestId = null,
  docType,
  docTypes,
  audiences = ["investor"],
  versionOf = null,
  label = "Upload a file",
}: {
  entityId: string;
  dealId: string | null;
  requestId?: string | null;
  /** Fixed type (uploading into a request). */
  docType?: DocumentType;
  /** Or let the uploader choose. */
  docTypes?: readonly DocumentType[];
  audiences?: readonly Audience[];
  versionOf?: string | null;
  label?: string;
}) {
  const id = useId();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean | "info"; message: string } | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const file = fileRef.current?.files?.[0];
    if (!file) return setResult({ ok: false, message: "Choose a file first." });
    if (file.size > MAX_UPLOAD_BYTES) return setResult({ ok: false, message: "That file is larger than 25 MB." });
    const mimeType = file.type === "image/jpg" ? "image/jpeg" : file.type;
    if (!isAllowedMimeType(mimeType)) return setResult({ ok: false, message: "Upload a PDF, JPEG or PNG." });

    setBusy(true);
    setResult({ ok: "info", message: "Uploading…" });
    try {
      const started = await startUploadAction({
        entityId,
        dealId,
        requestId,
        docType: (docType ?? form.get("docType")) as DocumentType,
        audience: (form.get("audience") ?? audiences[0]) as Audience,
        fileName: file.name,
        mimeType,
        sizeBytes: file.size,
        versionOf,
      });
      if (!started.ok) return setResult({ ok: false, message: started.message });

      const { error } = await createClient().storage.from("quarantine").uploadToSignedUrl(started.path, started.token, file, { contentType: mimeType });
      if (error) return setResult({ ok: false, message: "The upload didn't finish. Check your connection and try again." });

      setResult({ ok: "info", message: "Checking the file for viruses…" });
      const outcome = await finishUploadAction(started.documentId);
      if (outcome.status === "clean") {
        setResult({ ok: true, message: "Uploaded. Thank you." });
        formEl.reset();
      } else if (outcome.status === "infected") {
        setResult({ ok: false, message: "This file was blocked because our virus scan flagged it. Please send a different copy." });
      } else if (outcome.status === "rejected" || outcome.status === "pending") {
        setResult({ ok: outcome.status === "pending" ? "info" : false, message: outcome.message });
      } else {
        setResult({ ok: false, message: "The upload couldn't be found. Please try again." });
      }
      router.refresh();
    } catch {
      setResult({ ok: false, message: "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-label={label} noValidate>
      {!docType && docTypes && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-type`}>Document type</Label>
          <NativeSelect id={`${id}-type`} name="docType" defaultValue={docTypes[0]}>
            {docTypes.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {audiences.length > 1 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-audience`}>Who it&apos;s for</Label>
          <NativeSelect id={`${id}-audience`} name="audience" defaultValue={audiences[0]}>
            {audiences.map((a) => (
              <option key={a} value={a}>
                {AUDIENCE_LABEL[a]}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-file`}>{label}</Label>
        <input
          id={`${id}-file`}
          ref={fileRef}
          type="file"
          name="file"
          required
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          aria-describedby={`${id}-hint`}
          className="min-h-11 rounded-md border bg-background px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm"
        />
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          PDF, JPEG or PNG, up to 25 MB.
        </p>
      </div>
      <Button type="submit" size="sm" disabled={busy} aria-disabled={busy} className="w-fit">
        {busy ? "Uploading…" : "Upload"}
      </Button>
      {result && <Alert variant={result.ok === "info" ? "default" : result.ok ? "success" : "destructive"}>{result.message}</Alert>}
    </form>
  );
}
