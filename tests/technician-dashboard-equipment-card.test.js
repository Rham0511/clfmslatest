import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("Total Equipment dashboard card shows the three requested condition statuses", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const start = html.indexOf('<a href="#equipment-availability"');
  const end = html.indexOf("</a>", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const card = html.slice(start, end);
  const metrics = card.match(/<dl class="dashboard-module-metrics">([\s\S]*?)<\/dl>/)?.[1];

  assert.ok(metrics);
  assert.deepEqual([...metrics.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => match[1]), [
    "Serviceable",
    "Unserviceable",
    "Under Maintenance"
  ]);
  assert.match(card, /id="dashboardEquipmentServiceable"/);
  assert.match(card, /id="dashboardEquipmentUnserviceable"/);
  assert.match(card, /id="dashboardEquipmentUnderMaintenance"/);
  assert.doesNotMatch(card, /Available|Borrowed|Unavailable/);
});

test("condition status counts exclude other equipment states", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const helper = html.match(/function getDashboardEquipmentStatusCounts\(rows\) \{[\s\S]*?\n        \}/)?.[0];
  assert.ok(helper);
  const sandbox = {};
  vm.runInNewContext(`${helper}; this.countStatuses = getDashboardEquipmentStatusCounts;`, sandbox);

  const counts = sandbox.countStatuses([
    { status: "Serviceable" },
    { status: " serviceable " },
    { status: "Unserviceable" },
    { status: "Under Maintenance" },
    { status: "For Repair" },
    { status: "Lost" }
  ]);
  assert.deepEqual({ ...counts }, { serviceable: 2, unserviceable: 1, underMaintenance: 1 });
});
