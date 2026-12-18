import { describe, expect, it } from "vitest";

import { isAuthorizedCronRequest, MIN_CRON_SECRET_LENGTH } from "@/lib/auth/cron-secret";

const SECRET = "s".repeat(MIN_CRON_SECRET_LENGTH);

describe("cron bearer check", () => {
  it("accepts the exact bearer secret", () => {
    expect(isAuthorizedCronRequest(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it.each([
    [null, "no header"],
    ["", "empty header"],
    [SECRET, "missing Bearer prefix"],
    [`Basic ${SECRET}`, "wrong scheme"],
    [`Bearer ${SECRET}x`, "longer secret"],
    [`Bearer ${SECRET.slice(1)}`, "shorter secret"],
    ["Bearer ", "empty secret"],
  ])("rejects %j (%s)", (header, why) => {
    expect(isAuthorizedCronRequest(header, SECRET), why).toBe(false);
  });

  it("fails closed when the server has no secret, or a weak one", () => {
    expect(isAuthorizedCronRequest("Bearer ", "")).toBe(false);
    expect(isAuthorizedCronRequest("Bearer undefined", undefined)).toBe(false);
    expect(isAuthorizedCronRequest("Bearer short", "short")).toBe(false);
  });
});
