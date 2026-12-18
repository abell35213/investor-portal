/**
 * First-login disclosures (docs/SPEC.md "Disclosures at first login and in the footer").
 * The catalog is versioned: an investor must have accepted the CURRENT version of every
 * disclosure before anything else in the portal loads.
 */
import catalog from "./catalog.json";

export type Disclosure = { key: string; version: number; title: string; body: string };

export const DISCLOSURES: readonly Disclosure[] = catalog.disclosures;
export const DISCLOSURE_KEYS = DISCLOSURES.map((d) => d.key);

/** Receipt of the estimated closing statement (AREC Rule 790-X-3-.04): its own key, version = the document version. */
export const ESTIMATED_CLOSING_RECEIPT_KEY = "estimated_closing_statement_receipt";

export type AcceptedVersion = { disclosure_key: string; version: number };

/** Disclosures whose current version the user has not accepted yet. */
export function pendingDisclosures(accepted: readonly AcceptedVersion[], disclosures: readonly Disclosure[] = DISCLOSURES): Disclosure[] {
  const have = new Set(accepted.map((a) => `${a.disclosure_key}@${a.version}`));
  return disclosures.filter((d) => !have.has(`${d.key}@${d.version}`));
}

export function findDisclosure(key: string): Disclosure | undefined {
  return DISCLOSURES.find((d) => d.key === key);
}
