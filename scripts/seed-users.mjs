#!/usr/bin/env node
/**
 * Seeds synthetic users for every role, two investing entities and one deal per entity
 * (with internal numbers and agent/crew assignments) into LOCAL or STAGING.
 * Never production (CLAUDE.md). Safe to re-run: existing users are reset to a known state.
 *
 *   npm run seed:users -- --target local
 *   npm run seed:users -- --target staging
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (from the environment or
 * .env.local). For staging it also needs SUPABASE_STAGING_PROJECT_REF, and refuses unless the
 * URL belongs to that ref and the ref differs from SUPABASE_PRODUCTION_PROJECT_REF.
 *
 * Every user gets a fresh random password and a freshly enrolled TOTP factor. Both are written
 * to .seed-credentials.local.json (gitignored, mode 600) and never printed or committed.
 * All people and entities are fictional; no SSNs, full EINs or bank numbers.
 */
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { createClient } from "@supabase/supabase-js";

import { msUntilNextStep, totp } from "./lib/totp.mjs";

const ORG_ID = "00000000-0000-4000-8000-000000000001";
/** Current first-login disclosures (src/lib/disclosures/catalog.json). */
const DISCLOSURES = JSON.parse(readFileSync(new URL("../src/lib/disclosures/catalog.json", import.meta.url), "utf8")).disclosures;
/**
 * Acknowledgments are append-only, so an investor who accepted once never sees the screen
 * again. The "fresh" users get a new address on every run to keep the Playwright test real.
 */
const RUN = randomBytes(3).toString("hex");
const CREDENTIALS_FILE = ".seed-credentials.local.json";

/** key -> user definition. `entity` links investors to an entity key below. */
const USERS = {
  admin: { email: "admin@example.com", fullName: "Avery Admin", role: "admin", phone: "+12055550101" },
  agent: { email: "agent@example.com", fullName: "Jordan Agent", role: "agent", phone: "+12055550102" },
  crew: { email: "crew@example.com", fullName: "Casey Crew", role: "crew", phone: "+12055550103" },
  llcOwner: { email: "owner.llc@example.com", fullName: "Morgan Owner", role: "investor", entity: ["llc", "owner"] },
  llcCoOwner: { email: "coowner.llc@example.com", fullName: "Riley Coowner", role: "investor", entity: ["llc", "co_owner"] },
  individualOwner: { email: "pat@example.com", fullName: "Pat Example", role: "investor", entity: ["individual", "owner"] },
  cpaViewer: { email: "cpa@example.com", fullName: "Quinn CPA", role: "investor", entity: ["individual", "viewer"] },
  deactivated: { email: "former@example.com", fullName: "Drew Former", role: "investor", deactivated: true },
  // Targets for the Playwright deactivation test, one per browser project.
  spareMobile: { email: "spare.mobile@example.com", fullName: "Sam Spare Mobile", role: "crew" },
  spareDesktop: { email: "spare.desktop@example.com", fullName: "Sam Spare Desktop", role: "crew" },
  // First-login disclosure test, one per browser project; never accept anything in the seed.
  freshMobile: { email: `fresh.mobile.${RUN}@example.com`, fullName: "Frankie Fresh Mobile", role: "investor", fresh: true },
  freshDesktop: { email: `fresh.desktop.${RUN}@example.com`, fullName: "Frankie Fresh Desktop", role: "investor", fresh: true },
};

const ENTITIES = {
  llc: { legal_name: "Magnolia Holdings LLC", type: "llc", state: "AL", ein_last4: "4821" },
  individual: { legal_name: "Pat Example", type: "individual", state: "MS", ein_last4: null },
};

/** One deal per entity. Addresses are fictional. */
const DEALS = {
  llc: {
    property: { address_line1: "418 Camellia Dr", city: "Birmingham", county: "Jefferson", state: "AL", postal_code: "35209", beds: 3, baths: 2, sqft: 1480, year_built: 1965 },
    stage: "renovation",
    reserved_on: "2026-10-06",
    contract_price_cents: 18950000,
    target_close_date: "2027-02-26",
  },
  individual: {
    property: { address_line1: "77 Cypress Ln", city: "Hattiesburg", county: "Forrest", state: "MS", postal_code: "39401", beds: 3, baths: 1.5, sqft: 1220, year_built: 1959 },
    stage: "under_contract",
    reserved_on: "2026-11-17",
    contract_price_cents: 14200000,
    target_close_date: "2027-04-09",
  },
};

