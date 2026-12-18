import { NextRequest } from "next/server";

export type JsonReadResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 413; error: string };

export async function readJsonWithLimit<T>(
  req: NextRequest,
  maxBytes: number
): Promise<JsonReadResult<T>> {
  const contentLength = req.headers.get("content-length");
  if (contentLength !== null) {
    const len = Number(contentLength);
    if (Number.isFinite(len) && len > maxBytes) {
      return { ok: false, status: 413, error: "Request payload too large" };
    }
  }

  let rawText: string;
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return { ok: false, status: 413, error: "Request payload too large" };
          }
          chunks.push(value);
        }
      }
      rawText = Buffer.concat(chunks).toString("utf8");
    } catch {
      return { ok: false, status: 400, error: "Unable to read request body" };
    }
  } else {
    try {
      rawText = await req.text();
    } catch {
      return { ok: false, status: 400, error: "Unable to read request body" };
    }
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return { ok: false, status: 413, error: "Request payload too large" };
    }
  }

  try {
    return { ok: true, data: JSON.parse(rawText) as T };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON request body" };
  }
}
