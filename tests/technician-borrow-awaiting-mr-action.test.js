import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("pending requests awaiting MR Faculty show the status in the details modal", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const start = html.indexOf("        const isBorrowAwaitingFacultyApproval =");
  const end = html.indexOf("\n\n        function renderBorrowTable()", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const sandbox = {
    escapeBorrowText: (value) => String(value),
    getBorrowStatusText: (record) => record.displayStatus || record.status
  };
  vm.runInNewContext(
    `${html.slice(start, end)}\nthis.isAwaitingFaculty = isBorrowAwaitingFacultyApproval; this.renderViewButton = renderBorrowViewButton;`,
    sandbox
  );

  const viewButton = sandbox.renderViewButton(42);
  assert.match(viewButton, /data-borrow-view="42"/);
  assert.match(viewButton, /<span>View<\/span>/);
  assert.doesNotMatch(viewButton, /Awaiting MR Faculty/);
  assert.equal(sandbox.isAwaitingFaculty({ status: "pending", requiresFacultyApproval: true }), true);
  assert.equal(sandbox.isAwaitingFaculty({ status: "pending", borrowerType: "Faculty" }), true);
  assert.equal(sandbox.isAwaitingFaculty({ status: "pending", requiresFacultyApproval: false, borrowerType: "Student" }), false);
  assert.equal(sandbox.isAwaitingFaculty({ status: "approved", requiresFacultyApproval: true }), false);

  assert.match(html, /id="borrowDetailApprovalBadge"[^>]*hidden>Awaiting MR Faculty<\/span>/);
  assert.match(html, /#technicianBorrowDetailsModal\s*\{[^}]*background:\s*transparent;[^}]*backdrop-filter:\s*blur\(8px\)/);
  assert.match(html, /body\.app-shell\.technician-dashboard-page:has\(#technicianBorrowDetailsModal:not\(\.hidden\)\) > :not\(#technicianBorrowDetailsModal\)\s*\{\s*filter:\s*blur\(5px\)/);
  assert.match(html, /html\.theme-light body\.app-shell\.technician-dashboard-page #technicianBorrowDetailsModal \.borrow-details-dialog\s*\{[^}]*background:\s*#ffffff !important/);
  assert.match(html, /badge\.className = `borrow-detail-status inline-flex/);
});

test("borrow details modal keeps close control beside the title and uses mobile space", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const mediaStart = html.indexOf(
    "@media (max-width: 768px) {",
    html.indexOf("#technicianBorrowDetailsModal #closeBorrowDetailsModal {")
  );
  const mediaEnd = html.indexOf("\n        }\n", mediaStart);
  assert.notEqual(mediaStart, -1);
  assert.ok(mediaEnd > mediaStart);
  const mobileStyles = html.slice(mediaStart, mediaEnd);

  assert.match(mobileStyles, /\.borrow-details-header \{\s*position:\s*relative;[\s\S]*?align-items:\s*stretch/);
  assert.match(mobileStyles, /#closeBorrowDetailsModal \{\s*position:\s*absolute;\s*top:\s*0;\s*right:\s*0/);
  assert.match(mobileStyles, /\.borrow-detail-grid \{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(mobileStyles, /\.borrow-detail-group-title,[\s\S]*?grid-column:\s*1 \/ -1/);
  assert.match(html, /@media \(max-width: 380px\) \{\s*#technicianBorrowDetailsModal \.borrow-detail-grid \{\s*grid-template-columns:\s*minmax\(0, 1fr\)/);
});