/**
 * Renovation scope of the LLC deal (Phase 4). The planned costs are internal (admin only) and,
 * like INTERNAL below, distinctive enough to search for: Playwright asserts no investor, agent or
 * crew response contains them (tests/e2e/renovation.spec.ts).
 */
const SCOPE = [
  { room: "Kitchen", category: "Cabinets", description: "Replace cabinets and counters", status: "in_progress", warranty_months: 12, planned_cost_cents: 7771234, sort_order: 1 },
  { room: "Bathroom", category: "Plumbing", description: "New vanity, toilet and fixtures", status: "planned", warranty_months: 24, planned_cost_cents: 6662345, sort_order: 2 },
  { room: "Exterior", category: "Roof", description: "Replace roof shingles", status: "done", warranty_months: 120, planned_cost_cents: 5553456, sort_order: 3 },
];
const SYSTEMS = [
  { system: "roof", install_year: 2026, make_model: "GAF Timberline HDZ", warranty_expires_at: "2036-11-30" },
  { system: "hvac", install_year: 2019, make_model: "Trane XR14", warranty_expires_at: "2025-06-01" },
];

/**
 * Internal numbers with values distinctive enough to search for. Playwright asserts that
 * no investor, agent or crew response ever contains them (tests/e2e/deals.spec.ts).
 */
const INTERNAL = {
  acquisition_price_cents: 12345678, // $123,456.78
  rehab_budget_cents: 2345611, // $23,456.11
  rehab_actual_cents: 2468013, // $24,680.13
  margin_cents: 3141592, // $31,415.92
  notes: "INTERNAL-SENTINEL-7f3a",
};

const { values } = parseArgs({ options: { target: { type: "string" } } });
const target = values.target;
if (target !== "local" && target !== "staging") fail("Pass --target local or --target staging.");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!url || !serviceKey) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (for example in .env.local).");
checkTarget(new URL(url));

const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
if (!anonKey) fail("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (needed to enroll each user's TOTP factor).");

const clientOptions = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
const admin = createClient(url, serviceKey, clientOptions);

const existing = await listAllUsers();
const credentials = {};
const ids = {};

for (const [key, def] of Object.entries(USERS)) {
  const password = `Seed-${randomBytes(18).toString("base64url")}9a`;
  const appMetadata = { org_id: ORG_ID, role: def.role, full_name: def.fullName, ...(def.phone ? { phone: def.phone } : {}) };
  let user = existing.get(def.email);
  if (user) {
    // Reset to a known state: unban, new password, no factors, active profile.
    must(await admin.auth.admin.updateUserById(user.id, { password, ban_duration: "none", app_metadata: appMetadata }), `reset ${key}`);
    const { data: factors } = must(await admin.auth.admin.mfa.listFactors({ userId: user.id }), `list factors ${key}`);
    for (const f of factors.factors) must(await admin.auth.admin.mfa.deleteFactor({ userId: user.id, id: f.id }), `delete factor ${key}`);
    must(await admin.from("profiles").update({ full_name: def.fullName, phone: def.phone ?? null, role: def.role, deactivated_at: null }).eq("id", user.id), `reset profile ${key}`);
  } else {
    const { data } = must(await admin.auth.admin.createUser({ email: def.email, password, email_confirm: true, app_metadata: appMetadata }), `create ${key}`);
    user = data.user;
  }
  ids[key] = user.id;
  const secret = await enrollTotp(def.email, password);
  credentials[key] = { email: def.email, password, totpSecret: secret, role: def.role, fullName: def.fullName, userId: user.id };
}

// Entities and memberships.
const entityIds = {};
for (const [key, def] of Object.entries(ENTITIES)) {
  const { data: found } = must(await admin.from("investing_entities").select("id").eq("org_id", ORG_ID).eq("legal_name", def.legal_name).maybeSingle(), `find ${key}`);
  if (found) {
    entityIds[key] = found.id;
    must(await admin.from("investing_entities").update(def).eq("id", found.id), `update ${key}`);
  } else {
    const { data } = must(await admin.from("investing_entities").insert({ ...def, org_id: ORG_ID, created_by: ids.admin }).select("id").single(), `insert ${key}`);
    entityIds[key] = data.id;
  }
}
for (const [key, def] of Object.entries(USERS)) {
  if (!def.entity) continue;
  const [entityKey, role] = def.entity;
  must(
    await admin
      .from("entity_members")
      .upsert({ org_id: ORG_ID, entity_id: entityIds[entityKey], user_id: ids[key], role, invited_by: ids.admin, accepted_at: new Date().toISOString() }, { onConflict: "entity_id,user_id" }),
    `membership ${key}`,
  );
  credentials[key].entity = ENTITIES[entityKey].legal_name;
  credentials[key].entityRole = role;
}

