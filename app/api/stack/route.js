import { NextResponse } from "next/server";
import { loadData } from "../../../lib/load-data";
import engine from "../../../lib/engine";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { variant } = await req.json();
    const d = await loadData();
    const r = engine.stack(d.policy, d.tol, variant);
    console.log(JSON.stringify({ route: "/api/stack", method: r.method, nominal_mm: r.nominal_mm, worst_case_min_mm: r.worst_case_min_mm, rss_min_mm: r.rss_min_mm }));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
