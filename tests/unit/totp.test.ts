import { describe, expect, it } from "vitest";

import { base32Decode, hotp, totp } from "../../scripts/lib/totp.mjs";

// RFC 6238 Appendix B test vectors (SHA-1, 8 digits), secret "12345678901234567890".
const RFC_SECRET_B32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("TOTP helper (tests and seeding only)", () => {
  it("decodes base32", () => {
    expect(base32Decode(RFC_SECRET_B32).toString("ascii")).toBe("12345678901234567890");
  });

  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
  ])("matches RFC 6238 at T=%i", (seconds, expected) => {
    expect(totp(RFC_SECRET_B32, { now: seconds * 1000, digits: 8 })).toBe(expected);
  });

  it("matches RFC 4226 HOTP vectors", () => {
    const key = Buffer.from("12345678901234567890");
    expect([0, 1, 2].map((c) => hotp(key, c))).toEqual(["755224", "287082", "359152"]);
  });
});
