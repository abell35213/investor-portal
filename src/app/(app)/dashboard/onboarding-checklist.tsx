import { Check, Circle, Clock } from "lucide-react";

import { Card } from "@/components/ui/card";
import type { ChecklistItem, ChecklistStatus } from "@/lib/onboarding/checklist";

const ICON: Record<ChecklistStatus, typeof Check> = { done: Check, waiting: Clock, todo: Circle };
const STATUS_TEXT: Record<ChecklistStatus, string> = { done: "done", waiting: "waiting for review", todo: "to do" };

/** The onboarding checklist for one entity (docs/SPEC.md "First login and onboarding"). */
export function OnboardingChecklist({ items, progress, headingId }: { items: ChecklistItem[]; progress: { done: number; total: number }; headingId: string }) {
  return (
    <Card aria-labelledby={headingId}>
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="font-semibold">
          Getting started
        </h3>
        <p className="text-sm text-muted-foreground">
          {progress.done} of {progress.total} done
        </p>
      </div>
      <ul className="flex flex-col gap-3">
        {items.map((item) => {
          const Icon = ICON[item.status];
          return (
            <li key={item.key} className="flex gap-3">
              <span
                className={
                  item.status === "done"
                    ? "flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
                    : "flex size-6 shrink-0 items-center justify-center rounded-full border text-muted-foreground"
                }
                aria-hidden="true"
              >
                <Icon className="size-3.5" strokeWidth={2.5} />
              </span>
              <div className="flex flex-col">
                <p className="text-sm font-medium">
                  {item.label}
                  <span className="sr-only">: {STATUS_TEXT[item.status]}</span>
                </p>
                {item.status !== "done" && <p className="text-sm text-muted-foreground">{item.status === "waiting" ? "Uploaded; waiting for review." : item.hint}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