// Properties, deals, internal numbers and assignments (idempotent: assignments are reset).
const dealIds = {};
const propertyIds = {};
for (const [key, def] of Object.entries(DEALS)) {
  const { data: foundProperty } = must(
    await admin.from("properties").select("id").eq("org_id", ORG_ID).eq("address_line1", def.property.address_line1).maybeSingle(),
    `find property ${key}`,
  );
  let propertyId = foundProperty?.id;
  if (propertyId) {
    must(await admin.from("properties").update(def.property).eq("id", propertyId), `update property ${key}`);
  } else {
    const { data } = must(
      await admin.from("properties").insert({ ...def.property, org_id: ORG_ID, created_by: ids.admin }).select("id").single(),
      `insert property ${key}`,
    );
    propertyId = data.id;
  }
  propertyIds[key] = propertyId;
  const dealFields = {
    stage: def.stage,
    reserved_on: def.reserved_on,
    contract_price_cents: def.contract_price_cents,
    target_close_date: def.target_close_date,
  };
  const { data: foundDeal } = must(
    await admin.from("deals").select("id").eq("property_id", propertyId).eq("entity_id", entityIds[key]).maybeSingle(),
    `find deal ${key}`,
  );
  let dealId = foundDeal?.id;
  if (dealId) {
    must(await admin.from("deals").update(dealFields).eq("id", dealId), `update deal ${key}`);
  } else {
    const { data } = must(
      await admin
        .from("deals")
        .insert({ ...dealFields, org_id: ORG_ID, property_id: propertyId, entity_id: entityIds[key], created_by: ids.admin })
        .select("id")
        .single(),
      `insert deal ${key}`,
    );
    dealId = data.id;
  }
  dealIds[key] = dealId;
  must(
    await admin.from("deal_internal").upsert({ ...INTERNAL, deal_id: dealId, org_id: ORG_ID, updated_by: ids.admin }, { onConflict: "deal_id" }),
    `internal numbers ${key}`,
  );
  must(await admin.from("deal_assignments").delete().eq("deal_id", dealId), `reset assignments ${key}`);
}
const day = 24 * 60 * 60 * 1000;
const assignments = [
  // The agent works the LLC deal only, so the individual's deal must 404 for them.
  { deal: "llc", user: "agent", role: "agent", access_expires_at: null },
  // Crew: live on the LLC property, already expired on the individual's property.
  { deal: "llc", user: "crew", role: "crew", access_expires_at: new Date(Date.now() + 30 * day).toISOString() },
  { deal: "individual", user: "crew", role: "crew", access_expires_at: new Date(Date.now() - day).toISOString() },
];
for (const a of assignments) {
  must(
    await admin.from("deal_assignments").insert({
      org_id: ORG_ID,
      deal_id: dealIds[a.deal],
      profile_id: ids[a.user],
      role: a.role,
      access_expires_at: a.access_expires_at,
      created_by: ids.admin,
    }),
    `assign ${a.user} to ${a.deal}`,
  );
}

// Renovation on the LLC deal: scope (with internal planned costs) and the property's systems.
// Reset each run; photos come from the crew app (Playwright uploads them).
must(await admin.from("scope_items").delete().eq("deal_id", dealIds.llc), "reset scope");
must(
  await admin.from("scope_items").insert(
    SCOPE.map((s) => ({ ...s, org_id: ORG_ID, deal_id: dealIds.llc, property_id: propertyIds.llc, created_by: ids.admin })),
  ),
  "scope items",
);
must(await admin.from("property_systems").delete().eq("property_id", propertyIds.llc), "reset systems");
must(
  await admin.from("property_systems").insert(SYSTEMS.map((s) => ({ ...s, org_id: ORG_ID, property_id: propertyIds.llc, updated_by: ids.admin }))),
  "systems",
);

// Seeded investors have accepted the current disclosures (except the "fresh" ones), so
// signing in lands on the dashboard. Recorded the way the server does, with the service role.
for (const [key, def] of Object.entries(USERS)) {
  if (def.role !== "investor" || def.fresh) continue;
  must(
    await admin.from("acknowledgments").upsert(
      DISCLOSURES.map((d) => ({ org_id: ORG_ID, user_id: ids[key], disclosure_key: d.key, version: d.version, user_agent: "seed-users" })),
      { onConflict: "user_id,disclosure_key,version,document_id", ignoreDuplicates: true },
    ),
    `acknowledgments ${key}`,
  );
}

