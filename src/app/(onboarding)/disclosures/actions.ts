"use server";

import "server-only";

import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/current-user";
import { DISCLOSURES } from "@/lib/disclosures";
import { acceptDisclosures } from "@/lib/server/acknowledgments";
import type { FormState } from "@/lib/validation";

/**
 * Records the investor's acceptance of every disclosure shown, each with its version, the
 * time, IP address and browser. Every box must be ticked.
 */
export async function acceptDisclosuresAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireRole("investor");
  const shown = formData.getAll("shown").map(String);
  const unticked = DISCLOSURES.filter((d) => shown.includes(`${d.key}@${d.version}`) && formData.get(`accept:${d.key}`) !== "on");
  if (unticked.length > 0) {
    return { errors: Object.fromEntries(unticked.map((d) => [d.key, "Tick this box to continue."])), message: "Please read and tick every disclosure." };
  }
  const result = await acceptDisclosures(user, shown);
  if (!result.ok) return { message: result.message };
  redirect("/dashboard");
}
