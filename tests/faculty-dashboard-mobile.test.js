import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const dashboardHtml = await readFile(new URL("../views/faculty/faculty-dashboard.html", import.meta.url), "utf8");

test("Faculty dashboard tables become labeled cards on mobile while desktop tables remain unchanged", () => {
  assert.match(dashboardHtml, /\.faculty-dashboard-table\s*\{[^}]*min-width:\s*34rem;/);
  assert.match(
    dashboardHtml,
    /@media \(max-width: 767px\) \{[\s\S]*?\.faculty-dashboard-table \{[^}]*min-width:\s*0 !important;[\s\S]*?\.faculty-dashboard-table thead \{[^}]*display:\s*none;[\s\S]*?\.faculty-dashboard-table tbody tr \{[^}]*display:\s*grid;/
  );
  assert.match(dashboardHtml, /equipmentCell\.dataset\.label = 'Equipment'/);
  assert.match(dashboardHtml, /statusCell\.dataset\.label = 'Status'/);
  assert.match(dashboardHtml, /dateCell\.dataset\.label = 'Requested'/);
  assert.match(dashboardHtml, /assignedCell\.dataset\.label = 'Assigned'/);
});

test("Faculty dashboard summary cards use two columns on mobile and one on very narrow screens", () => {
  assert.match(
    dashboardHtml,
    /@media \(max-width: 520px\) \{[\s\S]*?dashboard-kpi-grid \{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\) !important;[\s\S]*?faculty-request-summary \{[^}]*grid-column:\s*1 \/ -1;/
  );
  assert.match(
    dashboardHtml,
    /@media \(max-width: 359px\) \{[\s\S]*?dashboard-kpi-grid \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) !important;/
  );
});

test("Faculty dashboard reduces top and section spacing only at the mobile breakpoint", () => {
  assert.match(
    dashboardHtml,
    /@media \(max-width: 767px\) \{[\s\S]*?faculty-dashboard-page\.system-layout-page \.main-container \{[^}]*padding-top:\s*calc\(3rem \+ env\(safe-area-inset-top, 0px\)\) !important;[\s\S]*?faculty-dashboard-page\.system-layout-page main\.faculty-content \{[^}]*margin-top:\s*0 !important;[^}]*row-gap:\s*\.75rem !important;[\s\S]*?faculty-dashboard-page\.system-layout-page main\.faculty-content > \.faculty-metric-grid \{[^}]*margin-top:\s*-4\.5rem !important;/
  );
});