// One open onboarding request, so the dashboard shows "Items needed".
const { data: openW9 } = must(
  await admin.from("document_requests").select("id").eq("entity_id", entityIds.llc).eq("doc_type", "w9").in("status", ["open", "rejected"]).limit(1),
  "find W-9 request",
);
if (!openW9?.length) {
  must(
    await admin.from("document_requests").insert({
      org_id: ORG_ID,
      entity_id: entityIds.llc,
      doc_type: "w9",
      instructions: "Please upload a signed W-9 for the LLC.",
      due_at: new Date(Date.now() + 7 * day).toISOString(),
      requested_by: ids.admin,
    }),
    "W-9 request",
  );
}

// Deactivate last, after the factor is enrolled, the way an admin would.
for (const [key, def] of Object.entries(USERS)) {
  if (!def.deactivated) continue;
  must(await admin.auth.admin.updateUserById(ids[key], { ban_duration: "876000h" }), `ban ${key}`);
  must(await admin.from("profiles").update({ deactivated_at: new Date().toISOString() }).eq("id", ids[key]), `deactivate ${key}`);
  must(await admin.rpc("revoke_user_sessions", { p_user_id: ids[key] }), `revoke ${key}`);
}

const deals = Object.fromEntries(
  Object.entries(DEALS).map(([key, def]) => [key, { id: dealIds[key], propertyId: propertyIds[key], address: def.property.address_line1 }]),
);
writeFileSync(
  CREDENTIALS_FILE,
  JSON.stringify({ target, url, users: credentials, deals, internal: INTERNAL, plannedCosts: SCOPE.map((s) => s.planned_cost_cents) }, null, 2) + "\n",
  { mode: 0o600 },
);
console.log(`Seeded ${Object.keys(USERS).length} users, ${Object.keys(ENTITIES).length} entities and ${Object.keys(DEALS).length} deals on ${target}.`);
console.log(`Passwords and TOTP secrets: ${CREDENTIALS_FILE} (gitignored; do not share).`);

// ---------------------------------------------------------------------------

function checkTarget(parsed) {
  if (target === "local") {
    if (!["127.0.0.1", "localhost"].includes(parsed.hostname)) fail(`--target local needs a local URL, got ${parsed.hostname}.`);
    return;
  }
  const staging = process.env.SUPABASE_STAGING_PROJECT_REF?.trim();
  const production = process.env.SUPABASE_PRODUCTION_PROJECT_REF?.trim();
  if (!staging || !/^[a-z0-9]{20}$/.test(staging)) fail("Set SUPABASE_STAGING_PROJECT_REF to the staging project ref.");
  if (production && production === staging) fail("Refusing: the staging ref equals the production ref.");
  if (parsed.hostname !== `${staging}.supabase.co`) fail(`Refusing: ${parsed.hostname} is not the staging project (${staging}.supabase.co).`);
  if (production && parsed.hostname.startsWith(`${production}.`)) fail("Refusing: that URL is production.");
}

async function listAllUsers() {
  const byEmail = new Map();
  for (let page = 1; ; page++) {
    const { data } = must(await admin.auth.admin.listUsers({ page, perPage: 200 }), "list users");
    for (const u of data.users) if (u.email) byEmail.set(u.email.toLowerCase(), u);
    if (data.users.length < 200) return byEmail;
  }
}

async function enrollTotp(email, password) {
  const client = createClient(url, anonKey, clientOptions);
  must(await client.auth.signInWithPassword({ email, password }), `sign in ${email}`);
  const { data: enrolled } = must(await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Seeded authenticator" }), `enroll ${email}`);
  const secret = enrolled.totp.secret;
  let result = await client.auth.mfa.challengeAndVerify({ factorId: enrolled.id, code: totp(secret) });
  if (result.error) {
    // The code may have rolled over between generation and verification: try the next one.
    await new Promise((r) => setTimeout(r, msUntilNextStep() + 250));
    result = await client.auth.mfa.challengeAndVerify({ factorId: enrolled.id, code: totp(secret) });
  }
  must(result, `verify ${email}`);
  await client.auth.signOut({ scope: "local" });
  return secret;
}

function must(result, label) {
  if (result?.error) fail(`${label}: ${result.error.message}`);
  return result;
}

function fail(message) {
  console.error(`seed-users: ${message}`);
  process.exit(1);
}
