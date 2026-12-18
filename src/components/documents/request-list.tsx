import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/deals/metrics";
import {
  DOCUMENT_TYPE_LABEL,
  isSensitiveDocumentType,
  needsUpload,
  REDACTION_INSTRUCTIONS,
  REJECT_REASON_LABEL,
  REQUEST_STATUS_LABEL,
  type DocumentType,
  type RejectReason,
  type RequestStatus,
} from "@/lib/documents/types";

import { UploadForm } from "./upload-form";

export type ListedRequest = {
  id: string;
  entity_id: string;
  deal_id: string | null;
  doc_type: DocumentType;
  instructions: string | null;
  due_at: string | null;
  status: RequestStatus;
  reject_reason: RejectReason | null;
  reviewer_note: string | null;
};

/**
 * "Items needed": document requests with their status. Owners and co-owners upload into an
 * open or rejected request right here; viewers see the list read-only.
 */
export function RequestList({
  requests,
  canUpload,
  emptyText,
  now,
}: {
  requests: readonly ListedRequest[];
  canUpload: boolean;
  emptyText: string;
  /** Render time, from the page (keeps this component pure). */
  now: Date;
}) {
  if (requests.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="flex flex-col divide-y">
      {requests.map((r) => {
        const overdue = needsUpload(r.status) && r.due_at && Date.parse(r.due_at) < now.getTime();
        return (
          <li key={r.id} className="flex flex-col gap-3 py-3">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{DOCUMENT_TYPE_LABEL[r.doc_type]}</p>
                <Badge variant={r.status === "approved" ? "secondary" : needsUpload(r.status) ? "default" : "outline"}>{REQUEST_STATUS_LABEL[r.status]}</Badge>
                {overdue && <Badge variant="destructive">Overdue</Badge>}
              </div>
              {r.due_at && needsUpload(r.status) && <p className="text-sm text-muted-foreground">Due {formatDate(r.due_at)}</p>}
              {r.instructions && <p className="text-sm whitespace-pre-line">{r.instructions}</p>}
              {r.status === "rejected" && (
                <p className="text-sm text-destructive">
                  Not accepted{r.reject_reason ? ` (${REJECT_REASON_LABEL[r.reject_reason].toLowerCase()})` : ""}: {r.reviewer_note}
                </p>
              )}
              {isSensitiveDocumentType(r.doc_type) && needsUpload(r.status) && <p className="text-sm font-medium">{REDACTION_INSTRUCTIONS}</p>}
            </div>
            {canUpload && needsUpload(r.status) && (
              <UploadForm
                entityId={r.entity_id}
                dealId={r.deal_id}
                requestId={r.id}
                docType={r.doc_type}
                label={`Upload ${DOCUMENT_TYPE_LABEL[r.doc_type]}`}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
