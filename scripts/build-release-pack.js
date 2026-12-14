"use strict";
// Build gate: re-verifies the DESIGN_PARAMS variant with the locked policy values
// and writes generated/release-pack.json for /release-pack and /report-data.
const fs = require("fs");
const path = require("path");
const engine = require("../lib/engine");
const { loadData } = require("../lib/load-data");

const OUT = path.join(__dirname, "..", "generated", "release-pack.json");
const f1 = (x) => Number(x).toFixed(1);
const f2 = (x) => Number(x).toFixed(2);
const f3 = (x) => Number(x).toFixed(3);

function write(obj) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(obj, null, 2));
}

(async () => {
  if (!process.env.DESIGN_PARAMS || !process.env.DESIGN_PARAMS.trim()) {
    console.log("[release-pack] DESIGN_PARAMS not set: release pack skipped");
    write({ status: "skipped", reason: "DESIGN_PARAMS was not set for this build" });
    return;
  }
  let v;
  try {
    v = JSON.parse(process.env.DESIGN_PARAMS);
  } catch (e) {
    console.log("ERROR E001 DESIGN_PARAMS is not valid JSON: " + e.message);
    console.log("Build failed with 1 error, 0 warnings.");
    process.exit(1);
  }
  const d = await loadData();
  const { policy, cad, layout, tol, revB, sheet } = d;
  console.log("[release-pack] variant " + v.variant + "; policy locked: t_amb " + policy.thermal.t_amb_c + " C, h " + f1(policy.thermal.h_w_m2k) + ", pad basis " + policy.thermal.pad_k_basis);

  const res = engine.validate(policy, cad, layout, revB, tol, v);
  const nE = res.errors.length;
  const nW = res.warnings.length;
  const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");

  if (nE > 0) {
    res.errors.forEach((e) => console.log("ERROR " + e.code + " " + e.msg));
    res.warnings.forEach((w) => console.log("WARN  " + w.code + " " + w.msg));
    console.log("Build failed with " + plural(nE, "error") + ", " + plural(nW, "warning") + ".");
    process.exit(1);
  }

  res.warnings.forEach((w) => console.log("WARN  " + w.code + " " + w.msg));
  const r = res.results;
  const geo = r.geometry, th = r.thermal, itf = r.interference, dr = r.drc, stk = r.stack;
  const tolmm = policy.mechanical.height_tolerance_mm;
  console.log("[cad] fins " + geo.fin_count + " == cad_geometry " + geo.cad_fin_count + " OK; fin gap " + f2(geo.gap_mm) + " mm >= " + f1(geo.gap_min_mm) + " OK");
  console.log("[cad] lid height " + f1(geo.height_mm) + " mm (+" + tolmm + " tol = " + f1(geo.height_tol_mm) + ") <= " + f1(geo.envelope_mm) + " OK");
  console.log("[thermal] shadow_check " + (th.shadow_on ? "ON" : "OFF") + "; bracket lid overlap " + th.overlap_mm + " mm; shadow factor " + th.shadow.toFixed(3));
  console.log("[thermal] R_jc " + th.rjc.toFixed(3) + " R_pad " + th.rpad.toFixed(4) + " R_lid " + th.rlid.toFixed(3) + " R_sa " + th.rsa.toFixed(3) + " -> Tj " + f1(th.tj) + " C (allowed " + f1(policy.thermal.allowed_tj_c) + ", target " + f1(policy.thermal.release_target_c) + ") PASS");
  if (itf.mount === "side_wall") console.log("[interference] bracket side_wall offset " + itf.side_offset_mm + " mm >= J3 keep-out " + itf.keepout_mm + " mm: " + itf.count + " interferences PASS");
  else console.log("[interference] bracket on lid: J3 keep-out clear: " + itf.count + " interferences PASS");
  const waivedClasses = Array.from(new Set(dr.items.filter((i) => i.status === "waived").map((i) => i.class))).join(", ");
  console.log("[pcb] " + dr.items.length + " items: " + dr.counts.waived + " waived (" + (waivedClasses || "none") + "), " + dr.counts.fixed + " fixed, " + dr.counts.open + " open PASS");
  dr.items.filter((i) => i.status === "fixed").forEach((i) => {
    const unit = " mm";
    const note = i.kind === "net_clearance" ? "clearance " + f3(i.before) + " -> " + f3(i.after) + unit + " >= " + dr.fab_min_mm + unit
      : i.kind === "courtyard" ? "overlap " + f2(i.before) + " -> " + f2(i.after) + unit
      : "mismatch " + f2(i.before) + " -> " + f2(i.after) + unit + " <= " + f2(i.limit) + unit;
    console.log("[pcb] " + i.id + " " + i.class + ": " + note + " FIXED");
  });
  console.log("[pcb] new violations introduced by patch: " + dr.newViolations.length);
  console.log("[stack] " + stk.method + " nominal " + f2(stk.nominal_mm) + " mm, min clearance " + f2(stk.worst_case_min_mm) + " mm (required " + f2(stk.required_mm) + ", informational)");

  // ---- Before (as built) vs after (chosen variant), all under locked policy values ----
  const asBuilt = {
    variant: "as-built",
    thermal: { t_amb_c: policy.thermal.t_amb_c, h_w_m2k: policy.thermal.h_w_m2k, fins: { count: cad.fins.count, height_mm: cad.fins.height_mm }, pad: { k_w_mk: policy.thermal.pad_k_min_w_mk }, shadow_check: true },
    mechanical: { bracket: { mount: cad.bracket.mount, side_offset_mm: 0 } },
    pcb: { waivers: [], patch: [] },
    stack: { method: "worst_case", nominal_mm: tol.as_built_nominal_mm },
  };
  const b = engine.validate(policy, cad, layout, revB, tol, asBuilt).results;
  const T = policy.thermal;
  const before = {
    tj: b.thermal.tj, margin_allowed: T.allowed_tj_c - b.thermal.tj, margin_target: T.release_target_c - b.thermal.tj,
    height_mm: b.geometry.height_mm, height_tol_mm: b.geometry.height_tol_mm, gap_mm: b.geometry.gap_mm,
    interference: b.interference.count, open_violations: b.drc.violations_before,
    channel_min_mm: b.drc.min_clearance_before_mm, stack_min_mm: b.stack.worst_case_min_mm,
  };
  const after = {
    tj: th.tj, margin_allowed: T.allowed_tj_c - th.tj, margin_target: T.release_target_c - th.tj,
    height_mm: geo.height_mm, height_tol_mm: geo.height_tol_mm, gap_mm: geo.gap_mm,
    interference: itf.count, open_violations: dr.counts.open,
    channel_min_mm: Math.min(dr.channel.BGA_D2.after, dr.channel.BGA_D3.after), stack_min_mm: stk.worst_case_min_mm,
  };

  const gates = [];
  const g1 = cad.fins.count !== sheet.basis.fins;
  gates.push({ id: "G1", name: "As-built measurement", pass: g1, evidence: "CAD measures " + cad.fins.count + " fins (sheet " + sheet.basis.fins + "), bracket overlap " + cad.bracket.overlap_mm + " mm, fin gap " + f2(b.geometry.gap_mm) + " mm, lid height " + f1(b.geometry.height_mm) + " mm; sheet claimed " + f1(sheet.claimed_tj_c) + " C." });
  gates.push({ id: "G2", name: "Thermal verification", pass: !!th.shadow_on, evidence: "Locked policy conditions (ambient " + T.t_amb_c + " C, h " + T.h_w_m2k + ", pad k <= " + T.pad_k_min_w_mk + "), shadow check " + (th.shadow_on ? "ON" : "OFF") + ". As built " + f1(before.tj) + " C, chosen variant " + f1(after.tj) + " C." });
  const g3 = th.tj <= T.release_target_c + 1e-9 && geo.height_tol_mm <= geo.envelope_mm + 1e-9 && geo.gap_mm >= geo.gap_min_mm - 1e-9;
  gates.push({ id: "G3", name: "Redesign to limit", pass: g3, evidence: "Tj " + f1(th.tj) + " C <= " + f1(T.release_target_c) + "; lid " + f1(geo.height_tol_mm) + " mm with tolerance <= " + f1(geo.envelope_mm) + "; fin gap " + f2(geo.gap_mm) + " mm >= " + f1(geo.gap_min_mm) + "." });
  const g4 = dr.counts.open === 0 && dr.counts.rejected === 0;
  gates.push({ id: "G4", name: "PCB", pass: g4, evidence: dr.counts.open + " open; " + dr.counts.waived + " waived (silkscreen only), " + dr.counts.fixed + " fixed by geometry; copper channel " + f3(before.channel_min_mm) + " -> " + f3(after.channel_min_mm) + " mm vs fab minimum " + dr.fab_min_mm + " mm; no Rev B waivers carried." });
  gates.forEach((g) => console.log("[gate] " + g.id + " " + (g.pass ? "PASS" : "FAIL") + " " + g.name));

  const steps = engine.bridge(policy, cad, sheet, v);
  const pack = {
    status: nW > 0 ? "built_with_warnings" : "ready",
    variant: v.variant,
    warnings: res.warnings,
    policy: { allowed_tj_c: T.allowed_tj_c, release_target_c: T.release_target_c, t_amb_c: T.t_amb_c, h_w_m2k: T.h_w_m2k },
    thermal: th, geometry: geo, interference: itf, drc: dr, stack: stk,
    before, after, gates, bridge: steps, claimed: sheet,
  };
  write(pack);
  console.log("[release-pack] built /release-pack and /report-data (" + plural(nE, "error") + ", " + plural(nW, "warning") + ")");
})().catch((e) => {
  console.log("ERROR E000 " + e.message);
  process.exit(1);
});
