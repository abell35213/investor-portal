import { z } from "zod";

import { ENTITY_ROLES, ENTITY_TYPES, ORG_ROLES } from "@/lib/auth/roles";
import { dollarsToCents } from "@/lib/deals/money";
import { DEAL_STAGES, MILESTONE_PARTIES } from "@/lib/deals/stages";

/** Shared form rules. Mirror the database checks so users see errors before the DB does. */
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .pipe(z.email({ error: "Enter a valid email address." }));

/** Matches supabase/config.jsonc: at least 12 characters with upper, lower and a digit. */
export const newPassword = z
  .string()
  .min(12, { error: "Use at least 12 characters." })
  .max(128, { error: "Use at most 128 characters." })
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /[0-9]/.test(v), {
    error: "Include an uppercase letter, a lowercase letter and a number.",
  });

export const fullName = z.string().trim().min(1, { error: "Enter your name." }).max(200);

export const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ().-]{7,25}$/, { error: "Enter a phone number, like 205-555-0100." });

export const optionalPhone = z.union([z.literal(""), phone]).transform((v) => v || null);

export const totpCode = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, { error: "Enter the 6-digit code from your authenticator app." }));

export const usState = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, { error: "Use the 2-letter state code, like AL." });

/** Last 4 digits only: a full EIN is never stored (CLAUDE.md). */
export const einLast4 = z
  .string()
  .trim()
  .regex(/^(\d{4})?$/, { error: "Enter only the last 4 digits of the EIN." })
  .transform((v) => v || null);

export const orgRole = z.enum(ORG_ROLES);
export const staffRole = z.enum(["admin", "agent", "crew"]);
export const entityRole = z.enum(ENTITY_ROLES);
export const requestableEntityRole = z.enum(["co_owner", "viewer"]);
export const entityType = z.enum(ENTITY_TYPES);
export const uuid = z.uuid();

export const dealStage = z.enum(DEAL_STAGES);
export const milestoneParty = z.enum(MILESTONE_PARTIES);
export const milestoneStatus = z.enum(["pending", "current", "done", "skipped"]);

/** A real calendar date (YYYY-MM-DD, from <input type="date">), or blank -> null. */
export const optionalDate = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)), {
    error: "Enter a date.",
  })
  .transform((v) => v || null);

export const requiredDate = optionalDate.refine((v) => v !== null, { error: "Enter a date." }).transform((v) => v as string);

/** A dollar amount typed by staff -> whole cents, or blank -> null. */
export function moneyCents(opts: { allowNegative?: boolean } = {}) {
  return z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const cents = dollarsToCents(v, opts);
      if (cents === null) {
        ctx.addIssue({ code: "custom", message: "Enter a dollar amount, like 165,000." });
        return z.NEVER;
      }
      return cents;
    });
}

/** The company operates in Alabama and Mississippi (matches the properties table check). */
export const propertyState = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(["AL", "MS"], { error: "Properties are in Alabama (AL) or Mississippi (MS)." }));

export const postalCode = z
  .string()
  .trim()
  .regex(/^\d{5}(-\d{4})?$/, { error: "Enter a 5-digit ZIP code." });

/** Field errors as { field: "first message" } for forms. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

export type FormState = {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
};
