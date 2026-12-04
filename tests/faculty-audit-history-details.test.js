import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

class MockButton {
  constructor() {
    this.dataset = {};
    this.attributes = {};
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }
}

const loadAuditHelpers = async () => {
  const html = await readFile(new URL("../views/faculty/faculty-audit-history.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)?.[1] || "";
  const start = script.indexOf("    function createAuditDetailsButton(entry)");
  const end = script.indexOf("    function renderAuditPagination", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const sandbox = {
    auditDetailsPopover: { id: "auditDetailsPopover" },
    document: { createElement: () => new MockButton() },
    formatAuditTimestamp: () => "Oct 17, 2026, 11:33 PM"
  };
  vm.runInNewContext(script.slice(start, end), sandbox);
  return { html, sandbox };
};

test("borrow history details include labeled record context and reason", async () => {
  const { sandbox } = await loadAuditHelpers();
  const button = vm.runInNewContext(`createAuditDetailsButton({
    title: "System Unit",
    actorLabel: "Borrower",
    actor: "Mark Rhamzel Mogol",
    status: "rejected",
    time: "2026-10-17T15:33:00.000Z",
    detailItems: [
      { label: "Item ID", value: "CPU-091" },
      { label: "Serial number", value: "SN-091" },
      { label: "Quantity", value: 1 },
      { label: "Reason / purpose", value: "No reason provided" }
    ]
  })`, sandbox);
  const details = JSON.parse(button.dataset.auditDetails);

  assert.deepEqual(details.map(({ label }) => label), [
    "Activity", "Borrower", "Item", "Date & time",
    "Item ID", "Serial number", "Quantity", "Reason / purpose"
  ]);
  assert.equal(details.at(-1).value, "No reason provided");
  assert.equal(button.attributes["aria-controls"], "auditDetailsPopover");
});

test("borrowed and terminal statuses receive readable theme-specific badge classes", async () => {
  const { html, sandbox } = await loadAuditHelpers();

  assert.equal(vm.runInNewContext(`getAuditStatusClass("borrowed")`, sandbox), "audit-status-badge--borrowed");
  assert.equal(vm.runInNewContext(`getAuditStatusClass("returned")`, sandbox), "audit-status-badge--returned");
  assert.equal(vm.runInNewContext(`getAuditStatusClass("rejected")`, sandbox), "audit-status-badge--rejected");
  assert.ok(html.indexOf('for="auditSearch"') < html.indexOf('for="auditViewType"'));
  assert.match(html, /<label for="auditStatusFilter">Status<\/label>[\s\S]*?<select id="auditStatusFilter"/);
  assert.match(html, /#auditPagination button\[aria-current="page"\][\s\S]*?background-color: #166534 !important;[\s\S]*?color: #ffffff !important;/);
  assert.match(html, /html\.theme-light body\.app-shell\.faculty-page #auditHistoryList \.audit-status-badge--rejected[\s\S]*?background: #ffe4e6 !important;[\s\S]*?color: #9f1239 !important;/);
});

test("audit status dropdown filters rows and only offers statuses in the selected history", async () => {
  const html = await readFile(new URL("../views/faculty/faculty-audit-history.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)?.[1] || "";
  const start = script.indexOf("    function normalizeAuditStatus(value)");
  const end = script.indexOf("    function renderCurrentAuditPage()", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const auditStatusFilter = {
    value: "",
    options: [],
    replaceChildren() { this.options = []; },
    append(option) { this.options.push(option); }
  };
  const sandbox = {
    auditStatusFilter,
    auditSearch: { value: "" },
    auditDateFrom: { value: "" },
    auditDateTo: { value: "" },
    allAuditEntries: [],
    currentAuditEntries: [],
    currentAuditEmptyMessage: "",
    auditCurrentPage: 3,
    document: { createElement: () => ({}) },
    hideAuditDetails() {},
    renderCurrentAuditPage() {}
  };
  vm.runInNewContext(script.slice(start, end), sandbox);
  vm.runInNewContext(`updateAuditStatusOptions([
    { status: "rejected" },
    { status: "returned" },
    { status: "rejected" }
  ]);
  auditStatusFilter.value = "rejected";
  allAuditEntries = [
    { status: "rejected", title: "Keyboard" },
    { status: "returned", title: "Mouse" }
  ];
  applyAuditFilters();`, sandbox);

  assert.deepEqual(auditStatusFilter.options.map(({ value, textContent }) => [value, textContent]), [
    ["", "All statuses"],
    ["rejected", "Rejected"],
    ["returned", "Returned"]
  ]);
  assert.equal(sandbox.currentAuditEntries.length, 1);
  assert.equal(sandbox.currentAuditEntries[0].title, "Keyboard");
  assert.equal(sandbox.auditCurrentPage, 1);
});

test("audit pagination shows three sliding page numbers and tracks the current page", async () => {
  const html = await readFile(new URL("../views/faculty/faculty-audit-history.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)?.[1] || "";
  const start = script.indexOf("    function renderAuditPagination(totalRecords)");
  const end = script.indexOf("    function renderEntries", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const pagination = {
    hidden: false,
    children: [],
    replaceChildren() { this.children = []; },
    append(element) { this.children.push(element); }
  };
  const sandbox = {
    auditPageCount: 1,
    auditCurrentPage: 1,
    auditRowsPerPage: 7,
    pagination,
    document: {
      createElement: () => ({
        dataset: {},
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; }
      })
    }
  };
  vm.runInNewContext(script.slice(start, end), sandbox);
  vm.runInNewContext("renderAuditPagination(30)", sandbox);
  const pageNumbers = () => pagination.children
    .filter((child) => child.dataset.auditPage)
    .map((child) => child.textContent);

  assert.deepEqual(pageNumbers(), ["1", "2", "3"]);
  sandbox.auditCurrentPage = 2;
  vm.runInNewContext("renderAuditPagination(30)", sandbox);
  assert.deepEqual(pageNumbers(), ["2", "3", "4"]);
  assert.equal(pagination.children.find((child) => child.attributes["aria-current"] === "page").textContent, "2");
  sandbox.auditCurrentPage = 5;
  vm.runInNewContext("renderAuditPagination(30)", sandbox);
  assert.deepEqual(pageNumbers(), ["3", "4", "5"]);
});
