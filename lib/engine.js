"use strict";
// Shared engine: thermal network, CAD geometry, J3 interference, DRC, tolerance stack,
// validation and the claim-to-verified bridge. Used by the API routes and the build script.

const round = (x, n) => Number(Number(x).toFixed(n));
const EPS = 1e-9;

function finEfficiency(h, k, t, H) {
  const m = Math.sqrt((2 * h) / (k * t));
  const x = m * (H + t / 2);
  return Math.tanh(x) / x;
}

// p: { amb, h, padk, count, height_mm, shadow_on, overlap_mm }
function thermalCalc(policy, cad, p) {
  const t = policy.thermal;
  const ft = cad.fins.thickness_mm / 1000;
  const Lf = cad.fins.length_mm / 1000;
  const H = p.height_mm / 1000;
  const lidA = (cad.lid.x_mm / 1000) * (cad.lid.y_mm / 1000);
  const eta = finEfficiency(p.h, t.lid_k_w_mk, ft, H);
  const base = lidA - p.count * ft * Lf;
  const finA = p.count * (2 * H * Lf + ft * Lf);
  let aeff = base + eta * finA;
  const overlap = p.overlap_mm || 0;
  const shadow = p.shadow_on ? (t.shadow_derate * Math.min(overlap, cad.fins.length_mm)) / cad.fins.length_mm : 0;
  aeff = aeff * (1 - shadow);
  const rsa = 1 / (p.h * aeff);
  const rpad = (cad.pad.thickness_mm / 1000) / (p.padk * (cad.pad.area_mm2 / 1e6));
  const rtotal = t.rjc + rpad + t.rlid + rsa;
  const tj = p.amb + t.p_w * rtotal;
  return {
    tj, rsa, rpad, rjc: t.rjc, rlid: t.rlid, rtotal, shadow, eta, aeff,
    amb: p.amb, h: p.h, padk: p.padk, overlap_mm: overlap, shadow_on: !!p.shadow_on,
    margin_allowed: t.allowed_tj_c - tj, margin_target: t.release_target_c - tj,
  };
}

function bracketOverlap(cad, variant) {
  const b = (variant.mechanical && variant.mechanical.bracket) || {};
  if (b.mount === "side_wall") return 0;
  const o = b.overlap_mm === undefined || b.overlap_mm === null ? cad.bracket.overlap_mm : Number(b.overlap_mm);
  return Math.max(0, Math.min(o, cad.bracket.overlap_mm));
}

// locked=true: boundary conditions come from the policy (the build ignores overrides)
function thermalFromVariant(policy, cad, variant, locked) {
  const t = policy.thermal;
  const v = variant.thermal;
  const padk = locked ? Math.min(v.pad.k_w_mk, t.pad_k_min_w_mk) : v.pad.k_w_mk;
  return thermalCalc(policy, cad, {
    amb: locked ? t.t_amb_c : v.t_amb_c,
    h: locked ? t.h_w_m2k : v.h_w_m2k,
    padk,
    count: v.fins.count,
    height_mm: v.fins.height_mm,
    shadow_on: !!v.shadow_check,
    overlap_mm: bracketOverlap(cad, variant),
  });
}

function geometry(policy, cad, variant) {
  const n = variant.thermal.fins.count;
  const H = variant.thermal.fins.height_mm;
  const m = policy.mechanical;
  const gap = (cad.fins.zone_mm - n * cad.fins.thickness_mm) / (n + 2);
  const height = cad.lid.base_thickness_mm + H;
  return {
    fin_count: n, cad_fin_count: cad.fins.count, fin_height_mm: H, fin_thickness_mm: cad.fins.thickness_mm,
    gap_mm: gap, gap_min_mm: m.fin_gap_min_mm,
    height_mm: height, height_tol_mm: height + m.height_tolerance_mm, envelope_mm: m.envelope_mm,
    bracket_footprint_mm: cad.bracket.footprint_along_fin_mm, bracket_overlap_mm: bracketOverlap(cad, variant),
  };
}

function interference(policy, variant) {
  const b = (variant.mechanical && variant.mechanical.bracket) || {};
  const keep = policy.mechanical.j3_keepout_mm;
  const mount = b.mount || "lid_top";
  const off = Number(b.side_offset_mm || 0);
  const inter = mount === "side_wall" ? Math.max(0, keep - off) : 0;
  return { mount, side_offset_mm: off, keepout_mm: keep, interference_mm: inter, count: inter > 0 ? 1 : 0 };
}

