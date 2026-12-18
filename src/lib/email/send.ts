import "server-only";

import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

import type { EmailMessage } from "./templates";

/**
 * Sends a transactional email.
 *   EMAIL_TRANSPORT=resend  Resend API (needs RESEND_API_KEY and EMAIL_FROM on a verified domain).
 *   EMAIL_TRANSPORT=log     Appends to EMAIL_OUTBOX_PATH (default .outbox/emails.jsonl).
 *                           Local development and Playwright only.
 * Unset: resend when RESEND_API_KEY is set; otherwise log, but only when APP_URL is a local
 * address, so a deployed server never quietly writes invitation links to disk.
 * Email failures never break the user's action; they are reported to the server log.
 */
export async function sendEmail(message: EmailMessage): Promise<void> {
  const transport = process.env.EMAIL_TRANSPORT ?? (process.env.RESEND_API_KEY ? "resend" : isLocalApp() ? "log" : "none");
  try {
    if (transport === "none") throw new Error("no email transport: set RESEND_API_KEY and EMAIL_FROM");
    if (transport === "resend") await sendWithResend(message);
    else await writeToOutbox(message);
  } catch (error) {
    console.error(`email: failed to send "${message.tag}"`, error instanceof Error ? error.message : error);
  }
}

async function sendWithResend(message: EmailMessage) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error("RESEND_API_KEY and EMAIL_FROM must be set for EMAIL_TRANSPORT=resend");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text, tags: [{ name: "type", value: message.tag }] }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
}

async function writeToOutbox(message: EmailMessage) {
  const file = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.EMAIL_OUTBOX_PATH ?? ".outbox/emails.jsonl");
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, JSON.stringify({ ...message, sentAt: new Date().toISOString() }) + "\n", "utf8");
}

function isLocalApp(): boolean {
  const host = new URL(process.env.APP_URL ?? "http://localhost:3000").hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function appUrl(pathname: string): string {
  const base = process.env.APP_URL ?? "http://localhost:3000";
  return new URL(pathname, base).toString();
}
