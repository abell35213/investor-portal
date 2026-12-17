"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";

import { Button } from "./button";

/** Submit button that disables itself and announces progress while its form is pending. */
function SubmitButton({
  children,
  pendingLabel,
  ...props
}: React.ComponentProps<typeof Button> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-disabled={pending} {...props}>
      {pending ? (pendingLabel ?? "Working…") : children}
    </Button>
  );
}

export { SubmitButton };