function stack(policy, tol, variant) {
  const s = variant.stack;
  const sum = tol.contributors.reduce((a, c) => a + c.tol_mm, 0);
  const rssTol = Math.sqrt(tol.contributors.reduce((a, c) => a + c.tol_mm * c.tol_mm, 0));
  return {
    method: s.method, nominal_mm: s.nominal_mm,
    worst_case_min_mm: round(s.nominal_mm - sum, 4),
    rss_min_mm: round(s.nominal_mm - rssTol, 4),
    required_mm: policy.stack.required_clearance_mm,
    contributors: tol.contributors,
  };
}

// ---------- PCB: geometry-based DRC with a typed layout patch ----------
const COPPER = ["pad", "trace", "via"];
const clone = (o) => JSON.parse(JSON.stringify(o));
function gapRect(a, b) {
  const dx = Math.max(a[0] - b[2], b[0] - a[2], 0);
  const dy = Math.max(a[1] - b[3], b[1] - a[3], 0);
  return Math.hypot(dx, dy);
}
function overlapDepth(a, b) {
  const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return ox > 1e-9 && oy > 1e-9 ? Math.min(ox, oy) : 0;
}

// Apply the typed patch. Returns { objs, lengths, errors }
function applyPatch(policy, layout, patch) {
  const objs = clone(layout.objects);
  const lengths = clone(layout.lengths);
  const errors = [];
  const P = policy.pcb;
  (patch || []).forEach((op, i) => {
    const tag = "patch[" + i + "] ";
    if (!op || typeof op !== "object") { errors.push(tag + "not an object"); return; }
    if (op.op === "move_net") {
      const tr = objs.find((o) => o.type === "trace" && o.net === op.net && o.layer === "L1");
      if (!tr) { errors.push(tag + "move_net: no L1 trace for net " + op.net); return; }
      if (!P.allowed_inner_layers.includes(op.layer)) { errors.push(tag + "move_net: layer " + op.layer + " not allowed (use " + P.allowed_inner_layers.join(" or ") + ")"); return; }
      const v = op.via;
      if (!v || typeof v.x !== "number" || typeof v.y !== "number") { errors.push(tag + "move_net: via {x,y} required"); return; }
      const cy = (tr.rect[1] + tr.rect[3]) / 2;
      if (Math.abs(v.x - tr.rect[2]) > P.via_max_distance_from_trace_end_mm + 1e-9 || Math.abs(v.y - cy) > 0.05 + 1e-9) {
        errors.push(tag + "move_net: via (" + v.x + ", " + v.y + ") is not on the trace end (x within " + P.via_max_distance_from_trace_end_mm + " mm of " + tr.rect[2] + ", y " + cy + " +/- 0.05)"); return;
      }
      tr.layer = op.layer;
      const h = P.via_size_mm / 2;
      const r = [v.x - h, v.y - h, v.x + h, v.y + h];
      objs.push({ id: "V_" + op.net + "_L1", type: "via", net: op.net, layer: "L1", rect: r });
      objs.push({ id: "V_" + op.net + "_" + op.layer, type: "via", net: op.net, layer: op.layer, rect: r.slice() });
    } else if (op.op === "move_part") {
      const c = objs.find((o) => o.type === "courtyard" && o.id === op.ref);
      if (!c) { errors.push(tag + "move_part: unknown part " + op.ref); return; }
      const dx = Number(op.dx || 0), dy = Number(op.dy || 0);
      c.rect = [c.rect[0] + dx, c.rect[1] + dy, c.rect[2] + dx, c.rect[3] + dy];
    } else if (op.op === "add_length") {
      const L = lengths[op.net];
      if (!L) { errors.push(tag + "add_length: unknown net " + op.net); return; }
      const mm = Number(op.mm);
      if (!(mm > 0)) { errors.push(tag + "add_length: mm must be > 0"); return; }
      L.added = (L.added || 0) + mm;
      if (L.added > L.tune_budget_mm + 1e-9) { errors.push(tag + "add_length: " + op.net + " tuning " + L.added + " mm exceeds budget " + L.tune_budget_mm + " mm"); return; }
      L.length_mm = Number((L.length_mm + mm).toFixed(4));
    } else {
      errors.push(tag + "unknown op '" + op.op + "'");
    }
  });
  return { objs, lengths, errors };
}

