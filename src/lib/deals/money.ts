/** Money is stored in whole cents (bigint in the database, safe integers here). */

const MONEY = /^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/;

/** "$165,000.50" -> 16500050. Null for anything that isn't a plain dollar amount. */
export function dollarsToCents(input: string, opts: { allowNegative?: boolean } = {}): number | null {
  let s = input.trim().replace(/^\$/, "");
  let sign = 1;
  if (opts.allowNegative && s.startsWith("-")) {
    sign = -1;
    s = s.slice(1).replace(/^\$/, "");
  }
  if (!MONEY.test(s)) return null;
  const [whole, frac = ""] = s.replace(/,/g, "").split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return sign * cents;
}

/** 16500000 -> "$165,000"; 16500050 -> "$165,000.50". */
export function formatCents(cents: number): string {
  const whole = cents % 100 === 0;
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/** Value for a dollar input field: 16500050 -> "165000.50", null -> "". */
export function centsToDollarInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const frac = abs % 100;
  return `${sign}${Math.floor(abs / 100)}${frac ? `.${String(frac).padStart(2, "0")}` : ""}`;
}
