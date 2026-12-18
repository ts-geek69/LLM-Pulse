import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { providerKeys } from "@/db/schema";
import { isAdminAuthenticated, isSameOriginMutation } from "@/lib/auth";
import { encryptSecret, maskProviderKey } from "@/lib/crypto";
import { SUPPORTED_PROVIDERS } from "@/lib/providers/registry";
import { validateExternalUrlWithDns } from "@/lib/url-validation";
import { desc, eq } from "drizzle-orm";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rows = await db
    .select({
      id: providerKeys.id,
      provider: providerKeys.provider,
      label: providerKeys.label,
      keyHint: providerKeys.keyHint,
      baseUrl: providerKeys.baseUrl,
      isActive: providerKeys.isActive,
      createdAt: providerKeys.createdAt,
    })
    .from(providerKeys)
    .orderBy(desc(providerKeys.createdAt));

  return NextResponse.json({ providerKeys: rows, supportedProviders: SUPPORTED_PROVIDERS });
}

export async function POST(req: NextRequest) {
  if (!isSameOriginMutation(req.headers)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    provider?: string;
    label?: string;
    apiKey?: string;
    baseUrl?: string;
  };

  const provider = body.provider?.toLowerCase().trim();
  if (!provider || !SUPPORTED_PROVIDERS.includes(provider)) {
    return NextResponse.json(
      { error: `Provider must be one of: ${SUPPORTED_PROVIDERS.join(", ")}` },
      { status: 400 }
    );
  }
  if (!body.label?.trim() || !body.apiKey?.trim()) {
    return NextResponse.json({ error: "label and apiKey are required" }, { status: 400 });
  }

  let normalizedBaseUrl: string | null = null;
  if (body.baseUrl?.trim()) {
    const validation = await validateExternalUrlWithDns(body.baseUrl, "baseUrl");
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }
    normalizedBaseUrl = validation.url;
  }

  const encryptedKey = encryptSecret(body.apiKey.trim());
  const keyHint = maskProviderKey(body.apiKey.trim());

  const [created] = await db
    .insert(providerKeys)
    .values({
      provider,
      label: body.label.trim(),
      encryptedKey,
      keyHint,
      baseUrl: normalizedBaseUrl,
    })
    .returning({
      id: providerKeys.id,
      provider: providerKeys.provider,
      label: providerKeys.label,
      keyHint: providerKeys.keyHint,
      baseUrl: providerKeys.baseUrl,
      isActive: providerKeys.isActive,
      createdAt: providerKeys.createdAt,
    });

  return NextResponse.json({ providerKey: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json()) as { id?: string; isActive?: boolean };
  if (!body.id || typeof body.isActive !== "boolean") {
    return NextResponse.json({ error: "id and isActive are required" }, { status: 400 });
  }
  await db
    .update(providerKeys)
    .set({ isActive: body.isActive })
    .where(eq(providerKeys.id, body.id));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  await db.delete(providerKeys).where(eq(providerKeys.id, id));
  return NextResponse.json({ ok: true });
}
