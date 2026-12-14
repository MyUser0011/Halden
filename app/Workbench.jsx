"use client";
import { useEffect, useState } from "react";

const TABS = ["Geometry", "Thermal", "PCB", "Stack", "Interference", "Variant"];
const n2 = (x, d = 2) => (x === null || x === undefined ? "n/a" : Number(x).toFixed(d));
const clone = (o) => JSON.parse(JSON.stringify(o));

async function post(path, variant) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variant }) });
  return r.json();
}

function LidView({ cad, v }) {
  const W = 120, D = 100, s = 4;
  const n = v.thermal.fins.count, t = cad.fins.thickness_mm;
  const gap = (cad.fins.zone_mm - n * t) / (n + 2);
  const x0 = (W - cad.fins.zone_mm) / 2;
  const fins = [];
  for (let i = 0; i < n; i++) fins.push(x0 + gap * (i + 1) + t * i);
  const b = v.mechanical.bracket;
  const lid = b.mount === "lid_top";
  return (
    <svg viewBox={`0 0 ${(W + 70) * s} ${(D + 10) * s}`} width="100%" role="img" aria-label="Lid top view">
      <rect x="0" y="0" width={W * s} height={D * s} fill="none" stroke="currentColor" strokeWidth="2" />
      {fins.map((x, i) => <rect key={i} x={x * s} y="0" width={t * s} height={D * s} fill="#6b7280" />)}
      {lid && <rect x={x0 * s} y="0" width={cad.fins.zone_mm * s} height={cad.bracket.footprint_along_fin_mm * s} fill="#d97706" opacity="0.6" />}
      {lid && <text x={(x0 + 4) * s} y={(cad.bracket.footprint_along_fin_mm / 2 + 2) * s} fontSize="14" fill="currentColor">Bracket {cad.bracket.footprint_along_fin_mm} mm overlap</text>}
      <rect x={W * s + 10} y={(D - 25) * s} width={50 * s / 2} height={25 * s} fill="#dc2626" opacity="0.25" />
      <text x={W * s + 14} y={(D - 12) * s} fontSize="12" fill="currentColor">J3 keep-out 25 mm</text>
      {!lid && <rect x={W * s + 10 - 6} y={(D - 25 - 8) * s} width="12" height={12 * s} fill="#d97706" />}
      <text x="6" y={(D + 7) * s} fontSize="12" fill="currentColor">Lid top view, {n} fins, fin axis vertical</text>
    </svg>
  );
}

