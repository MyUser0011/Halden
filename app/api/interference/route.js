import { NextResponse } from "next/server";
import { loadData } from "../../../lib/load-data";
import engine from "../../../lib/engine";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { variant } = await req.json();
    const d = await loadData();
    const r = engine.interference(d.policy, variant);
    console.log(JSON.stringify({ route: "/api/interference", mount: r.mount, offset_mm: r.side_offset_mm, interference_mm: r.interference_mm }));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
