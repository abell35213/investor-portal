import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { requireRole } from "@/lib/auth/current-user";
import { formatCents } from "@/lib/deals/money";
import { formatDate } from "@/lib/deals/metrics";
import { AUDIENCE_LABEL, DOCUMENT_TYPE_LABEL } from "@/lib/documents/types";
import { CHECK_LABEL, EXTRACTION_DOC_TYPE_LABEL, fieldsFor, needsFlagReview } from "@/lib/extractions/fields";
import { getExtraction } from "@/lib/server/extractions";
import { uuid } from "@/lib/validation";

import { ReviewWorkspace, type CheckView } from "./review-workspace";

export const metadata: Metadata = { title: "Review extraction · Admin" };

const DATE_CHECKS = new Set(["effective_date_on_or_before_report_date"]);

function show(check: string, v: string | null): string | null {
  if (v === null) return null;
  if (DATE_CHECKS.has(check)) return formatDate(v);
  return /^-?\d+$/.test(v) ? formatCents(Number(v)) : v;
}

async function Review({ params }: { params: PageProps<"/admin/extractions/[id]">["params"] }) {
  await requireRole("admin");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const x = await getExtraction(id);
  if (!x) notFound();

  const defs = fieldsFor(x.schema_version);
  const checks: CheckView[] = x.validations
    .map((v) => ({
      name: v.check_name,
      label: CHECK_LABEL[v.check_name] ?? v.check_name,
      passed: v.passed,
      expected: show(v.check_name, v.expected),
      actual: show(v.check_name, v.actual),
      fields: v.fields,
    }))
    .sort((a, b) => Number(a.passed !== false) - Number(b.passed !== false));
  const failed = checks.filter((c) => c.passed === false);
  const doc = x.document;
  const reviewing = x.status === "needs_review";
  const instructionFlag = x.flags.find((f) => f.kind === "instruction_text");
  const removed = x.flags.filter((f) => f.kind === "sensitive_number_removed");

  return (
    <>
      <PageHeader
        title={EXTRACTION_DOC_TYPE_LABEL[x.doc_type_detected]}
        description={`${doc?.file_name ?? "Document"} · pages ${x.page_start}–${x.page_end} · read ${formatDate(x.created_at)}`}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {doc && <Badge variant="outline">{AUDIENCE_LABEL[doc.audience]} document</Badge>}
        {doc && <Badge variant="outline">Filed as {DOCUMENT_TYPE_LABEL[doc.doc_type]}</Badge>}
        {x.status === "approved" && <Badge>Approved</Badge>}
        {x.status === "rejected" && <Badge variant="outline">Rejected</Badge>}
        {x.status === "superseded" && <Badge variant="outline">Replaced by a newer extraction</Badge>}
        <span className="text-muted-foreground">
          Model {x.model_id} · schema {x.schema_version} · AI cost{" "}
          {x.costUsd.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 })}
        </span>
        {doc?.deal_id && (
          <Link href={`/admin/deals/${doc.deal_id}`} className="min-h-6 underline underline-offset-4">
            Open the deal
          </Link>
        )}
      </div>

      {doc?.audience === "internal" && (
        <Alert>Internal document: an approved contract price becomes the deal&rsquo;s acquisition price (admin only). Nothing reaches investors.</Alert>
      )}
      {doc?.audience === "lender" && <Alert>Lender document: approved values stay here for admins and are not shown to investors.</Alert>}
      {doc?.doc_type === "estimated_closing_statement" && <Alert>Estimate: approved values stay here and never replace the deal&rsquo;s actual figures.</Alert>}
      {instructionFlag && (
        <Alert variant="destructive">
          This document contains text that tries to give instructions
          {instructionFlag.pages?.length ? ` (page ${instructionFlag.pages.join(", ")})` : ""}. It was not followed. Check those pages and every value before approving.
        </Alert>
      )}
      {removed.length > 0 && (
        <Alert variant="destructive">
          A tax or account number was removed from {removed.map((f) => defs.find((d) => d.key === ("field" in f ? f.field : ""))?.label ?? "a field").join(", ")}. Enter
          the name only, if it belongs there.
        </Alert>
      )}
      {x.status === "approved" && (
        <Alert variant="success">
          Approved{x.reviewed_at ? ` ${formatDate(x.reviewed_at)}` : ""}.
          {doc?.audience === "investor" && doc.doc_type !== "estimated_closing_statement" ? " These values are now the deal's figures." : ""}
        </Alert>
      )}
      {x.status === "rejected" && x.reject_reason && <Alert>Rejected: {x.reject_reason}</Alert>}

      <ReviewWorkspace
        extractionId={x.id}
        documentId={x.document_id}
        fileName={doc?.file_name ?? "document"}
        defs={[...defs]}
        fields={x.fields}
        modelFields={x.model_fields}
        checks={checks}
        failedCount={failed.length}
        reviewing={reviewing}
        needsFlagReview={needsFlagReview(x.flags)}
      />
    </>
  );
}

export default function ExtractionReviewPage(props: PageProps<"/admin/extractions/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Review params={props.params} />
    </Suspense>
  );
}
