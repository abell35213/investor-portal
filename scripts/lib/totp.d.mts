export function base32Decode(input: string): Buffer;
export function hotp(key: Buffer, counter: number, digits?: number): string;
export function totp(secretBase32: string, options?: { now?: number; step?: number; digits?: number }): string;
export function msUntilNextStep(now?: number, step?: number): number;
