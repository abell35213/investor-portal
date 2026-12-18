import type { Database } from "@/lib/supabase/database.types";

/** Deal stages in timeline order (docs/SPEC.md): the tenant is placed before closing. */
export const DEAL_STAGES = [
  "reserved",
  "financing_preapproved",
  "under_contract",
  "renovation",
  "leased",
  "appraisal",
  "clear_to_close",
  "closed",
  "managed",
] as const satisfies readonly Database["public"]["Enums"]["deal_stage"][];
export type DealStage = (typeof DEAL_STAGES)[number];

export const STAGE_LABEL: Record<DealStage, string> = {
  reserved: "Reserved",
  financing_preapproved: "Financing pre-approved",
  under_contract: "Under contract",
  renovation: "Renovation",
  leased: "Leased",
  appraisal: "Appraisal",
  clear_to_close: "Clear to close",
  closed: "Closed",
  managed: "Managed",
};

export function isDealStage(value: unknown): value is DealStage {
  return typeof value === "string" && (DEAL_STAGES as readonly string[]).includes(value);
}

export type MilestoneStatus = Database["public"]["Enums"]["milestone_status"];
export type MilestoneParty = Database["public"]["Enums"]["milestone_party"];

export const MILESTONE_PARTIES = [
  "investor",
  "agent",
  "company",
  "crew",
  "lender",
  "title_company",
  "property_manager",
] as const satisfies readonly MilestoneParty[];

/** Who owns a step, as the investor reads it. */
export const PARTY_LABEL_FOR_INVESTOR: Record<MilestoneParty, string> = {
  investor: "You",
  agent: "Your agent",
  company: "Our team",
  crew: "Our renovation crew",
  lender: "Your lender",
  title_company: "The title company",
  property_manager: "The property manager",
};

/** Who owns a step, as staff read it. */
export const PARTY_LABEL: Record<MilestoneParty, string> = {
  investor: "Investor",
  agent: "Agent",
  company: "Company",
  crew: "Crew",
  lender: "Lender",
  title_company: "Title company",
  property_manager: "Property manager",
};

export const MILESTONE_STATUS_LABEL: Record<MilestoneStatus, string> = {
  pending: "Coming up",
  current: "In progress",
  done: "Done",
  skipped: "Skipped",
};
