/**
 * Minimal clamd client (no dependencies). Speaks the INSTREAM, VERSION and PING commands of
 * clamd's TCP protocol: https://docs.clamav.net/manual/Usage/Scanning.html#clamd
 *
 *   INSTREAM: send "zINSTREAM\0", then chunks of <4-byte big-endian length><bytes>, then a
 *   zero-length chunk. clamd replies "stream: OK", "stream: <Signature> FOUND" or
 *   "... ERROR" (for example "INSTREAM size limit exceeded").
 */
import net from "node:net";

const CHUNK = 64 * 1024;

/** Interpret clamd's reply to INSTREAM. Anything unexpected is an error, never "clean". */
export function parseScanReply(reply) {
  const text = String(reply).replace(/\0+$/, "").trim();
  if (/^stream: OK$/.test(text)) return { result: "clean" };
  const found = /^stream: (.+) FOUND$/.exec(text);
  if (found) return { result: "infected", signature: found[1].slice(0, 500) };
  return { result: "error", error: text.slice(0, 500) || "empty reply" };
}

function command(host, port, timeoutMs, write) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const parts = [];
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error("clamd timed out")));
    socket.on("connect", () => write(socket));
    socket.on("data", (d) => parts.push(d));
    socket.on("error", reject);
    socket.on("close", (hadError) => {
      if (!hadError) resolve(Buffer.concat(parts).toString("utf8"));
    });
  });
}

/**
 * Streams `source` (an async iterable of Uint8Array/Buffer chunks, or one Buffer) to clamd
 * and returns { result: "clean" | "infected" | "error", signature?, error? }.
 */
export async function scanStream(source, { host = "127.0.0.1", port = 3310, timeoutMs = 120_000 } = {}) {
  try {
    const reply = await command(host, port, timeoutMs, async (socket) => {
      try {
        socket.write("zINSTREAM\0");
        const iterable = Buffer.isBuffer(source) || source instanceof Uint8Array ? [source] : source;
        for await (const piece of iterable) {
          const buf = Buffer.from(piece);
          for (let offset = 0; offset < buf.length; offset += CHUNK) {
            const chunk = buf.subarray(offset, offset + CHUNK);
            const len = Buffer.alloc(4);
            len.writeUInt32BE(chunk.length, 0);
            if (!socket.write(Buffer.concat([len, chunk]))) {
              await new Promise((r) => socket.once("drain", r));
            }
          }
        }
        socket.end(Buffer.alloc(4)); // zero-length chunk: end of stream
      } catch (error) {
        socket.destroy(error);
      }
    });
    return parseScanReply(reply);
  } catch (error) {
    return { result: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

export async function clamdVersion({ host = "127.0.0.1", port = 3310, timeoutMs = 5_000 } = {}) {
  const reply = await command(host, port, timeoutMs, (s) => s.end("zVERSION\0"));
  return reply.replace(/\0+$/, "").trim();
}

export async function clamdPing({ host = "127.0.0.1", port = 3310, timeoutMs = 5_000 } = {}) {
  try {
    const reply = await command(host, port, timeoutMs, (s) => s.end("zPING\0"));
    return reply.replace(/\0+$/, "").trim() === "PONG";
  } catch {
    return false;
  }
}
