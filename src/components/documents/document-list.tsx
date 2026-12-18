import { Download, FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/deals/metrics";
import { AUDIENCE_LABEL, DOCUMENT_TYPE_LABEL, SCAN_STATUS_LABEL, type DocumentAudience, type DocumentType, type ScanStatus } from "@/lib/documents/types";

export type ListedDocument = {
  id: string;
  doc_type: DocumentType;
  audience: DocumentAudience;
  file_name: string;
  version: number;
  version_group_id: string;
  scan_status: ScanStatus;
  visible_to_investor: boolean;
  legal_hold: boolean;
  created_at: string;
};

function groupVersions<T extends ListedDocument>(docs: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const d of docs) groups.set(d.version_group_id, [...(groups.get(d.version_group_id) ?? []), d]);
  return [...groups.values()]
    .map((list) => [...list].sort((a, b) => b.version - a.version))
    .map((sorted) => ({ latest: sorted[0], older: sorted.slice(1) }))
    .sort((a, b) => Date.parse(b.latest.created_at) - Date.parse(a.latest.created_at));
}

function DownloadLink({ doc, children }: { doc: ListedDocument; children: React.ReactNode }) {
  if (doc.scan_status !== "clean") return <span>{children}</span>;
  // A plain link: the route checks permission, logs the view and redirects to a 60-second URL.
  return (
    <a href={`/api/documents/${doc.id}/download`} className="inline-flex min-h-6 items-center gap-1 underline underline-offset-4" rel="noreferrer">
      {children}
      <Download className="size-3.5" aria-hidden="true" />
      <span className="sr-only">(download)</span>
    </a>
  );
}

/**
 * Documents grouped by version: the newest version of each document, with earlier versions
 * underneath. Investors only ever receive clean, visible, investor-audience rows (RLS);
 * staff also see each file's audience and scan status.
 */
export function DocumentList({
  documents,
  audience,
  emptyText,
  controls,
}: {
  documents: readonly ListedDocument[];
  audience: "investor" | "staff";
  emptyText: string;
  /** Admin controls rendered under each document's newest version. */
  controls?: (doc: ListedDocument) => React.ReactNode;
}) {
  if (documents.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="flex flex-col divide-y">
      {groupVersions(documents).map(({ latest, older }) => (
        <li key={latest.version_group_id} className="flex flex-col gap-2 py-3">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
            <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-medium">{DOCUMENT_TYPE_LABEL[latest.doc_type]}</p>
              <p className="text-sm break-all">
                <DownloadLink doc={latest}>{latest.file_name}</DownloadLink>
              </p>
              <p className="text-sm text-muted-foreground">
                {latest.version > 1 ? `Version ${latest.version} · ` : ""}Added {formatDate(latest.created_at)}
              </p>
              {audience === "staff" && (
                <div className="flex flex-wrap gap-1">
                  <Badge variant={latest.audience === "internal" ? "destructive" : "outline"}>{AUDIENCE_LABEL[latest.audience]}</Badge>
                  <Badge variant={latest.scan_status === "clean" ? "secondary" : "destructive"}>{SCAN_STATUS_LABEL[latest.scan_status]}</Badge>
                  {latest.audience === "investor" && <Badge variant="outline">{latest.visible_to_investor ? "Visible to investor" : "Hidden from investor"}</Badge>}
                  {latest.legal_hold && <Badge variant="destructive">Legal hold</Badge>}
                </div>
              )}
            </div>
          </div>
          {controls && <div className="pl-7">{controls(latest)}</div>}
          {older.length > 0 && (
            <details className="pl-7 text-sm">
              <summary className="min-h-6 cursor-pointer">Earlier versions ({older.length})</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {older.map((d) => (
                  <li key={d.id} className="flex flex-col gap-1">
                    <span>
                      Version {d.version}: <DownloadLink doc={d}>{d.file_name}</DownloadLink>, added {formatDate(d.created_at)}
                    </span>
                    {controls && controls(d)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
