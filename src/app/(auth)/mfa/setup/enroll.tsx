"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";

import { startEnrollment, verifyEnrollment, type EnrollmentResult, type EnrollmentStart } from "../actions";

export function Enroll() {
  const [factor, setFactor] = useState<EnrollmentStart | null>(null);
  const [state, action] = useActionState<EnrollmentResult, FormData>(verifyEnrollment, {});
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startEnrollment().then(setFactor);
  }, []);

  if (state.ok && state.codes) return <RecoveryCodes codes={state.codes} />;
  if (!factor) return <p role="status" className="text-sm text-muted-foreground">Preparing your QR code…</p>;
  if (!factor.ok) return <Alert variant="destructive">{factor.message}</Alert>;

  return (
    <div className="flex flex-col gap-6">
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
        <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or similar).</li>
        <li>Scan the QR code, or type the setup key below.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- data: URI SVG from Supabase Auth */}
      <img
        src={factor.qrCode}
        alt="QR code to add the Investor Portal to your authenticator app. If you can't scan it, use the setup key below."
        width={200}
        height={200}
        className="mx-auto rounded-md border bg-white p-2"
      />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium" id="setup-key-label">Setup key</p>
        <code aria-labelledby="setup-key-label" data-testid="totp-secret" className="rounded-md bg-muted px-3 py-2 font-mono text-sm break-all">
          {factor.secret}
        </code>
      </div>
      <form action={action} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="factorId" value={factor.factorId} />
        <Field id="code" label="6-digit code" error={state.errors?.code}>
          {(aria) => (
            <Input {...aria} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} pattern="[0-9 ]*" required />
          )}
        </Field>
        <SubmitButton pendingLabel="Checking…">Turn on two-factor</SubmitButton>
      </form>
    </div>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  const download = `data:text/plain;charset=utf-8,${encodeURIComponent(
    `Investor Portal recovery codes\nEach code works once. Keep them somewhere safe.\n\n${text}\n`,
  )}`;
  return (
    <div className="flex flex-col gap-4">
      <Alert variant="success">Two-factor authentication is on.</Alert>
      <h2 className="text-lg font-semibold">Save your recovery codes</h2>
      <p className="text-sm">
        If you lose your phone, each code lets you sign in once and set up a new authenticator.
        <strong> This is the only time they&apos;re shown.</strong> Store them in a password manager or print them.
      </p>
      <ul aria-label="Recovery codes" data-testid="recovery-codes" className="grid grid-cols-2 gap-2 rounded-md bg-muted p-4 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy codes"}
        </Button>
        <Button asChild variant="outline">
          <a href={download} download="investor-portal-recovery-codes.txt">
            Download codes
          </a>
        </Button>
      </div>
      <p aria-live="polite" className="sr-only">{copied ? "Recovery codes copied to the clipboard." : ""}</p>
      <Button asChild>
        <Link href="/">I&apos;ve saved my codes, continue</Link>
      </Button>
    </div>
  );
}