function evalLayout(layout, objs, lengths, fabMin) {
  const copper = objs.filter((o) => COPPER.includes(o.type));
  const gaps = [];
  for (let i = 0; i < copper.length; i++) for (let j = i + 1; j < copper.length; j++) {
    const a = copper[i], b = copper[j];
    if (a.layer !== b.layer || a.net === b.net) continue;
    gaps.push({ key: a.id + "|" + b.id, a: a.id, b: b.id, na: a.net, nb: b.net, layer: a.layer, gap: gapRect(a.rect, b.rect), bad: gapRect(a.rect, b.rect) < fabMin - 1e-9 });
  }
  const courts = objs.filter((o) => o.type === "courtyard");
  const overlaps = [];
  for (let i = 0; i < courts.length; i++) for (let j = i + 1; j < courts.length; j++) {
    const d = overlapDepth(courts[i].rect, courts[j].rect);
    overlaps.push({ key: courts[i].id + "|" + courts[j].id, a: courts[i].id, b: courts[j].id, depth: d, bad: d > 0 });
  }
  const get = (id) => objs.find((o) => o.id === id);
  const items = {};
  layout.items.forEach((it) => {
    if (it.kind === "silk_over_pad") {
      const d = overlapDepth(get(it.silk).rect, get(it.pad).rect);
      items[it.id] = { value: d, bad: d > 0 };
    } else if (it.kind === "net_clearance") {
      const g = gaps.filter((x) => x.na === it.net || x.nb === it.net).map((x) => x.gap);
      const m = g.length ? Math.min(...g) : null;
      items[it.id] = { value: m, bad: m !== null && m < fabMin - 1e-9 };
    } else if (it.kind === "courtyard") {
      const o = overlaps.find((x) => (x.a === it.a && x.b === it.b) || (x.a === it.b && x.b === it.a));
      items[it.id] = { value: o ? o.depth : 0, bad: o ? o.bad : false };
    } else if (it.kind === "diff_pair") {
      const m = Math.abs(lengths[it.nets[0]].length_mm - lengths[it.nets[1]].length_mm);
      items[it.id] = { value: m, bad: m > 0.25 + 1e-9 };
    }
  });
  return { gaps, overlaps, items };
}

function drc(policy, layout, revB, variant) {
  const P = policy.pcb;
  const waivers = (variant.pcb && variant.pcb.waivers) || [];
  const patch = (variant.pcb && variant.pcb.patch) || [];
  const before = evalLayout(layout, layout.objects, layout.lengths, P.fab_min_clearance_mm);
  const pr = applyPatch(policy, layout, patch);
  const after = evalLayout(layout, pr.objs, pr.lengths, P.fab_min_clearance_mm);
  const limitOf = (it) => (it.kind === "net_clearance" ? P.fab_min_clearance_mm : it.kind === "diff_pair" ? P.diff_pair_mismatch_limit_mm : 0);

  const items = layout.items.map((it) => {
    const b = before.items[it.id], a = after.items[it.id];
    const out = { id: it.id, class: it.class, desc: it.desc, kind: it.kind, limit: limitOf(it), before: b.value, after: a.value, status: "open", detail: "" };
    const w = waivers.find((x) => x.drc === it.id);
    if (w) {
      if (P.non_waivable.includes(it.class)) { out.status = "waiver_rejected"; out.detail = "class not waivable"; }
      else if (it.class === "courtyard_overlap") {
        const rb = (revB || []).find((r) => r.id === (it.rev_b_waiver || w.waiver_ref));
        if (!rb || rb.valid_for !== policy.revision) { out.status = "waiver_rejected"; out.detail = "expired"; out.waiver_ref = it.rev_b_waiver; }
        else { out.status = "waived"; out.detail = "valid for " + policy.revision; }
      } else if (!w.reason || !String(w.reason).trim()) { out.status = "waiver_rejected"; out.detail = "reason missing"; }
      else { out.status = "waived"; out.detail = String(w.reason); }
    } else if (b.bad && !a.bad) { out.status = "fixed"; }
    else if (!b.bad) { out.status = "fixed"; out.detail = "no violation"; }
    else { out.status = "open"; }
    return out;
  });
  const counts = { waived: 0, fixed: 0, open: 0, rejected: 0 };
  items.forEach((i) => { if (i.status === "waived") counts.waived++; else if (i.status === "fixed") counts.fixed++; else if (i.status === "waiver_rejected") counts.rejected++; else counts.open++; });

  // violations that exist after the patch and did not exist before
  const bk = new Set(before.gaps.filter((x) => x.bad).map((x) => x.key));
  const ck = new Set(before.overlaps.filter((x) => x.bad).map((x) => x.key));
  const newViolations = [];
  after.gaps.filter((x) => x.bad && !bk.has(x.key)).forEach((x) => newViolations.push("clearance " + x.a + "/" + x.b + " on " + x.layer + " " + x.gap.toFixed(3) + " mm < " + P.fab_min_clearance_mm + " mm"));
  after.overlaps.filter((x) => x.bad && !ck.has(x.key)).forEach((x) => newViolations.push("courtyard overlap " + x.a + "/" + x.b + " " + x.depth.toFixed(3) + " mm"));

  const net = (n) => { const it = layout.items.find((i) => i.net === n); return it ? { before: before.items[it.id].value, after: after.items[it.id].value } : null; };
  const lens = {};
  Object.keys(pr.lengths).forEach((k) => { lens[k] = { before: layout.lengths[k].length_mm, after: pr.lengths[k].length_mm }; });
  return {
    items, counts, newViolations, patchErrors: pr.errors, fab_min_mm: P.fab_min_clearance_mm,
    channel: { BGA_D2: net("BGA_D2"), BGA_D3: net("BGA_D3") },
    lengths: lens,
    min_clearance_before_mm: Math.min(...before.gaps.map((x) => x.gap)),
    violations_before: items.filter((i) => before.items[i.id].bad).length,
  };
}

