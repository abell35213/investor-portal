import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/components/action-form";
import { Loading, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/deals/metrics";
import { AUDIENCE_LABEL, DOCUMENT_TYPE_LABEL } from "@/lib/documents/types";
import { EXTRACTION_DOC_TYPE_LABEL } from "@/lib/extractions/fields";
import { errorMessage } from "@/lib/extractions/messages";
import { listExtractions, type ExtractionSummary } from "@/lib/server/extractions";

import { requeueAction } from "./actions";
import { ToleranceForm } from "./tolerance-form";

export const metadata: Metadata = { title: "Extractions · Admin" };

/** "Run again" starts the extraction in after(). */
export const maxDuration = 300;

function ExtractionRow({ e }: { e: ExtractionSummary }) {
  return (
    <li className="flex flex-col gap-1 py-3">
      <Link href={`/admin/extractions/${e.id}`} className="min-h-6 font-medium underline underline-offset-4">
        {EXTRACTION_DOC_TYPE_LABEL[e.doc_type_detected]} · {e.document?.file_name ?? "document"}
      </Link>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {e.document && <span>{AUDIENCE_LABEL[e.document.audience]} document</span>}
        <span>Read {formatDate(e.created_at)}</span>
        {e.status === "needs_review" && e.validation_status === "failed" && <Badge variant="destructive">Checks fail</Badge>}
        {e.status === "needs_review" && e.validation_status === "passed" && <Badge variant="outline">Checks pass</Badge>}
        {e.status === "approved" && <Badge>Approved {e.reviewed_at ? formatDate(e.reviewed_at) : ""}</Badge>}
        {e.status === "rejected" && <Badge variant="outline">Rejected</Badge>}
      </div>
    </li>
  );
}

async function Extractions() {
  await requireRole("admin");
  const { toReview, recent, jobs, queued, monthCostUsd, toleranceCents } = await listExtractions();
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-6">
        <Card aria-labelledby="to-review-title">
          <CardHeader>
            <CardTitle id="to-review-title">Waiting for review ({toReview.length})</CardTitle>
            <CardDescription>
              Check each value against the document. An extraction with a failing check can&rsquo;t be approved until the highlighted fields are corrected.
            </CardDescription>
          </CardHeader>
          {toReview.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to review.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {toReview.map((e) => (
                <ExtractionRow key={e.id} e={e} />
              ))}
            </ul>
          )}
        </Card>

        <Card aria-labelledby="failed-title">
          <CardHeader>
            <CardTitle id="failed-title">Couldn&rsquo;t be read ({jobs.length})</CardTitle>
            <CardDescription>{queued > 0 ? `${queued} more in the queue.` : "Nothing else in the queue."}</CardDescription>
          </CardHeader>
          {jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No failed extractions.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {jobs.map((d) => (
                <li key={d.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">
                      {DOCUMENT_TYPE_LABEL[d.doc_type]} · {d.file_name}
                    </p>
                    <p className="text-sm text-muted-foreground">{errorMessage(d.extraction_error_code)}</p>
                    {d.deal_id && (
                      <Link href={`/admin/deals/${d.deal_id}`} className="min-h-6 text-sm underline underline-offset-4">
                        Open the deal
                      </Link>
                    )}
                  </div>
                  <ActionButton action={requeueAction.bind(null, d.id)} label="Run again" pendingLabel="Queuing…" />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card aria-labelledby="recent-title">
          <CardHeader>
            <CardTitle id="recent-title">Recently reviewed</CardTitle>
          </CardHeader>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {recent.map((e) => (
                <ExtractionRow key={e.id} e={e} />
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        <Card aria-labelledby="cost-title">
          <CardHeader>
            <CardDescription id="cost-title">AI cost this month</CardDescription>
            <CardTitle className="text-3xl">
              {monthCostUsd.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card aria-labelledby="tolerance-title">
          <CardHeader>
            <CardTitle id="tolerance-title">Math check tolerance</CardTitle>
            <CardDescription>How far apart two amounts may be and still pass a check. Default 1 cent.</CardDescription>
          </CardHeader>
          <ToleranceForm cents={toleranceCents} />
        </Card>
      </div>
    </div>
  );
}

export default function ExtractionsPage() {
  return (
    <>
      <PageHeader title="Extractions" description="Figures the AI read from closing statements and appraisals, waiting for your review." />
      <Suspense fallback={<Loading />}>
        <Extractions />
      </Suspense>
    </>
  );
}
