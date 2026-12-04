import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

async function loadResolvedRequestHelpers() {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const start = html.indexOf("        function getResolvedMaintenanceReportsForTechnician(");
  const end = html.indexOf("        const reportDetailFields", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const sandbox = {};
  sandbox.formatShortReportDate = (date) => new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(date));
  vm.runInNewContext(
    `${html.slice(start, end)}\nthis.getResolved = getResolvedMaintenanceReportsForTechnician; this.getPrefill = getMaintenanceRequestPrefill; this.getOptionLabel = getMaintenanceRequestOptionLabel; this.filterRequests = filterResolvedMaintenanceRequests; this.findRestored = findRestoredMaintenanceRequest;`,
    sandbox
  );
  return sandbox;
}

test("resolved request picker includes only requests resolved by the current technician", async () => {
  const { getResolved } = await loadResolvedRequestHelpers();
  const requests = [
    { id: 1, status: "Resolved", resolvedBy: "Alex Technician", resolvedDate: "2026-03-15" },
    { id: 2, status: "Resolved", resolvedBy: "Other Technician", resolvedDate: "2026-03-16" },
    { id: 3, status: "In Progress", resolvedBy: "Alex Technician", resolvedDate: "2026-03-17" },
    { id: 4, status: "Resolved", resolvedBy: "Technician", assignedTo: 8, resolvedDate: "2026-03-18" }
  ];

  const result = getResolved(requests, { id: 8, name: "Alex Technician" });
  assert.deepEqual(result.map((request) => request.id), [4, 1]);
});

test("resolved request prefill uses the MinSU date and linked equipment but does not invent work notes", async () => {
  const { getPrefill } = await loadResolvedRequestHelpers();
  const prefill = getPrefill({
    resolvedDate: "2026-03-16T17:30:00.000Z",
    issueTitle: "Desktop does not start",
    description: "Reported after a power interruption.",
    equipment_id: "PC-12",
    equipment: { id: 7, equipmentId: "PC-12" }
  }, [
    { equipmentId: 7, propertyNumber: "PC-12", value: "equipment:7" }
  ], { campus: "Bongabong Campus" });

  assert.equal(prefill.reportDate, "2026-03-17");
  assert.equal(prefill.equipmentRecord.value, "equipment:7");
  assert.equal(prefill.reportedIssue, "Desktop does not start\nReported after a power interruption.");
  assert.equal(prefill.workPerformed, "");
});

test("resolved request prefill matches equipment codes mentioned in the issue details", async () => {
  const { getPrefill } = await loadResolvedRequestHelpers();
  const prefill = getPrefill({
    equipmentName: "Mouse",
    description: "Equipment Damage: MOU-051\nInactive mouse"
  }, [
    { equipmentId: 51, propertyNumber: "MOU-050", value: "equipment:50" },
    { equipmentId: 52, propertyNumber: "MOU-051", value: "equipment:51" }
  ], { campus: "Bongabong Campus" });

  assert.equal(prefill.equipmentRecord.value, "equipment:51");
});

test("legacy drafts restore their resolved request only when the issue and date match uniquely", async () => {
  const { findRestored } = await loadResolvedRequestHelpers();
  const requests = [{
    id: 9,
    status: "Resolved",
    resolvedDate: "2026-11-27T01:00:00.000Z",
    issueTitle: "Equipment Damage: MOU-051",
    description: "Inactive mouse"
  }];
  const issue = "Equipment Damage: MOU-051\nInactive mouse";

  assert.equal(findRestored(requests, "", issue, "2026-11-27", [], {}).id, 9);
  assert.equal(findRestored([...requests, { ...requests[0], id: 10 }], "", issue, "2026-11-27", [], {}), null);
});

test("resolved request options are scannable and searchable by equipment, issue, or request number", async () => {
  const { getOptionLabel, filterRequests } = await loadResolvedRequestHelpers();
  const requests = [
    {
      id: 9,
      resolvedDate: "2026-11-27T01:00:00.000Z",
      equipmentName: "Mouse",
      description: "Equipment Damage: MOU-051\nInactive mouse"
    },
    {
      id: 12,
      resolvedDate: "2026-11-26T01:00:00.000Z",
      equipmentName: "Air Conditioner",
      description: "Not cooling"
    }
  ];

  const label = getOptionLabel(requests[0], {});
  assert.match(label, /^Mouse · Equipment Damage: MOU-051 Inactive mouse · Nov 27, 2026 · #9$/);
  assert.doesNotMatch(label, /^MR\b/);
  assert.deepEqual(filterRequests(requests, "inactive mouse", {}).map((request) => request.id), [9]);
  assert.deepEqual(filterRequests(requests, "#12", {}).map((request) => request.id), [12]);
});

test("the accomplishment form no longer asks technicians to select equipment separately", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const resolvedRequestSelect = html.match(/<select id="resolvedMaintenanceRequest"[^>]*>/)?.[0];
  assert.ok(resolvedRequestSelect);
  assert.match(resolvedRequestSelect, /\brequired\b/);
  assert.match(html, /id="accomplishmentEquipment" name="equipmentSelection" type="hidden"/);
  assert.match(html, /id="accomplishmentReportedIssue" name="reportedIssue" type="hidden"/);
  assert.doesNotMatch(html, /id="accomplishmentEquipmentSearch"|id="accomplishmentEquipmentAreaFilter"/);
  assert.doesNotMatch(html, /<textarea[^>]*name="reportedIssue"/);
});
