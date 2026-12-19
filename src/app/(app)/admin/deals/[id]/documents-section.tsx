import Link from "next/link";

import { ActionButton } from "@/components/action-form";
import { DocumentList, type ListedDocument } from "@/components/documents/document-list";
import { RequestDocumentForm } from "@/components/documents/request-form";
import { RequestList } from "@/components/documents/request-list";
import { UploadForm } from "@/components/documents/upload-form";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/deals/metrics";
import { DOCUMENT_TYPES, isSensitiveDocumentType } from "@/lib/documents/types";
import { EXTRACTION_DOC_TYPE_LABEL } from "@/lib/extractions/fields";
import { receiptsForDocuments } from "@/lib/server/acknowledgments";
import { listRequestsForDeal } from "@/lib/server/document-requests";
import { listDealDocuments } from "@/lib/server/documents";
import { listDealExtractions } from "@/lib/server/extractions";

import { requestDealDocument } from "../../../deals/[id]/actions";
import { purgeDocumentAction, setLegalHoldAction, setVisibleAction } from "../../documents/actions";

/**
 * Admin documents for one deal: every audience including internal (the internal-docs bucket,
 * admins only), the visible-to-investor switch, legal hold, purging a W-9 or proof of funds
 * that shows full numbers, estimated closing statement receipts, and the deal's requests.
 */
export async function AdminDealDocuments({ dealId, entityId, now }: { dealId: string; entityId: string; now: Date }) {
  await requireRole("admin");
  const [documents, requests, extractions] = await Promise.all([listDealDocuments(dealId), listRequestsForDeal(dealId), listDealExtractions(dealId)]);
  const estimates = documents.filter((d) => d.doc_type === "estimated_closing_statement").map((d) => d.id);
  const receipts = await receiptsForDocuments(estimates);

  const controls = (doc: ListedDocument) => (
    <div className="flex flex-wrap gap-2">
      {doc.audience === "investor" && doc.scan_status === "clean" && (
        <ActionButton
          action={setVisibleAction.bind(null, doc.id, !doc.visible_to_investor)}
          label={doc.visible_to_investor ? "Hide from investor" : "Make visible to investor"}
          pendingLabel="Saving…"
          variant={doc.visible_to_investor ? "outline" : "default"}
        />
      )}
      <ActionButton
        action={setLegalHoldAction.bind(null, doc.id, !doc.legal_hold)}
        label={doc.legal_hold ? "Lift legal hold" : "Place legal hold"}
        pendingLabel="Saving…"
      />
      {isSensitiveDocumentType(doc.doc_type) && !doc.legal_hold && (
        <ActionButton action={purgeDocumentAction.bind(null, doc.id)} label="Purge: shows full numbers" pendingLabel="Purging…" variant="destructive" />
      )}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        <Card aria-labelledby="admin-documents">
          <CardHeader>
            <CardTitle id="admin-documents">Documents</CardTitle>
            <CardDescription>
              Internal files go to a separate bucket that investor rules can never read. Investor files stay hidden until you make them visible, and only after they pass the virus scan.
            </CardDescription>
          </CardHeader>
          <DocumentList documents={documents} audience="staff" emptyText="No documents yet." controls={controls} />
        </Card>
        <Card aria-labelledby="admin-extractions">
          <CardHeader>
            <CardTitle id="admin-extractions">AI extractions</CardTitle>
            <CardDescription>Closing statements and appraisals are read after they pass the virus scan. Nothing reaches investors until you approve it.</CardDescription>
          </CardHeader>
          {extractions.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {extractions.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/extractions/${x.id}`} className="min-h-6 underline underline-offset-4">
                    {EXTRACTION_DOC_TYPE_LABEL[x.doc_type_detected]} · {x.document?.file_name}
                  </Link>
                  <span className="text-muted-foreground">
                    {x.status === "approved" ? "approved" : x.status === "rejected" ? "rejected" : x.validation_status === "failed" ? "checks fail" : "waiting for review"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {estimates.length > 0 && (
          <Card aria-labelledby="receipts-title">
            <CardHeader>
              <CardTitle id="receipts-title">Estimated closing statement receipts</CardTitle>
            </CardHeader>
            {receipts.length > 0 ? (
              <ul className="flex flex-col gap-1 text-sm">
                {receipts.map((r) => (
                  <li key={`${r.document_id}-${r.accepted_at}`}>
                    {r.profiles?.full_name ?? "Investor"} signed &ldquo;{r.signature_name}&rdquo; for version {r.version} of {r.document?.file_name ?? "the statement"} on{" "}
                    {formatDate(r.accepted_at)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Not signed yet. Make the statement visible so the investor can sign for it.</p>
            )}
          </Card>
        )}
      </div>
      <div className="flex flex-col gap-6">
        <Card aria-labelledby="admin-upload">
          <CardHeader>
            <CardTitle id="admin-upload">Upload a document</CardTitle>
          </CardHeader>
          <UploadForm entityId={entityId} dealId={dealId} docTypes={DOCUMENT_TYPES} audiences={["investor", "internal", "lender"]} />
        </Card>
        <Card aria-labelledby="admin-deal-requests">
          <CardHeader>
            <CardTitle id="admin-deal-requests">Document requests</CardTitle>
            <CardDescription>Review submitted items on the Requests page.</CardDescription>
          </CardHeader>
          <RequestList requests={requests} canUpload={false} emptyText="Nothing requested yet." now={now} />
          <div className="border-t pt-4">
            <RequestDocumentForm action={requestDealDocument.bind(null, dealId)} docTypes={DOCUMENT_TYPES} idPrefix="admin-deal-request" />
          </div>
        </Card>
      </div>
    </div>
  );
}
