#!/usr/bin/env node
/**
 * Scan worker: a tiny HTTP front for clamd, so the app (on Vercel) can scan uploads without
 * running ClamAV itself. No dependencies.
 *
 *   POST /scan     body: the file bytes (max 26 MiB). Header: Authorization: Bearer $SCANNER_TOKEN.
 *                  200 {"result":"clean"|"infected","signature"?,"scanner"}; 502 when clamd fails.
 *   GET  /health   200 when clamd answers PING, else 503. No token needed, reveals nothing.
 *
 * Environment: SCANNER_TOKEN (required, 32+ characters), PORT (8080), CLAMD_HOST (127.0.0.1),
 * CLAMD_PORT (3310). Run it behind TLS (the hosting platform's HTTPS): clamd itself has no
 * authentication and must never be exposed directly.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";

import { clamdPing, clamdVersion, scanStream } from "./clamd.mjs";

const TOKEN = process.env.SCANNER_TOKEN ?? "";
const PORT = Number(process.env.PORT ?? 8080);
const CLAMD = { host: process.env.CLAMD_HOST ?? "127.0.0.1", port: Number(process.env.CLAMD_PORT ?? 3310) };
const MAX_BYTES = 26 * 1024 * 1024;

if (TOKEN.length < 32) {
  console.error("SCANNER_TOKEN must be set to at least 32 random characters (openssl rand -hex 32).");
  process.exit(1);
}

function authorized(header) {
  if (!header?.startsWith("Bearer ")) return false;
  const given = createHash("sha256").update(header.slice(7)).digest();
  const expected = createHash("sha256").update(TOKEN).digest();
  return timingSafeEqual(given, expected);
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

let scannerName = "ClamAV";
async function refreshScannerName() {
  try {
    scannerName = (await clamdVersion(CLAMD)).slice(0, 200) || "ClamAV";
  } catch {
    /* keep the last known name */
  }
}

/** Yields the request body, refusing anything over MAX_BYTES. */
async function* limitedBody(req) {
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BYTES) throw new Error("body too large");
    yield chunk;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") {
      return send(res, (await clamdPing(CLAMD)) ? 200 : 503, { ok: true });
    }
    if (req.method !== "POST" || req.url !== "/scan") return send(res, 404, { error: "not found" });
    if (!authorized(req.headers.authorization)) return send(res, 401, { error: "unauthorized" });
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > MAX_BYTES) return send(res, 413, { error: "too large" });

    const verdict = await scanStream(limitedBody(req), CLAMD);
    if (verdict.result === "error") {
      console.error("scan failed:", verdict.error);
      return send(res, 502, { result: "error" });
    }
    await refreshScannerName();
    return send(res, 200, { ...verdict, scanner: scannerName });
  } catch (error) {
    console.error("scan request failed:", error instanceof Error ? error.message : error);
    if (!res.headersSent) send(res, 502, { result: "error" });
  }
});

server.requestTimeout = 180_000;
server.listen(PORT, () => {
  console.log(`scan worker listening on :${PORT}, clamd at ${CLAMD.host}:${CLAMD.port}`);
  refreshScannerName();
});
