/** Organization roles (profiles.role) and the home page each one lands on. */
export const ORG_ROLES = ["admin", "agent", "crew", "investor"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ENTITY_ROLES = ["owner", "co_owner", "viewer"] as const;
export type EntityRole = (typeof ENTITY_ROLES)[number];

export const ENTITY_TYPES = ["individual", "joint", "llc", "trust", "sdira"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ROLE_HOME: Record<OrgRole, string> = {
  admin: "/admin",
  agent: "/agent",
  crew: "/crew",
  investor: "/dashboard",
};

export function homeFor(role: OrgRole): string {
  return ROLE_HOME[role];
}

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === "string" && (ORG_ROLES as readonly string[]).includes(value);
}

export const ROLE_LABEL: Record<OrgRole, string> = {
  admin: "Admin",
  agent: "Agent",
  crew: "Crew",
  investor: "Investor",
};

export const ENTITY_ROLE_LABEL: Record<EntityRole, string> = {
  owner: "Owner",
  co_owner: "Co-owner",
  viewer: "Viewer",
};

export const ENTITY_TYPE_LABEL: Record<EntityType, string> = {
  individual: "Individual",
  joint: "Joint",
  llc: "LLC",
  trust: "Trust",
  sdira: "Self-directed IRA",
};

/** Chat is for owners and co-owners only; viewers are read-only (docs/SPEC.md). */
export function entityRoleCanChat(role: EntityRole): boolean {
  return role === "owner" || role === "co_owner";
}
