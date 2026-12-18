import { isIPv4, isIPv6 } from "node:net";
import { lookup } from "node:dns/promises";

const DISALLOWED_HOSTNAMES = new Set([
  "localhost",
  "postgres",
  "metadata.google.internal",
]);

function isBlockedIpv4Parts(a: number, b: number, c: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6Groups(ip: string): number[] | null {
  let addr = ip.split("%")[0].toLowerCase();
  const lastColon = addr.lastIndexOf(":");
  if (lastColon !== -1 && addr.includes(".")) {
    const v4Part = addr.slice(lastColon + 1);
    if (!isIPv4(v4Part)) return null;
    const octets = v4Part.split(".").map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = addr.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;

  const groups = [
    ...left.map((g) => parseInt(g, 16)),
    ...Array<number>(Math.max(0, missing)).fill(0),
    ...right.map((g) => parseInt(g, 16)),
  ];
  return groups.length === 8 && groups.every((n) => !Number.isNaN(n)) ? groups : null;
}

function isBlockedIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (!groups) return true;

  const isAllZeroPrefix = groups.slice(0, 7).every((g) => g === 0);
  if (isAllZeroPrefix && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }

  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    return isBlockedIpv4Parts(a, b, c);
  }

  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;
  return false;
}

export function isDisallowedExternalHost(rawHostname: string): boolean {
  const host = rawHostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (
    DISALLOWED_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (isIPv4(host)) {
    const [a, b, c] = host.split(".").map(Number);
    return isBlockedIpv4Parts(a, b, c);
  }
  if (isIPv6(host.split("%")[0])) {
    return isBlockedIpv6(host);
  }
  return false;
}

export function validateExternalUrl(
  rawUrl: string,
  fieldName = "url"
): { ok: true; url: string } | { ok: false; error: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (process.env.NODE_ENV === "production") {
      if (parsed.protocol !== "https:") {
        return { ok: false, error: `${fieldName} must use https in production` };
      }
    } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: `${fieldName} must use http or https` };
    }
    if (isDisallowedExternalHost(parsed.hostname)) {
      return { ok: false, error: `Disallowed ${fieldName} host` };
    }
    return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
  } catch {
    return { ok: false, error: `Invalid ${fieldName} format` };
  }
}

export async function validateExternalUrlWithDns(
  rawUrl: string,
  fieldName = "url"
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const baseCheck = validateExternalUrl(rawUrl, fieldName);
  if (!baseCheck.ok) return baseCheck;

  try {
    const parsed = new URL(baseCheck.url);
    const host = parsed.hostname.replace(/^\[|\]$/g, "");
    if (!isIPv4(host) && !isIPv6(host.split("%")[0])) {
      const records = await lookup(host, { all: true });
      if (records.length === 0) {
        return { ok: false, error: `Unable to resolve ${fieldName} host` };
      }
      for (const rec of records) {
        if (isDisallowedExternalHost(rec.address)) {
          return { ok: false, error: `Disallowed ${fieldName} host` };
        }
      }
    }
    return baseCheck;
  } catch {
    return { ok: false, error: `Unable to resolve ${fieldName} host` };
  }
}
