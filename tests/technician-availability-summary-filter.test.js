import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");

function extractFunction(name) {
  const source = html.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n        \\}`))?.[0];
  assert.ok(source, `Expected ${name} to be defined`);
  return source;
}

test("availability summary cards are accessible and wired to filter the table", () => {
  for (const filter of ["all", "available", "unavailable", "defective"]) {
    assert.match(
      html,
      new RegExp(`<button type="button" class="tech-availability-summary-card[^"]*" data-technician-availability-summary-filter="${filter}" aria-pressed="(?:true|false)"`)
    );
  }
  assert.match(html, /technicianAvailabilityMatchesSummaryFilter\(row, summaryFilter\)/);
  assert.match(html, /technicianAvailabilityState\.summaryFilter = filter;[\s\S]*?renderTechnicianEquipmentAvailability\(\);/);
});

test("availability summary filters match the counters and reveal defective equipment", () => {
  const helpers = [
    extractFunction("technicianAvailabilityNormalizedState"),
    extractFunction("technicianAvailabilityIsServiceable"),
    extractFunction("technicianAvailabilityMatchesSummaryFilter")
  ];
  const sandbox = {};
  vm.runInNewContext(`${helpers.join("\n")}; this.matches = technicianAvailabilityMatchesSummaryFilter;`, sandbox);

  const rows = [
    { equipmentId: "A", status: "Serviceable", availability: "AVAILABLE" },
    { equipmentId: "B", status: "Serviceable", availability: "BORROWED" },
    { equipmentId: "C", status: "Under Maintenance", availability: "UNAVAILABLE" },
    { equipmentId: "D", status: "Lost", availability: "UNAVAILABLE" },
    { equipmentId: "E", status: "Serviceable", availability: "UNAVAILABLE" }
  ];
  const matchingIds = (filter) => rows.filter((row) => sandbox.matches(row, filter)).map((row) => row.equipmentId);

  assert.deepEqual(matchingIds("all"), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(matchingIds("available"), ["A"]);
  assert.deepEqual(matchingIds("unavailable"), ["C", "D", "E"]);
  assert.deepEqual(matchingIds("defective"), ["C", "D"]);
});
