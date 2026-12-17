import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

import { RecoveryForm } from "./recovery-form";

export const metadata: Metadata = { title: "Use a recovery code · Investor Portal" };

export default function MfaRecoveryPage() {
  return (
    <Card>
      <CardHeader>
        <h1 className="text-2xl font-semibold tracking-tight">Use a recovery code</h1>
        <CardDescription>
          A recovery code removes your old authenticator so you can set up a new one. Each code works once, and
          we&apos;ll email you when one is used.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <RecoveryForm />
        <p className="text-sm text-muted-foreground">
          No codes? Call your account manager. After checking your identity by phone, they can reset two-factor for you.
        </p>
        <Link href="/mfa/verify" className="min-h-6 text-sm underline underline-offset-4">
          Back to code entry
        </Link>
      </CardContent>
    </Card>
  );
}
