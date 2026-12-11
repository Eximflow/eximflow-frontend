// Arabic catalogues, one per namespace (see lib/i18n/config.ts NAMESPACES). Missing keys fall back to English.
// Every key mirrors messages/en/<ns>.json (tests/unit/i18n-ar.test.ts checks keys and ICU arguments).

import common from "./common.json";
import shell from "./shell.json";
import auth from "./auth.json";
import ui from "./ui.json";
import patterns from "./patterns.json";
import onboarding from "./onboarding.json";
import settings from "./settings.json";
import data from "./data.json";
import home from "./home.json";
import tasks from "./tasks.json";
import inbox from "./inbox.json";
import parties from "./parties.json";
import products from "./products.json";
import purchasing from "./purchasing.json";
import sales from "./sales.json";
import shipments from "./shipments.json";
import shipmentOps from "./shipment-ops.json";
import documents from "./documents.json";
import print from "./print.json";
import customs from "./customs.json";
import lc from "./lc.json";
import money from "./money.json";
import proceeds from "./proceeds.json";
import reports from "./reports.json";
import risk from "./risk.json";
import portals from "./portals.json";
import ai from "./ai.json";
import purser from "./purser.json";
import apiKeys from "./api-keys.json"; // SET-19 (#165)
import webhooks from "./webhooks.json"; // SET-20 (#167)
import purchasingSettings from "./purchasing-settings.json"; // SET-01 Purchasing (#168)
import entities from "./entities.json";
import realisedFx from "./realised-fx.json"; // #169
import govFiles from "./gov-files.json"; // BM-180 (#162)
import ops from "./ops.json"; // OPS-01/OPS-02 platform console (#263)

const ar = {
  common,
  shell,
  auth,
  ui,
  patterns,
  onboarding,
  settings,
  data,
  home,
  tasks,
  inbox,
  parties,
  products,
  purchasing,
  sales,
  shipments,
  "shipment-ops": shipmentOps,
  documents,
  print,
  customs,
  lc,
  money,
  proceeds,
  reports,
  risk,
  portals,
  ai,
  purser,
  "api-keys": apiKeys, // SET-19 (#165)
  webhooks, // SET-20 (#167)
  "purchasing-settings": purchasingSettings, // SET-01 Purchasing (#168)
  entities,
  "realised-fx": realisedFx,
  "gov-files": govFiles, // BM-180 (#162)
  ops, // OPS-01/OPS-02 platform console (#263)
};

export default ar;
