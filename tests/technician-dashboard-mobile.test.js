import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const dashboardCss = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const technicianReadableCss = await readFile(new URL("../public/css/technician-readable.css", import.meta.url), "utf8");

test("Technician dashboard anchors clear the fixed header on mobile only", () => {
  assert.match(
    dashboardCss,
    /@media \(max-width: 767px\) \{[\s\S]*?\.page-section\.nav-anchor \{[^}]*scroll-margin-top:\s*3\.25rem;/
  );
  assert.match(
    dashboardCss,
    /html body\.app-shell\.technician-dashboard-page #dashboard \.dashboard-module-card \{[^}]*min-height:\s*15rem;/
  );
});

test("Technician dashboard metric cards are compact on phones without hiding their details", () => {
  assert.match(
    dashboardCss,
    /@media \(max-width: 640px\) \{[\s\S]*?#dashboard \.dashboard-module-grid \{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[\s\S]*?#dashboard \.dashboard-module-card \{[^}]*min-height:\s*13rem;/
  );
  assert.match(
    dashboardCss,
    /@media \(max-width: 380px\) \{[\s\S]*?#dashboard \.dashboard-module-grid \{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/
  );
  assert.match(
    dashboardCss,
    /@media \(max-width: 420px\) \{[\s\S]*?#dashboard \.dashboard-module-card \{[^}]*min-height:\s*12\.75rem;[\s\S]*?#dashboard \.dashboard-module-metrics > div \{[^}]*min-height:\s*1\.65rem;/
  );
  assert.match(dashboardHtml, /technician-dashboard\.css\?v=92/);
});

test("Weekly inventory verification dashboard callout explains its scope and stays actionable", () => {
  const start = dashboardHtml.indexOf('<section class="tech-card-soft dashboard-weekly-check"');
  const end = dashboardHtml.indexOf("</section>", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const callout = dashboardHtml.slice(start, end);

  assert.match(callout, /Verify equipment and PC sets/);
  assert.match(callout, /Schedule and complete equipment checks for each laboratory this semester/);
  assert.match(callout, />\s*Equipment\s*</);
  assert.match(callout, />\s*PC sets\s*</);
  assert.match(callout, /onclick="showTechnicianSection\('weekly-inventory'\)"/);
  assert.match(
    dashboardCss,
    /\.dashboard-weekly-check\s*\{[\s\S]*?grid-template-columns:\s*auto minmax\(0,\s*1fr\) auto;/
  );
  assert.match(
    dashboardCss,
    /@media \(max-width: 767px\) \{[\s\S]*?\.dashboard-weekly-check\s*\{\s*grid-template-columns:\s*auto minmax\(0,\s*1fr\);/
  );
});

test("Semester equipment check explains the workflow and offers cycle creation and history", () => {
  assert.match(dashboardHtml, /id="weekly-inventory" class="nav-anchor tech-card page-section"/);
  assert.match(dashboardHtml, /<h2>Semester equipment check<\/h2>/);
  assert.match(dashboardHtml, /class="weekly-inventory-start-button" id="createWeeklyInventoryBtn"/);
  assert.match(dashboardHtml, /Create semester check/);
  assert.match(dashboardHtml, /id="semesterCheckHistory"/);
  assert.match(dashboardHtml, /id="semesterCheckSummary"/);
  assert.match(dashboardHtml, /data-modal-step="3"/);
  assert.match(dashboardHtml, /class="weekly-inventory-table"/);
  assert.match(dashboardHtml, /How to complete a semester equipment check/);
  assert.match(dashboardHtml, /Choose a check result before saving this item/);
  assert.match(dashboardHtml, /remainingItems\) > 0 \? 'disabled/);
  assert.match(dashboardHtml, /New semester check/);
  assert.match(dashboardHtml, /semesterCheckApi/);
  assert.match(dashboardCss, /weekly-inventory-table td\s*\{[\s\S]*?padding:\s*\.42rem \.55rem;/);
  assert.match(dashboardCss, /weekly-inventory-flow\s*\{[\s\S]*?grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(dashboardCss, /semester-check-modal:not\(\.hidden\)\s*\{[\s\S]*?position:\s*fixed;/);
  assert.match(dashboardHtml, /technician-dashboard\.css\?v=92/);
});

test("Technician mobile header keeps its profile control inside the viewport", () => {
  assert.match(
    dashboardCss,
    /@media \(max-width: 767px\) \{[\s\S]*?body\.app-shell\.technician-portal\.system-layout-page\.technician-dashboard-page[\s\S]*?\.comlab-slim-page-header:not\(#comlab-header-specificity\):not\(#comlab-header-specificity-2\) \{[^}]*inset:\s*0 0 auto 0 !important;[^}]*width:\s*100% !important;/
  );
  assert.match(
    dashboardCss,
    /@media \(max-width: 767px\) \{[\s\S]*?\.system-dashboard-heading-main \{[^}]*flex:\s*1 1 auto !important;[\s\S]*?body\.app-shell\.technician-portal\.system-layout-page\.technician-dashboard-page[\s\S]*?#mobileMenuToggle \{[^}]*position:\s*static !important;[^}]*flex:\s*0 0 2\.25rem !important;/
  );
  assert.match(
    dashboardCss,
    /@media \(max-width: 767px\) \{[\s\S]*?\.system-profile-badge-copy \{[^}]*display:\s*none !important;/
  );
  assert.match(dashboardHtml, /technician-dashboard\.css\?v=92/);
});

test("Technician sidebar width also offsets the shared header and page content", () => {
  assert.match(
    technicianReadableCss,
    /html body\.app-shell\.technician-portal\s*\{\s*--sidebar-width:\s*300px;/
  );
  assert.doesNotMatch(
    technicianReadableCss,
    /html body\.app-shell\.technician-portal \.sidebar\s*\{\s*--sidebar-width:/
  );
});

test("Technician maintenance reports use readable single-column cards on narrow screens", () => {
  const reportsStylesEnd = dashboardCss.indexOf("/* Equipment availability:");
  const narrowScreenStyles = dashboardCss.slice(
    dashboardCss.lastIndexOf("@media (max-width: 560px) {", reportsStylesEnd),
    reportsStylesEnd
  );

  assert.match(
    narrowScreenStyles,
    /\.technician-report-table tbody tr \{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/
  );
  assert.match(
    narrowScreenStyles,
    /\.technician-report-table td:not\(:first-child\) \{[^}]*grid-template-columns:\s*minmax\(0,\s*7rem\)\s+minmax\(0,\s*1fr\)/
  );
  assert.match(
    narrowScreenStyles,
    /\.technician-report-table td\[data-label="Action"\] > \.compact-maintenance-report-action \{[^}]*min-width:\s*6\.25rem/
  );
  assert.doesNotMatch(
    narrowScreenStyles,
    /\.technician-report-table\s*\{\s*min-width:\s*760px/
  );
});

test("Technician maintenance request rows show status after the reporter", () => {
  assert.match(
    dashboardHtml,
    /<thead><tr><th>Equipment &amp; issue<\/th><th>Reported by<\/th><th>Status<\/th><th>Action<\/th><\/tr><\/thead>/
  );
  assert.match(
    dashboardHtml,
    /data-label="Reported by"[\s\S]*?data-label="Status"><span class="tech-badge \$\{getBadgeClassForStatus\(status\)\}">[\s\S]*?statusLabel[\s\S]*?data-label="Action"/
  );
  assert.match(dashboardHtml, /colspan="4" class="maintenance-report-empty"/);
});

test("Technician maintenance request rows keep a consistent table background", () => {
  assert.match(
    dashboardCss,
    /technician-report-table tbody tr,\s*html body\.app-shell\.technician-dashboard-page #new-reports \.technician-report-table tbody tr:nth-child\(even\)\s*\{\s*background-color: var\(--app-table-row-bg, #0a2119\) !important;/
  );
  assert.match(
    dashboardCss,
    /technician-report-table tbody td\s*\{\s*background-color: transparent !important;/
  );
  assert.match(
    dashboardCss,
    /\.technician-report-table \.maintenance-equipment-summary,[\s\S]*?\.technician-report-table \.maintenance-issue-summary\s*\{\s*border-color: transparent !important;\s*background: transparent !important;/
  );
});
