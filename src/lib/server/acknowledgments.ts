import "server-only";

import { headers } from "next/headers";

import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { clientIp, userAgent } from "@/lib/auth/request-meta";
import { DISCLOSURES, ESTIMATED_CLOSING_RECEIPT_KEY, pendingDisclosures } from "@/lib/disclosures";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Acknowledgments: disclosures accepted and receipts signed. The user's own session reads
 * them (RLS: own rows); the server inserts them with the service role, because the table
 * gives clients no INSERT and the IP address and browser must come from the request, not
 * from the user. Rows can never be changed or deleted.
 */

export async function acceptedVersions(userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("acknowledgments").select("disclosure_key, version").eq("user_id", userId).is("document_id", null);
  if (error) throw new Error(`loading acknowledgments failed: ${error.message}`);
  return data;
}

export async function pendingDisclosuresFor(userId: string) {
  return pendingDisclosures(await acceptedVersions(userId));
}

/**
 * Records acceptance of the disclosures the user saw. `shown` lists the key@version pairs on
 * the screen; if the catalog changed since the page loaded, nothing is recorded and the user
 * sees the current text.
 */
export async function acceptDisclosures(user: CurrentUser, shown: string[]): Promise<{ ok: boolean; message?: string }> {
  const pending = await pendingDisclosuresFor(user.id);
  if (pending.length === 0) return { ok: true };
  const shownSet = new Set(shown);
  if (pending.some((d) => !shownSet.has(`${d.key}@${d.version}`))) {
    return { ok: false, message: "The disclosures were updated while you were reading. Please review them again." };
  }
  const h = await headers();
  const meta = { ip: clientIp(h), user_agent: userAgent(h) };
  const { error } = await createAdminClient()
    .from("acknowledgments")
    .upsert(
      pending.map((d) => ({ org_id: user.orgId, user_id: user.id, disclosure_key: d.key, version: d.version, ...meta })),
      { onConflict: "user_id,disclosure_key,version,document_id", ignoreDuplicates: true },
    );
  if (error) throw new Error(`recording acknowledgments failed: ${error.message}`);
  await logAudit({
    orgId: user.orgId,
    actorId: user.id,
    action: "disclosures.accept",
    entity: "acknowledgments",
    entityId: user.id,
    aal: user.aal,
    after: { accepted: pending.map((d) => `${d.key}@${d.version}`) },
  });
  return { ok: true };
}

/** Receipts the user signed, by document id. */
export async function signedReceipts(userId: string): Promise<Set<string>> {
  const supabase = await createClient();
  const { data } = await supabase.from("acknowledgments").select("document_id").eq("user_id", userId).eq("disclosure_key", ESTIMATED_CLOSING_RECEIPT_KEY);
  return new Set((data ?? []).map((r) => r.document_id).filter((id): id is string => !!id));
}

/** Admin view: every receipt for a deal's estimated closing statements. */
export async function receiptsForDocuments(documentIds: string[]) {
  if (documentIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("acknowledgments")
    .select(
      "document_id, version, signature_name, accepted_at, profiles!acknowledgments_user_id_org_id_fkey(full_name), document:documents!acknowledgments_document_id_org_id_fkey(file_name)",
    )
    .eq("disclosure_key", ESTIMATED_CLOSING_RECEIPT_KEY)
    .in("document_id", documentIds)
    .order("accepted_at", { ascending: false });
  return data ?? [];
}

/**
 * Signed acknowledgment of receipt of an estimated closing statement. The user must be able
 * to read the document (RLS) and be its entity's owner or co-owner (viewers are read-only).
 */
export async function signEstimatedClosingReceipt(user: CurrentUser, documentId: string, signatureName: string): Promise<{ ok: boolean; message: string }> {
  if (user.role !== "investor") return { ok: false, message: "Only the investor signs this receipt." };
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id, org_id, entity_id, doc_type, version, scan_status")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc || doc.doc_type !== "estimated_closing_statement" || doc.scan_status !== "clean") {
    return { ok: false, message: "That document isn't available to sign for." };
  }
  const { data: membership } = await supabase
    .from("entity_members")
    .select("role")
    .eq("entity_id", doc.entity_id)
    .eq("user_id", user.id)
    .in("role", ["owner", "co_owner"])
    .maybeSingle();
  if (!membership) return { ok: false, message: "Only an owner or co-owner can sign this receipt." };

  const h = await headers();
  const { error } = await createAdminClient()
    .from("acknowledgments")
    .upsert(
      {
        org_id: user.orgId,
        user_id: user.id,
        disclosure_key: ESTIMATED_CLOSING_RECEIPT_KEY,
        version: doc.version,
        document_id: doc.id,
        signature_name: signatureName,
        ip: clientIp(h),
        user_agent: userAgent(h),
      },
      { onConflict: "user_id,disclosure_key,version,document_id", ignoreDuplicates: true },
    );
  if (error) throw new Error(`recording the receipt failed: ${error.message}`);
  await logAudit({ orgId: user.orgId, actorId: user.id, action: "receipt.sign", entity: "documents", entityId: doc.id, aal: user.aal, after: { disclosure_key: ESTIMATED_CLOSING_RECEIPT_KEY, version: doc.version } });
  return { ok: true, message: "Receipt signed. Thank you." };
}

export { DISCLOSURES };
