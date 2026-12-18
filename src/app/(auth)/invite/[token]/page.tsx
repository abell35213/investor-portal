import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ENTITY_ROLE_LABEL, ROLE_LABEL } from "@/lib/auth/roles";
import { findProfileByEmail } from "@/lib/server/accounts";
import { findOpenInvitation } from "@/lib/server/invitations";

import { ExistingAccountForm, NewAccountForm } from "./accept-forms";

export const metadata: Metadata = { title: "Accept invitation · Investor Portal", referrer: "no-referrer" };

async function Invitation({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  const invite = await findOpenInvitation(token);
  if (!invite) {
    return (
      <Alert variant="destructive">
        This invitation has expired or was already used. Invitations last 72 hours. Ask your account manager for a new one.
      </Alert>
    );
  }

  const what =
    invite.org_role === "investor" && invite.entity_role
      ? `${ENTITY_ROLE_LABEL[invite.entity_role]} access to ${invite.entity_name ?? "an investing entity"}`
      : `${ROLE_LABEL[invite.org_role]} account`;

  const existing = await findProfileByEmail(invite.email);
  if (existing) {
    const user = await getCurrentUser();
    return (
      <>
        <p className="text-sm">
          This invitation adds <strong>{what}</strong> to the account for <strong>{invite.email}</strong>.
        </p>
        {user?.email === invite.email ? (
          <ExistingAccountForm token={token} />
        ) : (
          <Link className="min-h-6 text-sm underline underline-offset-4" href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>
            Sign in as {invite.email} to accept
          </Link>
        )}
      </>
    );
  }

  return (
    <>
      <p className="text-sm">
        You&apos;re invited with <strong>{what}</strong>. Set your password, then connect an authenticator app.
      </p>
      <NewAccountForm token={token} email={invite.email} />
    </>
  );
}

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <Card>
      <CardHeader>
        <h1 className="text-2xl font-semibold tracking-tight">Accept your invitation</h1>
        <CardDescription>Investor Portal accounts are by invitation only.</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Checking your invitation…</p>}>
          <Invitation params={params} />
        </Suspense>
      </CardContent>
    </Card>
  );
}
