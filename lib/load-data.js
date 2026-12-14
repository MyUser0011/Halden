"use strict";

// Static requires so the data is bundled with the Vercel Functions (no __dirname file reads)
function local() { return require("../data/edge-config.json"); }
function localDraft() { return require("../data/design-params.draft.json"); }

async function loadData() {
  let items = null;
  let source = "local";
  if (process.env.EDGE_CONFIG) {
    try {
      const { getAll } = require("@vercel/edge-config");
      items = await getAll();
      source = "edge-config";
    } catch (e) {
      console.log("[data] Edge Config read failed (" + e.message + "), using local copy");
    }
  }
  if (!items || !items.release_policy) { items = local(); source = "local"; }
  return {
    source,
    policy: items.release_policy,
    cad: items.cad_geometry,
    layout: items.pcb_layout,
    tol: items.tolerance_data,
    revB: items.rev_b_waivers,
    sheet: items.design_sheet,
  };
}
module.exports = { loadData, localDraft };
