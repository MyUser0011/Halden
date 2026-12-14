import fs from "fs";
import path from "path";
export function readPack() {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), "generated", "release-pack.json"), "utf8")); }
  catch (e) { return { status: "skipped", reason: "No release pack was generated for this build." }; }
}
