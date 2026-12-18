import { Check, Circle, CircleDot } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { groupByRoom, SCOPE_STATUS_LABEL, scopeProgress, warrantyMonthsLabel, type ScopeStatus } from "@/lib/renovation/display";
import type { ScopeChecklistItem } from "@/lib/server/renovation";

const STATUS_ICON: Record<ScopeStatus, typeof Check> = { planned: Circle, in_progress: CircleDot, done: Check };

/** What is being renovated, by room, with status and warranty. No costs: they never reach this page. */
export function ScopeChecklist({ items }: { items: ScopeChecklistItem[] }) {
  const { done, total } = scopeProgress(items);
  return (
    <Card aria-labelledby="scope-title">
      <CardHeader>
        <CardTitle id="scope-title">Renovation scope</CardTitle>
        <CardDescription>
          {total === 0
            ? "The work list appears here once the renovation is planned."
            : `What is being replaced or repaired, room by room. ${done} of ${total} done.`}
        </CardDescription>
      </CardHeader>
      {total > 0 && (
        <div className="flex flex-col gap-5">
          {groupByRoom(items).map((group) => (
            <section key={group.room} aria-label={group.room} className="flex flex-col gap-2">
              <h3 className="font-semibold">{group.room}</h3>
              <ul className="flex flex-col divide-y rounded-md border">
                {group.items.map((item) => {
                  const Icon = STATUS_ICON[item.status];
                  const warranty = warrantyMonthsLabel(item.warranty_months);
                  return (
                    <li key={item.id} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex flex-col gap-0.5">
                        <p className="font-medium">{item.description}</p>
                        <p className="text-sm text-muted-foreground">
                          {item.category}
                          {warranty && ` · ${warranty}`}
                        </p>
                      </div>
                      <Badge variant={item.status === "done" ? "default" : item.status === "in_progress" ? "outline" : "secondary"} className="w-fit gap-1 [&_svg]:size-3">
                        <Icon aria-hidden="true" />
                        {SCOPE_STATUS_LABEL[item.status]}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}
