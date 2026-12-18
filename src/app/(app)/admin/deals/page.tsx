import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/current-user";
import { dayCount, pipelineByStage, RENOVATION_ALERT_DAYS, renovationAlerts } from "@/lib/deals/metrics";
import { STAGE_LABEL } from "@/lib/deals/stages";
import { listVisibleDeals } from "@/lib/server/deals";

export const metadata: Metadata = { title: "Pipeline · Admin" };

const avg = (days: number | null) => (days === null ? "–" : `${days} ${days === 1 ? "day" : "days"}`);

async function Pipeline() {
  await requireRole("admin");
  const deals = await listVisibleDeals();
  const now = new Date();
  const board = pipelineByStage(deals, now);
  const stuck = renovationAlerts(deals, now);

  return (
    <>
      {stuck.length > 0 && (
        <Alert variant="destructive">
          <p className="font-medium">
            {stuck.length === 1 ? "1 deal has" : `${stuck.length} deals have`} been in Renovation for more than {RENOVATION_ALERT_DAYS} days
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {stuck.map((d) => (
              <li key={d.id}>
                <Link href={`/admin/deals/${d.id}`} className="underline underline-offset-4">
                  {d.property?.address_line1 ?? "Deal"}
                </Link>{" "}
                · {d.days} days
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {deals.length === 0 ? (
        <p className="text-sm text-muted-foreground">No deals yet. Create the first one to see it on the board.</p>
      ) : (
        <div
          className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2"
          role="region"
          aria-label="Pipeline board, scroll sideways for more stages"
          tabIndex={0}
        >
          {board.map((col) => (
            <section key={col.stage} aria-labelledby={`col-${col.stage}`} className="flex w-64 shrink-0 snap-start flex-col gap-2 rounded-xl border bg-muted/40 p-3">
              <header className="flex flex-col gap-0.5">
                <h2 id={`col-${col.stage}`} className="flex items-center justify-between gap-2 font-medium">
                  {STAGE_LABEL[col.stage]}
                  <Badge variant="outline" aria-label={`${col.count} deals`}>
                    {col.count}
                  </Badge>
                </h2>
                <p className="text-xs text-muted-foreground">Average {avg(col.averageDays)} in stage</p>
              </header>
              <ul className="flex flex-col gap-2">
                {col.deals.map((d) => {
                  const over = d.stage === "renovation" && d.days > RENOVATION_ALERT_DAYS;
                  return (
                    <li key={d.id} className="rounded-lg border bg-card p-3 text-sm shadow-xs">
                      <Link href={`/admin/deals/${d.id}`} className="font-medium underline-offset-4 hover:underline">
                        {d.property?.address_line1 ?? "Deal"}
                      </Link>
                      <p className="text-muted-foreground">{d.entity?.legal_name}</p>
                      <p className="flex items-center gap-2">
                        {dayCount(d.days)}
                        {over && <Badge variant="destructive">Over {RENOVATION_ALERT_DAYS} days</Badge>}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableCaption>Deals and average days in each stage (the board as a table).</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Stage</TableHead>
              <TableHead scope="col">Deals</TableHead>
              <TableHead scope="col">Average days in stage</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {board.map((col) => (
              <TableRow key={col.stage}>
                <TableHead scope="row" className="font-normal">
                  {STAGE_LABEL[col.stage]}
                </TableHead>
                <TableCell>{col.count}</TableCell>
                <TableCell>{avg(col.averageDays)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

export default function PipelinePage() {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title="Pipeline" description="Every deal by stage, with how long deals have been in each." />
        <div className="flex gap-2">
          <Link href="/admin/properties" className={buttonVariants({ variant: "outline" })}>
            Properties
          </Link>
          <Link href="/admin/deals/new" className={buttonVariants()}>
            New deal
          </Link>
        </div>
      </div>
      <Suspense fallback={<Loading />}>
        <Pipeline />
      </Suspense>
    </>
  );
}
