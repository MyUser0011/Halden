import { NextResponse } from "next/server";
import { loadData, localDraft } from "../../../lib/load-data";
import engine from "../../../lib/engine";

export const dynamic = "force-dynamic";

// What is this deployment actually serving? Re-checks the loaded variant with locked policy values.
export async function GET() {
  try {
    const d = await loadData();
    let v, source = "DESIGN_PARAMS (this deployment)";
    try { v = process.env.DESIGN_PARAMS ? JSON.parse(process.env.DESIGN_PARAMS) : null; } catch (e) { v = null; }
    if (!v) { v = localDraft(); source = "built-in draft (DESIGN_PARAMS not set)"; }
    const r = engine.validate(d.policy, d.cad, d.layout, d.revB, d.tol, v);
    const out = {
      variant: v.variant, source, errors: r.errors.length, warnings: r.warnings.length,
      tj_locked: r.results.thermal.tj, open_violations: r.results.drc.counts.open, rejected_waivers: r.results.drc.counts.rejected,
      fixed: r.results.drc.counts.fixed, waived: r.results.drc.counts.waived,
    };
    console.log(JSON.stringify({ route: "/api/summary", ...out }));
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