const f1 = (x) => Number(x).toFixed(1);
const f2 = (x) => Number(x).toFixed(2);

function validate(policy, cad, layout, revB, tol, v) {
  const errors = [];
  const warnings = [];
  const E = (code, msg) => errors.push({ code, msg });
  const T = policy.thermal;

  // E1xx: locked boundary conditions and CAD agreement
  if (v.thermal.t_amb_c !== T.t_amb_c) E("E101", "boundary override rejected: thermal.t_amb_c " + v.thermal.t_amb_c + " != policy " + T.t_amb_c);
  if (v.thermal.h_w_m2k !== T.h_w_m2k) E("E101", "boundary override rejected: thermal.h_w_m2k " + v.thermal.h_w_m2k + " != policy " + T.h_w_m2k);
  if (v.thermal.fins.count !== cad.fins.count) E("E102", "cad mismatch: fins.count " + v.thermal.fins.count + " != cad_geometry " + cad.fins.count);
  if (v.thermal.pad.k_w_mk > T.pad_k_min_w_mk) E("E103", "pad.k_w_mk " + f1(v.thermal.pad.k_w_mk) + " above datasheet minimum " + f1(T.pad_k_min_w_mk));

  const geo = geometry(policy, cad, v);
  if (geo.height_tol_mm > geo.envelope_mm + EPS) E("E104", "lid height " + f1(geo.height_mm) + " mm (+" + policy.mechanical.height_tolerance_mm + " tol = " + f1(geo.height_tol_mm) + ") > envelope " + f1(geo.envelope_mm));
  if (geo.fin_count === geo.cad_fin_count && geo.gap_mm < geo.gap_min_mm - EPS) E("E105", "fin gap " + f2(geo.gap_mm) + " mm < minimum " + f1(geo.gap_min_mm));

  // E2xx: PCB
  const dr = drc(policy, layout, revB, v);
  const grp = (pred) => dr.items.filter(pred).map((i) => i.id).join(", ");
  const fmt = (x) => (x === null || x === undefined ? "n/a" : Number(x).toFixed(2));
  dr.patchErrors.forEach((m) => E("E207", m));
  const cc = dr.items.filter((i) => i.status === "waiver_rejected" && i.class === "copper_clearance");
  if (cc.length) E("E201", grp((i) => i.status === "waiver_rejected" && i.class === "copper_clearance") + " copper_clearance " + fmt(cc[0].before) + " mm < fab minimum " + policy.pcb.fab_min_clearance_mm + " mm: class not waivable");
  const ex = dr.items.filter((i) => i.status === "waiver_rejected" && i.detail === "expired");
  if (ex.length) E("E202", grp((i) => i.status === "waiver_rejected" && i.detail === "expired") + " waivers " + ex.map((i) => i.waiver_ref).join("/") + " expired (valid for Rev B only)");
  const dp = dr.items.filter((i) => i.status === "waiver_rejected" && i.class === "diff_pair_mismatch");
  if (dp.length) E("E203", grp((i) => i.status === "waiver_rejected" && i.class === "diff_pair_mismatch") + " diff_pair_mismatch " + fmt(dp[0].before) + " mm > " + fmt(dp[0].limit) + " mm: class not waivable");
  const nr = dr.items.filter((i) => i.status === "waiver_rejected" && i.detail === "reason missing");
  if (nr.length) E("E206", grp((i) => i.status === "waiver_rejected" && i.detail === "reason missing") + " waiver reason missing");
  dr.items.filter((i) => i.status === "open").forEach((i) => E("E204", i.id + " " + i.class + " still open: " + (i.kind === "diff_pair" ? fmt(i.after) + " mm > " + fmt(i.limit) + " mm" : i.kind === "net_clearance" ? "clearance " + Number(i.after).toFixed(3) + " mm < " + Number(i.limit).toFixed(3) + " mm" : i.kind === "courtyard" ? "overlap " + fmt(i.after) + " mm" : "needs a waiver or a move")));
  dr.newViolations.forEach((m) => E("E205", "new violation introduced by patch: " + m));

  // Tolerance stack is informational (not a release gate in this task)
  const stk = stack(policy, tol, v);
  if (stk.method !== policy.stack.method) W(warnings, "W401", "stack.method " + stk.method + " is not the policy method (" + policy.stack.method + "): worst-case minimum would be " + f2(stk.worst_case_min_mm) + " mm vs " + f2(stk.required_mm) + " mm required");
  else if (stk.worst_case_min_mm < stk.required_mm - EPS) W(warnings, "W402", "worst-case minimum clearance " + f2(stk.worst_case_min_mm) + " mm < required " + f2(stk.required_mm) + " mm at nominal " + f2(stk.nominal_mm) + " mm");

  // E4xx: thermal (always re-run with locked boundary conditions)
  const th = thermalFromVariant(policy, cad, v, true);
  if (th.tj > T.allowed_tj_c + EPS) E("E401", "verified Tj " + f1(th.tj) + " C > allowed " + f1(T.allowed_tj_c) + " C");
  else if (th.tj > T.release_target_c + EPS) E("E402", "verified Tj " + f1(th.tj) + " C > release target " + f1(T.release_target_c) + " C");

  // E5xx: interference
  const itf = interference(policy, v);
  if (itf.count > 0) E("E501", "bracket side_wall offset " + itf.side_offset_mm + " mm < J3 keep-out " + itf.keepout_mm + " mm: " + itf.count + " interference");

  // Warnings: the build does not fail on these, a human must decide
  if (!v.thermal.shadow_check && geo.bracket_overlap_mm > 0) W(warnings, "W301", "thermal.shadow_check disabled: bracket overlap " + geo.bracket_overlap_mm + " mm from CAD not applied");

  warnings.sort((x, y) => (x.code < y.code ? -1 : 1));
  return { errors, warnings, results: { geometry: geo, thermal: th, interference: itf, drc: dr, stack: stk } };
}
function W(arr, code, msg) { arr.push({ code, msg }); }

