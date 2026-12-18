import net from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseScanReply, scanStream } from "../../scan-worker/clamd.mjs";

const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

/** A fake clamd: decodes INSTREAM framing and answers like the real one. */
let server: net.Server;
let port = 0;
const received: Buffer[] = [];

beforeAll(async () => {
  server = net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    let header = false;
    const payload: Buffer[] = [];
    socket.on("data", (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      if (!header) {
        const end = buf.indexOf(0);
        if (end < 0) return;
        if (buf.subarray(0, end).toString() !== "zINSTREAM") return socket.end("UNKNOWN COMMAND\0");
        buf = buf.subarray(end + 1);
        header = true;
      }
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (len === 0) {
          const all = Buffer.concat(payload);
          received.push(all);
          return socket.end(all.includes(EICAR) ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
        }
        if (buf.length < 4 + len) return;
        payload.push(buf.subarray(4, 4 + len));
        buf = buf.subarray(4 + len);
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as net.AddressInfo).port;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("clamd INSTREAM client (scan worker)", () => {
  it("streams a clean file in framed chunks and reads OK", async () => {
    const file = Buffer.alloc(200_000, 7); // several 64 KB chunks
    expect(await scanStream(file, { host: "127.0.0.1", port })).toEqual({ result: "clean" });
    expect(received.at(-1)!.equals(file)).toBe(true);
  });

  it("reports the EICAR test file as infected", async () => {
    expect(await scanStream(Buffer.from(EICAR), { host: "127.0.0.1", port })).toEqual({ result: "infected", signature: "Eicar-Test-Signature" });
  });

  it("accepts an async iterable body (the HTTP request stream)", async () => {
    async function* parts() {
      yield Buffer.from("%PDF-1.7 part one ");
      yield Buffer.from("part two");
    }
    expect(await scanStream(parts(), { host: "127.0.0.1", port })).toEqual({ result: "clean" });
    expect(received.at(-1)!.toString()).toBe("%PDF-1.7 part one part two");
  });

  it("is an error, never clean, when clamd can't be reached", async () => {
    const verdict = await scanStream(Buffer.from("x"), { host: "127.0.0.1", port: 1, timeoutMs: 2000 });
    expect(verdict.result).toBe("error");
  });

  it("is an error when the body stream fails", async () => {
    async function* broken() {
      yield Buffer.from("start");
      throw new Error("body too large");
    }
    expect((await scanStream(broken(), { host: "127.0.0.1", port })).result).toBe("error");
  });

  it.each([
    ["stream: OK\0", { result: "clean" }],
    ["stream: Win.Test.EICAR_HDB-1 FOUND\0", { result: "infected", signature: "Win.Test.EICAR_HDB-1" }],
    ["INSTREAM size limit exceeded. ERROR\0", { result: "error", error: "INSTREAM size limit exceeded. ERROR" }],
    ["", { result: "error", error: "empty reply" }],
    ["stream: OK but more", { result: "error", error: "stream: OK but more" }],
  ])("parses %j", (reply, expected) => {
    expect(parseScanReply(reply)).toEqual(expected);
  });
});
