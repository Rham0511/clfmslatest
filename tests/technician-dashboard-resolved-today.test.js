import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

async function loadResolvedTodayCheck() {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const start = html.indexOf("        function getNormalizedStatus(status)");
  const end = html.indexOf("        function formatTechnicianLaboratoryRoom", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const sandbox = {};
  vm.runInNewContext(
    `${html.slice(start, end)}\nthis.isResolvedTodayMaintenanceReport = isResolvedTodayMaintenanceReport;`,
    sandbox
  );
  return sandbox.isResolvedTodayMaintenanceReport;
}

test("Resolved Today uses the MinSU calendar date and only counts resolved statuses", async () => {
  const isResolvedToday = await loadResolvedTodayCheck();
  const today = new Date("2026-11-27T08:17:00.000Z");

  assert.equal(isResolvedToday({
    status: "Resolved",
    dateResolved: "2026-11-26T16:30:00.000Z"
  }, today), true);
  assert.equal(isResolvedToday({
    status: "Resolved",
    dateResolved: "2026-11-26T15:59:59.000Z"
  }, today), false);
  assert.equal(isResolvedToday({
    status: "Unresolved",
    dateResolved: "2026-11-27T02:00:00.000Z"
  }, today), false);
  assert.equal(isResolvedToday({
    status: "Pending",
    dateResolved: "2026-11-27T02:00:00.000Z"
  }, today), false);
});
