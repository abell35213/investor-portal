import Link from "next/link";

import { requestDealDocument } from "@/app/(app)/deals/[id]/actions";
import { Alert } from "@/components/ui/alert";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CurrentUser } from "@/lib/auth/current-user";
import { DOCUMENT_TYPES, isSensitiveDocumentType, type DocumentType } from "@/lib/documents/types";
import { signedReceipts } from "@/lib/server/acknowledgments";
import { listRequestsForDeal } from "@/lib/server/document-requests";
import { listDealDocuments } from "@/lib/server/documents";
import { createClient } from "@/lib/supabase/server";

import { DocumentList } from "./document-list";
import { ReceiptForm } from "./receipt-form";
import { RequestDocumentForm } from "./request-form";
import { RequestList } from "./request-list";
import { UploadForm } from "./upload-form";

/** Document types staff upload from the deal room (agents never handle W-9 or proof of funds). */
const AGENT_DOC_TYPES: readonly DocumentType[] = DOCUMENT_TYPES.filter((t) => !isSensitiveDocumentType(t));

/**
 * The deal room's documents: the vault for this deal, its document requests and, for the
 * investor, the estimated closing statement receipt. Every read uses the user's session, so
 * investors get only clean, visible, investor-audience documents (RLS); internal files never
 * appear here for anyone but admins.
 */
export async function DealDocuments({ dealId, entityId, user, now }: { dealId: string; entityId: string | null; user: CurrentUser; now: Date }) {
  const [documents, requests] = await Promise.all([listDealDocuments(dealId), listRequestsForDeal(dealId)]);
  const investor = user.role === "investor";

  let canSign = false;
  let signed = new Set<string>();
  if (investor && entityId) {
    const supabase = await createClient();
    const { data: membership } = await supabase
      .from("entity_members")
      .select("role")
      .eq("entity_id", entityId)
      .eq("user_id", user.id)
      .maybeSingle();
    canSign = membership?.role === "owner" || membership?.role === "co_owner";
    signed = await signedReceipts(user.id);
  }
  // The newest clean version of each estimated closing statement, for the receipt.
  const latestEstimates = new Map<string, (typeof documents)[number]>();
  for (const d of documents) {
    if (d.doc_type !== "estimated_closing_statement" || d.scan_status !== "clean") continue;
    const seen = latestEstimates.get(d.version_group_id);
    if (!seen || seen.version < d.version) latestEstimates.set(d.version_group_id, d);
  }
  const toSign = canSign ? [...latestEstimates.values()].filter((d) => !signed.has(d.id)) : [];
  const signedByMe = [...latestEstimates.values()].filter((d) => signed.has(d.id));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        {toSign.map((d) => (
          <Card key={d.id} aria-labelledby={`receipt-${d.id}`} className="border-primary/50">
            <CardHeader>
              <CardTitle id={`receipt-${d.id}`}>Acknowledge your estimated closing statement</CardTitle>
              <CardDescription>
                Download and review the estimated closing statement below, then sign to confirm you received it.
              </CardDescription>
            </CardHeader>
            <a href={`/api/documents/${d.id}/download`} className="min-h-6 w-fit text-sm underline underline-offset-4" rel="noreferrer">
              Download {d.file_name}
            </a>
            <ReceiptForm documentId={d.id} version={d.version} />
          </Card>
        ))}
        {signedByMe.map((d) => (
          <Alert key={d.id} variant="success">
            You acknowledged receipt of the estimated closing statement ({d.file_name}, version {d.version}).
          </Alert>
        ))}
        <Card aria-labelledby="documents-title">
          <CardHeader>
            <CardTitle id="documents-title">Documents</CardTitle>
            <CardDescription>
              {investor
                ? "Your contract, closing statements, appraisal and other documents for this property. Links work for 60 seconds; every download is recorded."
                : "Documents on this deal. Investors see only investor documents that are visible and passed the virus scan."}
            </CardDescription>
          </CardHeader>
          <DocumentList
            documents={documents}
            audience={investor ? "investor" : "staff"}
            emptyText={investor ? "Your purchase contract will appear here after signing." : "No documents yet."}
          />
        </Card>
      </div>
      <div className="flex flex-col gap-6">
        <Card aria-labelledby="deal-requests-title">
          <CardHeader>
            <CardTitle id="deal-requests-title">Items needed for this property</CardTitle>
          </CardHeader>
          <RequestList requests={requests} canUpload={investor && canSign} emptyText="Nothing has been requested for this property." now={now} />
        </Card>
        {(user.role === "agent" || user.role === "admin") && (
          <>
            <Card aria-labelledby="request-doc-title">
              <CardHeader>
                <CardTitle id="request-doc-title">Request a document</CardTitle>
                <CardDescription>The investor&apos;s owners and co-owners get an email and see it under Items needed.</CardDescription>
              </CardHeader>
              <RequestDocumentForm
                action={requestDealDocument.bind(null, dealId)}
                docTypes={user.role === "admin" ? DOCUMENT_TYPES : AGENT_DOC_TYPES}
                idPrefix="deal-request"
              />
            </Card>
            <Card aria-labelledby="upload-doc-title">
              <CardHeader>
                <CardTitle id="upload-doc-title">Upload a document</CardTitle>
                <CardDescription>
                  {user.role === "admin" ? (
                    <>
                      Internal files and the visible-to-investor switch are on the{" "}
                      <Link href={`/admin/deals/${dealId}`} className="underline underline-offset-4">
                        admin deal page
                      </Link>
                      .
                    </>
                  ) : (
                    "An admin reviews and makes investor documents visible."
                  )}
                </CardDescription>
              </CardHeader>
              {entityId && <UploadForm entityId={entityId} dealId={dealId} docTypes={AGENT_DOC_TYPES} audiences={["investor", "lender"]} />}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
