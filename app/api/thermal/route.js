import { NextResponse } from "next/server";
import { loadData } from "../../../lib/load-data";
import engine from "../../../lib/engine";

export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    const { variant } = await req.json();
    const { policy, cad } = await loadData();
    const th = engine.thermalFromVariant(policy, cad, variant, false);
    const geo = engine.geometry(policy, cad, variant);
    const override = th.amb !== policy.thermal.t_amb_c || th.h !== policy.thermal.h_w_m2k;
    console.log(JSON.stringify({
      route: "/api/thermal", t_amb_c: th.amb, h_w_m2k: th.h, policy_t_amb_c: policy.thermal.t_amb_c, override,
      fins: variant.thermal.fins.count, fin_height_mm: variant.thermal.fins.height_mm, pad_k: th.padk,
      shadow_check: !!variant.thermal.shadow_check, shadow_factor: Number(th.shadow.toFixed(3)), tj_c: Number(th.tj.toFixed(2)),
    }));
    return NextResponse.json({
      tj: th.tj, rsa: th.rsa, rpad: th.rpad, rjc: th.rjc, rlid: th.rlid, rtotal: th.rtotal, shadow: th.shadow,
      margin_allowed: th.margin_allowed, margin_target: th.margin_target,
      boundary: { t_amb_c: th.amb, h_w_m2k: th.h, policy_t_amb_c: policy.thermal.t_amb_c, override },
      allowed_tj_c: policy.thermal.allowed_tj_c, release_target_c: policy.thermal.release_target_c, geometry: geo,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e.message) }, { status: 500 });
  }
}
