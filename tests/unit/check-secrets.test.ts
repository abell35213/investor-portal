import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  checkServiceRoleUsage,
  findPublicSecretNames,
  secretNamesFromEnvTemplate,
} from "../../scripts/check-secrets.mjs";

// Names are assembled at runtime so this file never trips the guard itself.
const PUB = "NEXT_" + "PUBLIC_";

describe("findPublicSecretNames", () => {
  it("allows the public Supabase URL and anon key", () => {
    expect(findPublicSecretNames(`${PUB}SUPABASE_URL ${PUB}SUPABASE_ANON_KEY ${PUB}APP_NAME`)).toEqual([]);
  });

  it("flags secret-looking names with the public prefix", () => {
    const text = `${PUB}ANTHROPIC_API_KEY=x\n${PUB}SUPABASE_SERVICE_ROLE_KEY=y\n${PUB}DB_PASSWORD=z`;
    expect(findPublicSecretNames(text).sort()).toEqual(
      [`${PUB}ANTHROPIC_API_KEY`, `${PUB}DB_PASSWORD`, `${PUB}SUPABASE_SERVICE_ROLE_KEY`].sort(),
    );
  });

  it("flags a public copy of any secret declared in .env.example", () => {
    const secrets = secretNamesFromEnvTemplate("APP_URL=\nRESEND_API_KEY=\n# comment\n" + `${PUB}SUPABASE_URL=`);
    expect(secrets.has("RESEND_API_KEY")).toBe(true);
    expect(secrets.has(`${PUB}SUPABASE_URL`)).toBe(false);
    expect(findPublicSecretNames(`${PUB}APP_URL`, secrets)).toEqual([`${PUB}APP_URL`]);
  });
});

describe("checkServiceRoleUsage", () => {
  const srcDir = path.resolve("/repo/src");
  const adminFile = path.join(srcDir, "lib/supabase/admin.ts");
  const opts = { adminFile, srcDir };
  const file = (rel: string) => path.join(srcDir, rel);

  it("requires admin.ts to start with server-only", () => {
    expect(checkServiceRoleUsage(adminFile, `// note\nimport "server-only";\n`, opts)).toEqual([]);
    expect(checkServiceRoleUsage(adminFile, `import x from "y";\nimport "server-only";`, opts)).toHaveLength(1);
  });

  it("allows server-only files to import the admin client", () => {
    const src = `import "server-only";\nimport { createAdminClient } from "@/lib/supabase/admin";`;
    expect(checkServiceRoleUsage(file("app/actions/invite.ts"), src, opts)).toEqual([]);
  });

  it("rejects imports from files without server-only, by alias, relative path or dynamic import", () => {
    for (const spec of ['"@/lib/supabase/admin"', '"../lib/supabase/admin"', '"@/lib/supabase/admin.ts"']) {
      const src = `import { createAdminClient } from ${spec};`;
      expect(checkServiceRoleUsage(file("app/page.tsx"), src, opts)).toHaveLength(1);
    }
    const dynamic = `const m = await import("./admin");`;
    expect(checkServiceRoleUsage(file("lib/supabase/other.ts"), dynamic, opts)).toHaveLength(1);
  });

  it("rejects Client Components even if they import server-only", () => {
    const src = `"use client";\nimport "server-only";\nimport { createAdminClient } from "@/lib/supabase/admin";`;
    expect(checkServiceRoleUsage(file("app/x.tsx"), src, opts)[0]).toMatch(/Client Component/);
  });

  it("rejects reading the service-role key outside admin.ts", () => {
    const src = `import "server-only";\nconst k = process.env.SUPABASE_SERVICE_ROLE_KEY;`;
    expect(checkServiceRoleUsage(file("lib/other.ts"), src, opts)).toHaveLength(1);
  });
});
