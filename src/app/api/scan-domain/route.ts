import { NextResponse } from "next/server";

import { scanDomain } from "@/lib/seo/audit-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const payload = (await request.json()) as { domain?: string };
    const domain = payload.domain?.trim();

    if (!domain) {
      return NextResponse.json(
        { error: "Domain is required." },
        { status: 400 },
      );
    }

    const data = await scanDomain(domain);
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Domain scan failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
