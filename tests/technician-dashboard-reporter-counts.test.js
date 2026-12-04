import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

async function loadReporterCountHelper() {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const helper = html.match(/function getMaintenanceReporterCounts\(reports\) \{[\s\S]*?\n        \}/)?.[0];
  assert.ok(helper, "Dashboard reporter count helper should exist.");
  const sandbox = {};
  vm.runInNewContext(`${helper}; this.countReports = getMaintenanceReporterCounts;`, sandbox);
  return { html, countReports: sandbox.countReports };
}

test("dashboard report summary counts incoming student and faculty reports, not technician accomplishments", async () => {
  const { html, countReports } = await loadReporterCountHelper();
  const counts = countReports([
    { reporterRole: "student" },
    { reporter: { role: "faculty" } },
    { reporterRole: "instructor" },
    { reporterRole: "technician" }
  ]);

  assert.deepEqual({ ...counts }, { total: 4, student: 1, faculty: 2, other: 1 });
  assert.match(html, /id="dashboardIncomingReportsTotal"/);
  assert.match(html, /href="#new-reports" class="dashboard-module-card dashboard-module-card--reports"/);
  assert.doesNotMatch(html, /dashboardOwnReportsTotal|dashboardOwnReportsPending/);
});

test("dashboard reporter summary updates tolerate missing summary widgets", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const helper = html.match(/function updateTechnicianReporterSummary\(reporterCounts\) \{[\s\S]*?\n        \}/)?.[0];
  assert.ok(helper, "Dashboard reporter summary updater should exist.");

  const elements = new Map([
    ["dashboardStudentReports", { textContent: "—" }],
    ["dashboardFacultyReports", { textContent: "—" }],
    ["dashboardOtherReports", { textContent: "—" }]
  ]);
  const sandbox = {
    document: {
      getElementById: (id) => elements.get(id) || null
    }
  };
  vm.runInNewContext(`${helper}; this.updateSummary = updateTechnicianReporterSummary;`, sandbox);

  assert.doesNotThrow(() => sandbox.updateSummary({ total: 4, student: 2, faculty: 1, other: 1 }));
  assert.equal(elements.get("dashboardStudentReports").textContent, "2");
  assert.equal(elements.get("dashboardFacultyReports").textContent, "1");
  assert.equal(elements.get("dashboardOtherReports").textContent, "1");
});
