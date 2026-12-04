import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const dashboardCss = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");

test("mobile accomplishments view defaults to reports and offers a separate report form", () => {
  const headerStart = dashboardHtml.indexOf('<header class="system-dashboard-heading"');
  const sectionStart = dashboardHtml.indexOf('<section id="accomplishments"');
  const selectorIndex = dashboardHtml.indexOf('id="accomplishmentViewSelect"', sectionStart);
  assert.ok(headerStart >= 0 && selectorIndex > sectionStart);
  assert.match(dashboardHtml, /<h1 id="technician-page-title" class="tech-title">Maintenance Dashboard<\/h1>/);
  assert.match(dashboardHtml, /function updateTechnicianHeaderTitle\(sectionId\)[\s\S]*?sectionId === 'accomplishments'[\s\S]*?'Accomplishment report'[\s\S]*?'Maintenance Dashboard'/);
  const workspaceIndex = dashboardHtml.indexOf('class="accomplishments-workspace-grid', sectionStart);
  assert.ok(selectorIndex < workspaceIndex);
  assert.match(dashboardHtml, /<div class="accomplishment-view-switcher">\s*<select id="accomplishmentViewSelect" aria-label="Choose what to view"/);
  assert.match(dashboardHtml, /id="accomplishmentViewSelect" aria-label="Choose what to view"/);
  assert.match(dashboardHtml, /<option value="reports" selected>Accomplishment report<\/option>/);
  assert.match(dashboardHtml, /<option value="create">Create service report<\/option>/);
  assert.match(dashboardHtml, /<h3 class="text-lg font-bold text-white">Accomplishment report<\/h3>/);
  assert.match(dashboardHtml, /viewSelect\.addEventListener\('change', syncView\);\s*syncView\(\);/);

  assert.match(dashboardCss, /#accomplishments \.accomplishment-view-switcher \{\s*display:\s*none;\s*\}/);
  assert.match(dashboardCss, /#accomplishments \.accomplishment-view-switcher \{\s*display:\s*block;\s*margin-bottom:\s*\.65rem;\s*\}/);
  assert.match(dashboardCss, /#accomplishments \.accomplishment-view-switcher select \{[\s\S]*?width:\s*min\(100%,\s*18rem\);[\s\S]*?border:\s*0;[\s\S]*?background:\s*transparent;/);
  assert.match(dashboardCss, /\.accomplishment-report-card \.mobile-report-footer \{[\s\S]*?align-items:\s*flex-start;/);
  assert.match(dashboardCss, /\.mobile-report-footer > \.report-actions \{[\s\S]*?align-items:\s*flex-start;/);
  assert.match(dashboardCss, /@media \(max-width: 767px\) \{[\s\S]*?\.report-detail-list \{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(dashboardCss, /@media \(max-width: 390px\) \{[\s\S]*?\.report-detail-list \{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(dashboardCss, /#accomplishments \.accomplishment-form \{ display:\s*none !important; \}/);
  assert.match(dashboardCss, /#accomplishments\.is-creating-report \.accomplishment-form \{ display:\s*block !important; \}/);
  assert.match(dashboardCss, /#accomplishments\.is-creating-report \.accomplishment-reports-panel \{ display:\s*none !important; \}/);
});

test("accomplishment view switcher toggles between report history and the form", () => {
  const start = dashboardHtml.indexOf("      function setTechnicianAccomplishmentView(view)");
  const end = dashboardHtml.indexOf("\n\n      (() => {", start);
  assert.notEqual(start, -1);
  assert.ok(end > start);

  const section = {
    classList: {
      creatingReport: false,
      toggle(className, force) {
        assert.equal(className, "is-creating-report");
        this.creatingReport = force;
      }
    }
  };
  const sandbox = {
    document: {
      getElementById: (id) => id === "accomplishments" ? section : null
    },
    getSectionFromHash: () => "accomplishments",
    updateTechnicianHeaderTitle: () => {}
  };
  vm.runInNewContext(
    `${dashboardHtml.slice(start, end)}\nthis.setView = setTechnicianAccomplishmentView;`,
    sandbox
  );

  sandbox.setView("create");
  assert.equal(section.classList.creatingReport, true);
  sandbox.setView("reports");
  assert.equal(section.classList.creatingReport, false);
});

test("technician header title follows the selected accomplishments view", () => {
  const start = dashboardHtml.indexOf("        function updateTechnicianHeaderTitle(sectionId)");
  const end = dashboardHtml.indexOf("\n\n        function getSectionFromHash()", start);
  assert.notEqual(start, -1);
  assert.ok(end > start);

  const title = { textContent: "" };
  const viewSelect = { value: "reports" };
  const sandbox = {
    document: {
      getElementById: (id) => id === "technician-page-title" ? title : id === "accomplishmentViewSelect" ? viewSelect : null
    }
  };
  vm.runInNewContext(
    `${dashboardHtml.slice(start, end)}\nthis.updateTitle = updateTechnicianHeaderTitle;`,
    sandbox
  );

  sandbox.updateTitle("accomplishments");
  assert.equal(title.textContent, "Accomplishment report");
  viewSelect.value = "create";
  sandbox.updateTitle("accomplishments");
  assert.equal(title.textContent, "Create service report");
  sandbox.updateTitle("dashboard");
  assert.equal(title.textContent, "Maintenance Dashboard");
});
