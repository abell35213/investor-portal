import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { safeNextPath } from "@/lib/auth/gate";

import { VerifyForm } from "./verify-form";

export const metadata: Metadata = { title: "Two-factor code · Investor Portal" };

async function Form({ searchParams }: { searchParams: PageProps<"/mfa/verify">["searchParams"] }) {
  const params = await searchParams;
  return <VerifyForm next={safeNextPath(typeof params.next === "string" ? params.next : null)} />;
}

export default function MfaVerifyPage({ searchParams }: PageProps<"/mfa/verify">) {
  return (
    <Card>
      <CardHeader>
        <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
        <CardDescription>Open your authenticator app and enter the 6-digit code for the Investor Portal.</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <Form searchParams={searchParams} />
        </Suspense>
        <div className="flex flex-col gap-3 text-sm">
          <Link href="/mfa/recovery" className="min-h-6 underline underline-offset-4">
            Lost your phone? Use a recovery code
          </Link>
          <form action="/logout" method="post">
            <button type="submit" className="min-h-6 text-muted-foreground underline underline-offset-4">
              Sign out
            </button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}