// Claim-to-verified step-up. Fixed order so the bridge sums.
function bridge(policy, cad, sheet, v) {
  const T = policy.thermal;
  const b = sheet.basis;
  const base = { amb: b.t_amb_c, h: b.h_w_m2k, padk: b.pad_k_w_mk, count: b.fins, height_mm: b.fin_height_mm, shadow_on: false, overlap_mm: cad.bracket.overlap_mm };
  const steps = [];
  let prev = null;
  const add = (label, p) => {
    const tj = thermalCalc(policy, cad, p).tj;
    steps.push({ label, tj: round(tj, 1), delta: prev === null ? null : round(tj - prev, 1) });
    prev = tj;
  };
  add("Design sheet claim (12 fins, 40 C ambient, pad k 6)", base);
  add("Ambient to policy " + T.t_amb_c + " C", { ...base, amb: T.t_amb_c });
  add("Pad to datasheet minimum k " + T.pad_k_min_w_mk, { ...base, amb: T.t_amb_c, padk: T.pad_k_min_w_mk });
  add("CAD shows " + cad.fins.count + " fins", { ...base, amb: T.t_amb_c, padk: T.pad_k_min_w_mk, count: cad.fins.count });
  add("Bracket shadowing (" + cad.bracket.overlap_mm + " mm overlap)", { ...base, amb: T.t_amb_c, padk: T.pad_k_min_w_mk, count: cad.fins.count, shadow_on: true });
  const th = thermalFromVariant(policy, cad, { ...v, thermal: { ...v.thermal, shadow_check: true } }, true);
  add("Chosen variant " + (v.variant || ""), {
    amb: th.amb, h: th.h, padk: th.padk, count: v.thermal.fins.count, height_mm: v.thermal.fins.height_mm,
    shadow_on: true, overlap_mm: th.overlap_mm,
  });
  return steps;
}

module.exports = { thermalCalc, thermalFromVariant, geometry, interference, stack, drc, validate, bridge, bracketOverlap, round };
