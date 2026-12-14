import { NextResponse } from "next/server";
import { loadData } from "../../../lib/load-data";
import engine from "../../../lib/engine";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { variant } = await req.json();
    const d = await loadData();
    const r = engine.drc(d.policy, d.layout, d.revB, variant);
    console.log(JSON.stringify({ route: "/api/drc", counts: r.counts, traces_on_l1: r.channel.traces_on_l1 }));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
