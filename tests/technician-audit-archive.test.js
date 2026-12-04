import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const archiveController = await readFile(new URL("../controllers/archiveController.js", import.meta.url), "utf8");
const archiveRoutes = await readFile(new URL("../routes/archiveRoutes.js", import.meta.url), "utf8");

test("technician audit archive stays inside the technician dashboard", () => {
  assert.match(dashboardHtml, /id="technicianArchiveTab"[^>]*>[\s\S]*?My Archive/);
  assert.match(dashboardHtml, /fetch\('\/api\/archived-records'/);
  assert.match(dashboardHtml, /data-technician-archive-action/);
  assert.doesNotMatch(dashboardHtml, /href="\/archived-records"/);
  assert.match(archiveRoutes, /if \(!user \|\| !adminRoles\.has\(role\)\)/);
});

test("technician archive listing and actions are scoped to records they archived", () => {
  assert.match(archiveController, /WHERE archivedBy = \? AND entityType IN \('equipment-audit-log', 'maintenance-report'\)/);
  assert.match(archiveController, /Number\(archivedBy\) !== Number\(req\.session\.userId\)/);
});
