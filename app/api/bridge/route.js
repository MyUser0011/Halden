import { NextResponse } from "next/server";
import { loadData } from "../../../lib/load-data";
import engine from "../../../lib/engine";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { variant } = await req.json();
    const d = await loadData();
    const r = { steps: engine.bridge(d.policy, d.cad, d.sheet, variant) };
    console.log(JSON.stringify({ route: "/api/bridge", steps: r.steps.length, final_tj_c: r.steps[r.steps.length - 1].tj }));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
