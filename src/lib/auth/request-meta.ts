/** Client IP and user agent from request headers, for the audit log and session records. */
type HeaderBag = { get(name: string): string | null };

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

export function clientIp(headers: HeaderBag): string | null {
  // Vercel and most proxies put the original client first in x-forwarded-for.
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = forwarded || headers.get("x-real-ip")?.trim() || null;
  if (!candidate) return null;
  const ip = candidate.replace(/^::ffff:/, "");
  return IPV4.test(ip) || (IPV6.test(ip) && ip.includes(":")) ? ip : null;
}

export function userAgent(headers: HeaderBag): string | null {
  const ua = headers.get("user-agent");
  return ua ? ua.slice(0, 1000) : null;
}

/** A short, human description of a browser for emails ("Chrome on Android"). */
export function describeDevice(ua: string | null): string {
  if (!ua) return "an unknown browser";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "a browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "an unknown system";
  return `${browser} on ${os}`;
}
