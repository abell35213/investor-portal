import Link from "next/link";

import { getCurrentUser } from "@/lib/auth/current-user";
import { homeFor, type OrgRole } from "@/lib/auth/roles";

const LINKS: Record<OrgRole, { href: string; label: string }[]> = {
  admin: [
    { href: "/admin", label: "Overview" },
    { href: "/admin/deals", label: "Pipeline" },
    { href: "/admin/requests", label: "Requests" },
    { href: "/admin/extractions", label: "Extractions" },
    { href: "/admin/properties", label: "Properties" },
    { href: "/admin/users", label: "Users" },
    { href: "/admin/entities", label: "Entities" },
    { href: "/admin/invitations", label: "Invitations" },
    { href: "/admin/audit", label: "Audit log" },
  ],
  agent: [{ href: "/agent", label: "My deals" }],
  crew: [{ href: "/crew", label: "My properties" }],
  investor: [{ href: "/dashboard", label: "Dashboard" }],
};

export async function UserNav() {
  const user = await getCurrentUser();
  if (!user) return null;
  const links = LINKS[user.role] ?? [{ href: homeFor(user.role), label: "Home" }];
  return (
    <nav aria-label="Main" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="min-h-6 underline-offset-4 hover:underline">
          {l.label}
        </Link>
      ))}
      <Link href="/account" className="min-h-6 underline-offset-4 hover:underline">
        Account
      </Link>
      <form action="/logout" method="post">
        <button type="submit" className="min-h-6 text-muted-foreground underline-offset-4 hover:underline">
          Sign out
        </button>
      </form>
    </nav>
  );
}
