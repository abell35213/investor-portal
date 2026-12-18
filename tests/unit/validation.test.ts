import { describe, expect, it } from "vitest";

import {
  dealStage,
  einLast4,
  email,
  fieldErrors,
  moneyCents,
  newPassword,
  optionalDate,
  optionalPhone,
  postalCode,
  propertyState,
  totpCode,
  usState,
} from "@/lib/validation";
import { z } from "zod";

describe("form validation", () => {
  it("normalizes email", () => {
    expect(email.parse("  Pat@Example.COM ")).toBe("pat@example.com");
    expect(email.safeParse("nope").success).toBe(false);
  });

  it("enforces the password policy from supabase/config.jsonc", () => {
    expect(newPassword.safeParse("Short1").success).toBe(false);
    expect(newPassword.safeParse("alllowercase123").success).toBe(false);
    expect(newPassword.safeParse("NoDigitsHereAtAll").success).toBe(false);
    expect(newPassword.safeParse("Good-Password-2026").success).toBe(true);
  });

  it("accepts 6-digit codes with spaces", () => {
    expect(totpCode.parse("123 456")).toBe("123456");
    expect(totpCode.safeParse("12345").success).toBe(false);
  });

  it("stores only the last 4 digits of an EIN", () => {
    expect(einLast4.parse("1234")).toBe("1234");
    expect(einLast4.parse("")).toBeNull();
    expect(einLast4.safeParse("12-3456789").success).toBe(false);
    expect(einLast4.safeParse("123456789").success).toBe(false);
  });

  it("normalizes states and optional phones", () => {
    expect(usState.parse("al")).toBe("AL");
    expect(usState.safeParse("Alabama").success).toBe(false);
    expect(optionalPhone.parse("")).toBeNull();
    expect(optionalPhone.parse("205-555-0100")).toBe("205-555-0100");
  });

  it("maps issues to the first message per field", () => {
    const r = z.object({ a: z.string().min(2), b: z.string().min(2) }).safeParse({ a: "", b: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(fieldErrors(r.error))).toEqual(["a", "b"]);
  });

  it("accepts calendar dates or blank", () => {
    expect(optionalDate.parse("2027-02-15")).toBe("2027-02-15");
    expect(optionalDate.parse("")).toBeNull();
    expect(optionalDate.safeParse("02/15/2027").success).toBe(false);
    expect(optionalDate.safeParse("2027-02-30").success).toBe(false);
  });

  it("turns dollar fields into cents", () => {
    expect(moneyCents().parse("$165,000")).toBe(16500000);
    expect(moneyCents().parse("")).toBeNull();
    expect(moneyCents().safeParse("lots").success).toBe(false);
    expect(moneyCents().safeParse("-5").success).toBe(false);
    expect(moneyCents({ allowNegative: true }).parse("-5")).toBe(-500);
  });

  it("accepts Alabama and Mississippi addresses only", () => {
    expect(propertyState.parse("ms")).toBe("MS");
    expect(propertyState.safeParse("TX").success).toBe(false);
    expect(postalCode.parse("35203")).toBe("35203");
    expect(postalCode.parse("35203-1234")).toBe("35203-1234");
    expect(postalCode.safeParse("3520").success).toBe(false);
  });

  it("knows the deal stages", () => {
    expect(dealStage.parse("clear_to_close")).toBe("clear_to_close");
    expect(dealStage.safeParse("sold").success).toBe(false);
  });
});
