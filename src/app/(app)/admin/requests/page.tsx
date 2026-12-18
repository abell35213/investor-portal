import type { Metadata } from "next";
import { Suspense } from "react";

import { RequestDocumentForm } from "@/components/documents/request-form";
import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/deals/metrics";
import { DOCUMENT_TYPE_LABEL, DOCUMENT_TYPES, isSensitiveDocumentType, SCAN_STATUS_LABEL } from "@/lib/documents/types";
import { listRequestsToReview } from "@/lib/server/document-requests";
import { createClient } from "@/lib/supabase/server";

import { createRequestAction } from "../documents/actions";
import { ReviewForms } from "./review-forms";

export const metadata: Metadata = { title: "Document requests · Admin" };

async function Requests() {
  await requireRole("admin");
  const supabase = await createClient();
  const [toReview, { data: entities }] = await Promise.all([
    listRequestsToReview(),
    supabase.from("investing_entities").select("id, legal_name").order("legal_name"),
  ]);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card aria-labelledby="review-title">
        <CardHeader>
          <CardTitle id="review-title">Waiting for review ({toReview.length})</CardTitle>
          <CardDescription>Open the upload, then approve it or tell the investor what to fix.</CardDescription>
        </CardHeader>
        {toReview.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to review.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {toReview.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 py-4">
                <div className="flex flex-col gap-1">
                  <p className="font-medium">
                    {DOCUMENT_TYPE_LABEL[r.doc_type]} · {r.entity?.legal_name}
                  </p>
                  <p className="text-sm text-muted-foreground">Submitted {formatDate(r.submitted_at)}</p>
                  {r.instructions && <p className="text-sm whitespace-pre-line">{r.instructions}</p>}
                  {isSensitiveDocumentType(r.doc_type) && (
                    <p className="text-sm font-medium">Check that SSN, EIN and account numbers are covered except the last 4. If not, reject it as &ldquo;Shows full numbers&rdquo; and purge the file.</p>
                  )}
                  <ul className="flex flex-col gap-1 text-sm">
                    {[...r.documents]
                      .sort((a, b) => b.version - a.version)
                      .map((d) => (
                        <li key={d.id} className="flex flex-wrap items-center gap-2">
                          {d.scan_status === "clean" ? (
                            <a href={`/api/documents/${d.id}/download`} className="min-h-6 underline underline-offset-4" rel="noreferrer">
                              {d.file_name}
                            </a>
                          ) : (
                            <span>{d.file_name}</span>
                          )}
                          <span className="text-muted-foreground">version {d.version}</span>
                          {d.scan_status !== "clean" && <Badge variant="destructive">{SCAN_STATUS_LABEL[d.scan_status]}</Badge>}
                        </li>
                      ))}
                  </ul>
                </div>
                <ReviewForms requestId={r.id} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card aria-labelledby="new-request-title">
        <CardHeader>
          <CardTitle id="new-request-title">Request from an entity</CardTitle>
          <CardDescription>For onboarding items such as a W-9, proof of funds or entity documents. Deal items are requested from the deal page.</CardDescription>
        </CardHeader>
        <RequestDocumentForm
          action={createRequestAction}
          docTypes={["w9", "proof_of_funds", "preapproval", "entity_document", ...DOCUMENT_TYPES.filter((t) => !["w9", "proof_of_funds", "preapproval", "entity_document"].includes(t))]}
          entities={(entities ?? []).map((e) => ({ id: e.id, name: e.legal_name }))}
          idPrefix="entity-request"
        />
      </Card>
    </div>
  );
}

export default function AdminRequestsPage() {
  return (
    <>
      <PageHeader title="Document requests" description="Review what investors uploaded, and ask for onboarding documents." />
      <Suspense fallback={<Loading />}>
        <Requests />
      </Suspense>
    </>
  );
}
