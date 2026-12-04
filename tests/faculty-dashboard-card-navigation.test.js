import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const dashboardHtml = await readFile(new URL("../views/faculty/faculty-dashboard.html", import.meta.url), "utf8");
const borrowEquipmentHtml = await readFile(new URL("../views/faculty/faculty-borrow-equipment.html", import.meta.url), "utf8");
const sidebarScript = await readFile(new URL("../public/js/sidebar-component.js", import.meta.url), "utf8");

test("Faculty request cards open Borrow Equipment on the Borrow Requests tab", () => {
  assert.match(dashboardHtml, /href="\/faculty-borrow-equipment#borrow-requests"[^>]*aria-label="View my active borrowings"/);
  assert.match(dashboardHtml, /href="\/faculty-borrow-equipment#borrow-requests" class="faculty-request-total"/);
  assert.match(dashboardHtml, /href="\/faculty-borrow-equipment#borrow-requests" class="faculty-request-breakdown-item"/);
  assert.match(
    borrowEquipmentHtml,
    /window\.location\.hash === '#borrow-requests'[\s\S]*?getElementById\('borrowRequestsTab'\)\?\.click\(\)[\s\S]*?querySelector\('\.borrow-tab-switcher'\)\?\.scrollIntoView\(\{ block: 'start' \}\)/
  );
  assert.match(borrowEquipmentHtml, /\.borrow-tab-switcher\s*\{[^}]*scroll-margin-top:\s*5rem;/);
});

test("MR items card continues to open its own page", () => {
  assert.match(dashboardHtml, /href="\/faculty-mir-items" aria-label="View MR items"/);
});

test("Borrow Requests hash keeps Borrow Equipment active in the sidebar", () => {
  const start = sidebarScript.indexOf("function normalizeRoute(path)");
  const end = sidebarScript.indexOf("\nfunction updateSidebarNewReportsNotification", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const sandbox = {
    window: {
      location: {
        pathname: "/faculty-borrow-equipment",
        hash: "#borrow-requests",
        search: ""
      }
    },
    getSidebarConfig: () => ({ items: [{ href: "/faculty-borrow-equipment" }] })
  };
  vm.runInNewContext(
    `${sidebarScript.slice(start, end)}\nthis.getActivePath = getActivePath;`,
    sandbox
  );

  assert.equal(sandbox.getActivePath(), "/faculty-borrow-equipment");
});
