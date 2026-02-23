import { NextResponse } from "next/server";

import { runSinglePageAudit } from "@/lib/seo/audit-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const payload = (await request.json()) as { url?: string };
    const url = payload.url?.trim();

    if (!url) {
      return NextResponse.json(
        { error: "Page URL is required." },
        { status: 400 },
      );
    }

    const data = await runSinglePageAudit(url);
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Single page audit failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
