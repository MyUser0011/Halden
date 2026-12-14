import { NextResponse } from "next/server";
import { loadData, localDraft } from "../../../lib/load-data";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const d = await loadData();
    let draft;
    try { draft = process.env.DESIGN_PARAMS ? JSON.parse(process.env.DESIGN_PARAMS) : localDraft(); } catch (e) { draft = localDraft(); }
    console.log(JSON.stringify({ route: "/api/data", source: d.source }));
    return NextResponse.json({ ...d, draft });
  } catch (e) {
    console.log(JSON.stringify({ route: "/api/data", error: String(e.message) }));
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
