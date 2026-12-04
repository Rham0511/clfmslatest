import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const dashboardCss = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");

function extractFunction(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1);
  assert.ok(end > start);
  return source.slice(start, end);
}

test("borrow records show ten rows per page and update the range when advancing", () => {
  const tableFunction = extractFunction(
    dashboardHtml,
    "        function renderBorrowTable()",
    "\n\n        function openBorrowDetailsModal"
  );
  const records = Array.from({ length: 23 }, (_, index) => ({
    id: index + 1,
    borrowerName: `Borrower ${index + 1}`,
    borrowerType: "Student",
    equipmentName: `Equipment ${index + 1}`,
    equipmentId: `EQ-${index + 1}`,
    status: "returned"
  }));
  const body = { innerHTML: "" };
  const count = { textContent: "" };
  const range = { textContent: "" };
  const elements = new Map([
    ["technicianBorrowTableBody", body],
    ["borrowRecordsCount", count],
    ["borrowRecordsRange", range]
  ]);
  let pageCount = 0;
  const state = { records, currentPage: 1, pageSize: 10 };
  const sandbox = {
    borrowRequestState: state,
    document: { getElementById: (id) => elements.get(id) || null },
    getBorrowVisibleRecords: () => state.records,
    getBorrowStatusText: () => "Returned",
    getBorrowBadgeClass: () => "status-class",
    escapeBorrowText: (value) => String(value),
    formatBorrowDateTime: () => "Nov 24, 2026",
    renderBorrowViewButton: (id) => `<button>${id}</button>`,
    renderBorrowPagination: (totalPages) => { pageCount = totalPages; }
  };
  vm.runInNewContext(`${tableFunction}\nthis.renderTable = renderBorrowTable;`, sandbox);

  sandbox.renderTable();
  assert.equal((body.innerHTML.match(/<tr id="borrow-request-/g) || []).length, 10);
  assert.equal(range.textContent, "Showing 1–10 of 23");
  assert.equal(pageCount, 3);

  state.currentPage = 2;
  sandbox.renderTable();
  assert.equal((body.innerHTML.match(/<tr id="borrow-request-/g) || []).length, 10);
  assert.match(body.innerHTML, /id="borrow-request-11"/);
  assert.match(body.innerHTML, /id="borrow-request-20"/);
  assert.doesNotMatch(body.innerHTML, /id="borrow-request-21"/);
  assert.equal(range.textContent, "Showing 11–20 of 23");
});

test("borrow pagination stays visible with disabled navigation when there is only one page", () => {
  const paginationFunction = extractFunction(
    dashboardHtml,
    "        function renderBorrowPagination(totalPages)",
    "\n\n        const isBorrowAwaitingFacultyApproval"
  );
  const container = {
    buttons: [],
    set innerHTML(markup) {
      this.markup = markup;
      this.buttons = [...markup.matchAll(/<button\b[^>]*data-borrow-page="([^"]+)"[^>]*>/g)].map((match) => ({
        dataset: { borrowPage: match[1] },
        disabled: /\sdisabled(?:\s|>)/.test(match[0]),
        markup: match[0],
        listeners: {},
        addEventListener(type, handler) {
          this.listeners[type] = handler;
        }
      }));
    },
    querySelectorAll() {
      return this.buttons;
    }
  };
  const state = { currentPage: 1 };
  const sandbox = {
    borrowRequestState: state,
    document: { getElementById: () => container }
  };
  sandbox.renderBorrowTable = () => sandbox.renderPagination(12);
  vm.runInNewContext(`${paginationFunction}\nthis.renderPagination = renderBorrowPagination;`, sandbox);

  sandbox.renderPagination(1);
  assert.match(container.markup, /data-borrow-page="prev"[^>]*disabled/);
  assert.match(container.markup, /data-borrow-page="1"[^>]*aria-current="page"/);
  assert.match(container.markup, /data-borrow-page="next"[^>]*disabled/);
  assert.equal(container.buttons.length, 3);

  sandbox.renderPagination(12);
  container.buttons.find((button) => button.dataset.borrowPage === "next").listeners.click();
  assert.equal(state.currentPage, 2);
  assert.match(container.markup, /data-borrow-page="2"[^>]*aria-current="page"/);
  assert.match(container.markup, /data-borrow-page="next" aria-label="Next page"/);
});

test("borrow table uses the requested ten-record page size", () => {
  const stateStart = dashboardHtml.indexOf("        const borrowRequestState = {");
  const stateEnd = dashboardHtml.indexOf("\n        };", stateStart) + "\n        };".length;
  assert.notEqual(stateStart, -1);
  assert.ok(stateEnd > stateStart);
  const sandbox = {};
  vm.runInNewContext(`${dashboardHtml.slice(stateStart, stateEnd)}\nthis.state = borrowRequestState;`, sandbox);
  assert.equal(sandbox.state.pageSize, 10);
});

test("borrow pagination is aligned to the right on desktop and mobile", () => {
  const desktopRule = dashboardCss.match(/#borrow-requests #technicianBorrowPagination\s*\{([^}]+)\}/);
  assert.ok(desktopRule);
  assert.match(desktopRule[1], /margin-left:\s*auto/);
  assert.match(desktopRule[1], /justify-content:\s*flex-end/);

  assert.match(
    dashboardCss,
    /@media \(max-width: 760px\)[\s\S]*?#borrow-requests #technicianBorrowPagination\s*\{[^}]*justify-content:\s*flex-end/
  );
});

test("mobile borrow controls fit the viewport and leave room around floating actions", () => {
  const accomplishmentsStart = dashboardCss.indexOf("/* Accomplishments:");
  const mobileRulesStart = dashboardCss.lastIndexOf("@media (max-width: 640px) {", accomplishmentsStart);
  const mobileRules = dashboardCss.slice(mobileRulesStart, accomplishmentsStart);

  assert.match(mobileRules, /\.borrow-records-panel > \.system-filter-row \{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(mobileRules, /\.borrow-records-panel > \.system-filter-row > div:first-child,[\s\S]*?div:last-child \{\s*grid-column:\s*1 \/ -1/);
  assert.match(mobileRules, /\.borrow-records-scroll \{\s*max-height:\s*none;\s*overflow:\s*visible/);
  assert.match(mobileRules, /\.borrow-records-table tbody tr:not\(:has\(td\[colspan\]\)\) \{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(mobileRules, /\.borrow-records-table tbody td:nth-child\(1\),[\s\S]*?td:nth-child\(2\),[\s\S]*?td:nth-child\(6\) \{\s*grid-column:\s*auto/);
  assert.match(mobileRules, /#technicianBorrowPagination \{\s*box-sizing:\s*border-box;\s*width:\s*100%;\s*margin-left:\s*auto;\s*padding-right:\s*3\.5rem/);
  assert.match(mobileRules, /\.technician-borrow-action-btn \{\s*width:\s*2\.75rem;\s*height:\s*2\.75rem/);
  assert.match(dashboardHtml, /technician-dashboard\.css\?v=72/);
});
