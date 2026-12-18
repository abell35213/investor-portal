import { createHash, randomUUID } from "node:crypto";

/** Long-lived random httpOnly cookie that identifies a browser for new-device emails. */
export const DEVICE_COOKIE = "ip_device";
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60; // the browser maximum

export function newDeviceId(): string {
  return randomUUID();
}

export function isDeviceId(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

/** Only the hash is stored (user_devices.device_hash). */
export function hashDeviceId(deviceId: string): string {
  return createHash("sha256").update(`device:${deviceId}`, "utf8").digest("hex");
}
