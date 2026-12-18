import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

import { Enroll } from "./enroll";

export const metadata: Metadata = { title: "Set up two-factor · Investor Portal" };

export default function MfaSetupPage() {
  return (
    <Card>
      <CardHeader>
        <h1 className="text-2xl font-semibold tracking-tight">Set up two-factor sign-in</h1>
        <CardDescription>
          Every account uses an authenticator app. You&apos;ll enter a code from it each time you sign in.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Enroll />
        <form action="/logout" method="post">
          <button type="submit" className="min-h-6 text-sm text-muted-foreground underline underline-offset-4">
            Sign out
          </button>
        </form>
      </CardContent>
    </Card>
  );
}
