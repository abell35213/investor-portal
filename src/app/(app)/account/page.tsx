import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading, PageHeader } from "@/components/page-header";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/current-user";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

import { ProfileForm, RegenerateCodesForm, SignOutEverywhereForm } from "./account-forms";

export const metadata: Metadata = { title: "Account · Investor Portal" };

async function Content() {
  const user = await requireUser();
  const supabase = await createClient();
  const { count: codesLeft } = await supabase
    .from("mfa_recovery_codes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("used_at", null);

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Your details</CardTitle>
          <CardDescription>
            {user.email} · {ROLE_LABEL[user.role]}. To change your email or role, contact your account manager.
          </CardDescription>
        </CardHeader>
        <ProfileForm fullName={user.fullName} phone={user.phone} />
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Two-factor recovery codes</CardTitle>
          <CardDescription>
            You have {codesLeft ?? 0} of 10 unused codes. Each one lets you sign in once if you lose your phone.
          </CardDescription>
        </CardHeader>
        <RegenerateCodesForm />
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Sessions</CardTitle>
          <CardDescription>
            You&apos;re signed out after 30 minutes without activity and 12 hours after signing in. If you think someone
            else has access, sign out everywhere and contact your account manager.
          </CardDescription>
        </CardHeader>
        <SignOutEverywhereForm />
      </Card>
    </div>
  );
}

export default function AccountPage() {
  return (
    <>
      <PageHeader title="Account" />
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </>
  );
}