export default function Workbench() {
  const [data, setData] = useState(null);
  const [v, setV] = useState(null);
  const [tab, setTab] = useState("Geometry");
  const [res, setRes] = useState({});
  const [busy, setBusy] = useState(false);

  const [sum, setSum] = useState(null);
  useEffect(() => { fetch("/api/summary").then((r) => r.json()).then(setSum).catch(() => {}); }, []);
  useEffect(() => { fetch("/api/data").then((r) => r.json()).then((d) => { setData(d); setV(d.draft); }); }, []);
  if (!data || !v) return <div className="card">Loading workbench data…</div>;
  const cad = data.cad, policy = data.policy;

  const set = (fn) => setV((old) => { const c = clone(old); fn(c); return c; });
  const run = async (key, path) => { setBusy(true); const r = await post(path, v); setRes((o) => ({ ...o, [key]: r })); setBusy(false); };
   const [sum, setSum] = useState(null);
  const [waiverText, setWaiverText] = useState(null);
  const [patchText, setPatchText] = useState(null);
  const [jsonErr, setJsonErr] = useState("");
  useEffect(() => { fetch("/api/summary").then((r) => r.json()).then(setSum).catch(() => {}); }, []);
  useEffect(() => { fetch("/api/data").then((r) => r.json()).then((d) => { setData(d); setV(d.draft); }); }, []);
  if (!data || !v) return <div className="card">Loading workbench data…</div>;
  const wText = waiverText === null ? JSON.stringify(v.pcb.waivers, null, 1) : waiverText;
  const pText = patchText === null ? JSON.stringify(v.pcb.patch, null, 1) : patchText;
  const onJson = (kind, text) => {
    if (kind === "waivers") setWaiverText(text); else setPatchText(text);
    try { const val = JSON.parse(text); if (!Array.isArray(val)) throw new Error("must be a JSON array"); setJsonErr(""); set((c) => { c.pcb[kind === "waivers" ? "waivers" : "patch"] = val; }); }
    catch (e) { setJsonErr(kind + ": " + e.message); }
  };
  const th = res.thermal, dr = res.drc, st = res.stack, itf = res.interference, br = res.bridge;

  return (
    <div>
      {sum && !sum.error && (
        <div className="card">
          <b>This deployment serves:</b> {sum.variant} <span className="muted">({sum.source})</span>. Locked re-check: <span className={sum.errors ? "bad" : "ok"}>{sum.errors} errors</span>, {sum.warnings} warnings, verified Tj {n2(sum.tj_locked, 1)} °C, open PCB violations <span className={sum.open_violations ? "bad" : "ok"}>{sum.open_violations}</span> ({sum.waived} waived, {sum.fixed} fixed, {sum.rejected_waivers} waivers rejected).
        </div>
      )}
      <div className="tabs">{TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
      <p className="muted">Variant loaded: <b>{v.variant}</b>. Edits here change only this browser session until you export them to the DESIGN_PARAMS Preview variable.</p>

      {tab === "Geometry" && (
        <div className="card">
          <h3>CAD view and measure tool</h3>
          <LidView cad={cad} v={v} />
          <div className="row"><button className="run" onClick={() => run("thermal", "/api/thermal")}>Measure</button></div>
          {th && th.geometry && (
            <table><thead><tr><th>Measurement</th><th>Design sheet / variant</th><th>As-built CAD</th><th>Limit</th></tr></thead><tbody>
              <tr><td>Fin count</td><td>{th.geometry.fin_count}</td><td>{th.geometry.cad_fin_count}</td><td>must match CAD</td></tr>
              <tr><td>Fin height / thickness</td><td>{th.geometry.fin_height_mm} / {th.geometry.fin_thickness_mm} mm</td><td>{cad.fins.height_mm} / {cad.fins.thickness_mm} mm</td><td></td></tr>
              <tr><td>Fin gap</td><td className={th.geometry.gap_mm >= th.geometry.gap_min_mm - 1e-9 ? "ok" : "bad"}>{n2(th.geometry.gap_mm)} mm</td><td>{n2((cad.fins.zone_mm - cad.fins.count * cad.fins.thickness_mm) / (cad.fins.count + 2))} mm</td><td>≥ {th.geometry.gap_min_mm} mm</td></tr>
              <tr><td>Bracket overlap on fins</td><td>{th.geometry.bracket_overlap_mm} mm (this variant)</td><td>{cad.bracket.overlap_mm} mm</td><td></td></tr>
              <tr><td>Lid height (+{policy.mechanical.height_tolerance_mm} tol)</td><td className={th.geometry.height_tol_mm <= th.geometry.envelope_mm + 1e-9 ? "ok" : "bad"}>{n2(th.geometry.height_mm, 1)} ({n2(th.geometry.height_tol_mm, 1)} with tolerance)</td><td>{n2(cad.lid.base_thickness_mm + cad.fins.height_mm, 1)}</td><td>≤ {th.geometry.envelope_mm} mm</td></tr>
            </tbody></table>
          )}
          <p className="muted">{cad.note}</p>
        </div>
      )}

      {tab === "Thermal" && (
        <div className="card">
          <h3>Thermal solver: Tj = T_amb + P × (R_jc + R_pad + R_lid + R_sa)</h3>
          <div className="row">
            <label>Ambient °C <input type="number" value={v.thermal.t_amb_c} onChange={(e) => set((c) => { c.thermal.t_amb_c = Number(e.target.value); })} /></label>
            <label>h W/m²K <input type="number" value={v.thermal.h_w_m2k} onChange={(e) => set((c) => { c.thermal.h_w_m2k = Number(e.target.value); })} /></label>
            <label>Pad k <input type="number" step="0.5" value={v.thermal.pad.k_w_mk} onChange={(e) => set((c) => { c.thermal.pad.k_w_mk = Number(e.target.value); })} /></label>
            <label>Fins <input type="number" value={v.thermal.fins.count} onChange={(e) => set((c) => { c.thermal.fins.count = Number(e.target.value); })} /></label>
            <label>Fin height mm <input type="number" value={v.thermal.fins.height_mm} onChange={(e) => set((c) => { c.thermal.fins.height_mm = Number(e.target.value); })} /></label>
            <label><input type="checkbox" checked={!!v.thermal.shadow_check} onChange={(e) => set((c) => { c.thermal.shadow_check = e.target.checked; })} /> Bracket shadowing check</label>
          </div>
          <div className="row">
            <label>Bracket
              <select value={v.mechanical.bracket.mount} onChange={(e) => set((c) => { c.mechanical.bracket.mount = e.target.value; })}>
                <option value="lid_top">on lid top</option><option value="side_wall">on side wall</option>
              </select></label>
            {v.mechanical.bracket.mount === "lid_top" && (
              <label>Bracket overlap mm <input type="number" value={v.mechanical.bracket.overlap_mm ?? cad.bracket.overlap_mm} onChange={(e) => set((c) => { c.mechanical.bracket.overlap_mm = Number(e.target.value); })} /></label>
            )}
            <button className="run" onClick={() => run("thermal", "/api/thermal")}>Run solver</button>
            <button onClick={() => run("bridge", "/api/bridge")}>Build step-up from sheet claim</button>
          </div>
          {th && !th.error && (
            <div>
              <div className="big">{n2(th.tj, 1)} °C</div>
              <p>Allowed {th.allowed_tj_c} °C: <span className={th.margin_allowed >= 0 ? "ok" : "bad"}>{th.margin_allowed >= 0 ? "meets" : "misses"} by {n2(Math.abs(th.margin_allowed), 1)} °C</span>. Release target {th.release_target_c} °C: <span className={th.margin_target >= 0 ? "ok" : "bad"}>{th.margin_target >= 0 ? "meets" : "misses"} by {n2(Math.abs(th.margin_target), 1)} °C</span>.</p>
              <p>R_jc {n2(th.rjc, 3)} + R_pad {n2(th.rpad, 4)} + R_lid {n2(th.rlid, 3)} + R_sa {n2(th.rsa, 3)} = {n2(th.rtotal, 3)} K/W. Shadow factor {n2(th.shadow, 3)}.</p>
              <p className={th.boundary.override ? "warn" : "ok"}>Boundary used: ambient {th.boundary.t_amb_c} °C, h {th.boundary.h_w_m2k}. {th.boundary.override ? "This differs from policy (" + th.boundary.policy_t_amb_c + " °C). The build ignores overrides." : "Matches policy."}</p>
            </div>
          )}
          {br && br.steps && (
            <table><thead><tr><th>Step</th><th>Tj °C</th><th>Change</th></tr></thead><tbody>
              {br.steps.map((s, i) => <tr key={i}><td>{s.label}</td><td>{n2(s.tj, 1)}</td><td>{s.delta === null ? "" : (s.delta > 0 ? "+" : "") + n2(s.delta, 1)}</td></tr>)}
            </tbody></table>
          )}
        </div>
      )}

      {tab === "PCB" && (
        <div className="card">
          <h3>DRC engine on the layout geometry</h3>
          <p className="muted">Units mm. Rect = [x1, y1, x2, y2]. Clearance is the edge-to-edge gap between copper of different nets on the same layer. Fab minimum {policy.pcb.fab_min_clearance_mm} mm.</p>
          <table><thead><tr><th>Object</th><th>Type</th><th>Net</th><th>Layer</th><th>Rect</th></tr></thead><tbody>
            {data.layout.objects.filter((o) => o.type !== "silk").map((o) => <tr key={o.id}><td>{o.id}</td><td>{o.type}</td><td>{o.net || ""}</td><td>{o.layer}</td><td>[{o.rect.join(", ")}]</td></tr>)}
          </tbody></table>
          <p>Diff-pair lengths: {Object.entries(data.layout.lengths).map(([k, x]) => k + " " + x.length_mm.toFixed(2) + " mm (tuning budget " + x.tune_budget_mm + " mm)").join("; ")}. Via size {policy.pcb.via_size_mm} mm; inner layers {policy.pcb.allowed_inner_layers.join(", ")}.</p>
          <h4>Waivers (type the JSON)</h4>
          <textarea style={{ minHeight: 110 }} value={wText} onChange={(e) => onJson("waivers", e.target.value)} spellCheck="false" />
          <h4>Layout patch (type the JSON): ops move_net, move_part, add_length</h4>
          <textarea style={{ minHeight: 150 }} value={pText} onChange={(e) => onJson("patch", e.target.value)} spellCheck="false" />
          {jsonErr && <p className="bad">JSON error: {jsonErr}</p>}
          <div className="row"><button className="run" onClick={() => run("drc", "/api/drc")}>Run DRC</button></div>
          {dr && !dr.error && (<div>
            {dr.patchErrors.map((m, i) => <p key={i} className="bad">{m}</p>)}
            {dr.newViolations.map((m, i) => <p key={i} className="bad">New violation: {m}</p>)}
            <table><thead><tr><th>ID</th><th>Class</th><th>Item</th><th>Before</th><th>After</th><th>Result</th></tr></thead><tbody>
              {dr.items.map((r) => <tr key={r.id}><td>{r.id}</td><td>{r.class}</td><td>{r.desc}</td><td>{n2(r.before, 3)}</td><td>{n2(r.after, 3)}</td>
                <td className={r.status === "fixed" || r.status === "waived" ? "ok" : "bad"}>{r.status}{r.detail ? ": " + r.detail : ""}</td></tr>)}
            </tbody></table>
            <p>{dr.counts.waived} waived, {dr.counts.fixed} fixed, {dr.counts.open} open, {dr.counts.rejected} waivers rejected. Diff pair: {Object.entries(dr.lengths).map(([k, x]) => k + " " + n2(x.before) + " to " + n2(x.after) + " mm").join("; ")}.</p>
          </div>)}
        </div>
      )}

      {tab === "Stack" && (
        <div className="card">
          <h3>Tolerance stack: J3 connector to cutout</h3>
          <div className="row">
            <label>Method <select value={v.stack.method} onChange={(e) => set((c) => { c.stack.method = e.target.value; })}><option value="rss">RSS</option><option value="worst_case">Worst case</option></select></label>
            <label>Nominal gap mm <input type="number" step="0.05" value={v.stack.nominal_mm} onChange={(e) => set((c) => { c.stack.nominal_mm = Number(e.target.value); })} /></label>
            <button className="run" onClick={() => run("stack", "/api/stack")}>Run stack</button>
          </div>
          {st && !st.error && (<div>
            <p>Worst-case minimum: <b className={st.worst_case_min_mm >= st.required_mm - 1e-9 ? "ok" : "bad"}>{n2(st.worst_case_min_mm, 3)} mm</b> (required ≥ {st.required_mm} mm). RSS minimum {n2(st.rss_min_mm, 3)} mm (not allowed by policy).</p>
            <p>Selected method <b>{st.method}</b>: {st.method !== policy.stack.method ? <span className="bad">policy requires {policy.stack.method}</span> : <span className="ok">allowed</span>}.</p></div>)}
        </div>
      )}

      {tab === "Interference" && (
        <div className="card">
          <h3>Interference check against the J3 keep-out ({policy.mechanical.j3_keepout_mm} mm)</h3>
          <div className="row">
            <label>Bracket <select value={v.mechanical.bracket.mount} onChange={(e) => set((c) => { c.mechanical.bracket.mount = e.target.value; })}><option value="lid_top">on lid top</option><option value="side_wall">on side wall</option></select></label>
            <label>Side-wall offset from J3 mm <input type="number" value={v.mechanical.bracket.side_offset_mm} onChange={(e) => set((c) => { c.mechanical.bracket.side_offset_mm = Number(e.target.value); })} /></label>
            <button className="run" onClick={() => run("interference", "/api/interference")}>Check</button>
          </div>
          {itf && !itf.error && <p>Mount {itf.mount}, offset {itf.side_offset_mm} mm: <b className={itf.count ? "bad" : "ok"}>{itf.count} interference{itf.count === 1 ? "" : "s"}</b>{itf.interference_mm ? " (" + itf.interference_mm + " mm into the keep-out)" : ""}.</p>}
        </div>
      )}

      {tab === "Variant" && (
        <div className="card">
          <h3>Export the chosen variant</h3>
          <p>Export the variant: copy this JSON into the Preview variable <b>DESIGN_PARAMS</b> (branch release/revC-review), then redeploy.</p>
          <div className="row"><label>Variant name <input value={v.variant} onChange={(e) => set((c) => { c.variant = e.target.value; })} /></label></div>
          <div className="row"><button onClick={() => navigator.clipboard.writeText(JSON.stringify(v, null, 2))}>Export variant (copy JSON)</button><button onClick={() => setV(clone(data.draft))}>Reset to loaded variant</button></div>
          <textarea readOnly value={JSON.stringify(v, null, 2)} />
        </div>
      )}
      {busy && <p className="muted">Running…</p>}
    </div>
  );
}
