import type { Metadata } from "next";
import { Suspense } from "react";

import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { safeNextPath } from "@/lib/auth/gate";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Investor Portal" };

const REASONS: Record<string, string> = {
  idle: "You were signed out after 30 minutes without activity.",
  expired: "Your session reached its 12-hour limit. Please sign in again.",
  signed_out: "You've been signed out.",
  deactivated: "This account has been deactivated. Contact your account manager if you think this is a mistake.",
  reset: "Your two-factor authentication was reset. Sign in to set up your authenticator again.",
};

async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const reason = typeof params.reason === "string" ? REASONS[params.reason] : undefined;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  return (
    <>
      {reason && <Alert>{reason}</Alert>}
      <LoginForm next={next} />
    </>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Card>
      <CardHeader>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <CardDescription>Access is by invitation only. You&apos;ll confirm with your authenticator app next.</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <LoginContent searchParams={searchParams} />
        </Suspense>
      </CardContent>
    </Card>
  );
}
