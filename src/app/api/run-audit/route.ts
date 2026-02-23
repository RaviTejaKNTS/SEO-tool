import { NextResponse } from "next/server";

import { runSiteAudit } from "@/lib/seo/audit-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const payload = (await request.json()) as {
      domain?: string;
      sitemaps?: string[];
    };

    const domain = payload.domain?.trim();
    const sitemaps = Array.isArray(payload.sitemaps) ? payload.sitemaps : [];

    if (!domain) {
      return NextResponse.json(
        { error: "Domain is required." },
        { status: 400 },
      );
    }

    const data = await runSiteAudit(domain, sitemaps);
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Audit failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
