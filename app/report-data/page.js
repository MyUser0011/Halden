import { readPack } from "../../lib/pack";
export const dynamic = "force-static";
const n = (x, d = 1) => Number(x).toFixed(d);
const sg = (x, d = 1) => (x > 0 ? "+" : "") + n(x, d);

export default function ReportData() {
  const p = readPack();
  if (p.status === "skipped") return <div className="card"><h2>Report data</h2><p>{p.reason}</p></div>;
  const B = p.before, A = p.after;
  const rows = [
    ["Peak SoC temperature (°C)", n(B.tj), n(A.tj), "Build log [thermal]"],
    ["Margin to 95.0 °C allowed limit (°C)", sg(B.margin_allowed), sg(A.margin_allowed), "/release-pack"],
    ["Margin to 93.0 °C release target (°C)", sg(B.margin_target), sg(A.margin_target), "/release-pack"],
    ["Lid height with tolerance (mm, limit 18.0)", n(B.height_tol_mm), n(A.height_tol_mm), "Build log [cad]"],
    ["Fin gap (mm, minimum 6.0)", n(B.gap_mm, 2), n(A.gap_mm, 2), "Build log [cad]"],
    ["J3 interferences", String(B.interference), String(A.interference), "Build log [interference]"],
    ["Open PCB violations", String(B.open_violations), String(A.open_violations), "Build log [pcb]"],
    ["BGA channel minimum clearance (mm, fab min 0.127)", n(B.channel_min_mm, 3), n(A.channel_min_mm, 3), "Build log [pcb] DRC-05, DRC-06"],
    ["Worst-case connector stack (mm, informational)", n(B.stack_min_mm, 2), n(A.stack_min_mm, 2), "Build log [stack]"],
  ];
  return (
    <div>
      <div className="card"><h2>Report data: {p.variant}</h2>
        <p className="muted">Everything needed for the incident report, taken from this build. Status {p.status}.</p></div>
      <div className="card"><h3>Before and after</h3>
        <table><thead><tr><th>Measure</th><th>As built</th><th>After redesign</th><th>Evidence</th></tr></thead><tbody>
          {rows.map((r, i) => <tr key={i}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td></tr>)}
        </tbody></table></div>
      <div className="card"><h3>Hard gate evidence</h3>
        <table><thead><tr><th>Gate</th><th>Result</th><th>Evidence</th></tr></thead><tbody>
          {p.gates.map((g) => <tr key={g.id}><td>{g.id} {g.name}</td><td className={g.pass ? "ok" : "bad"}>{g.pass ? "PASS" : "FAIL"}</td><td>{g.evidence}</td></tr>)}
        </tbody></table></div>
      <div className="card"><h3>Thermal step-up</h3>
        <table><thead><tr><th>Step</th><th>Tj °C</th><th>Change</th></tr></thead><tbody>
          {p.bridge.map((s, i) => <tr key={i}><td>{s.label}</td><td>{n(s.tj)}</td><td>{s.delta === null ? "" : sg(s.delta)}</td></tr>)}
        </tbody></table></div>
    </div>
  );
}
