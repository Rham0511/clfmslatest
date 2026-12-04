import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

class MockElement {
  constructor(dataset = {}) {
    this.dataset = dataset;
    this.listeners = {};
    this.attributes = {};
    this.classList = { toggle() {} };
    this.hidden = false;
    this.innerHTML = "";
    this.value = "";
  }

  addEventListener(type, handler) {
    this.listeners[type] = handler;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  getAttribute(name) {
    return this.attributes[name] ?? "false";
  }

  querySelector(selector) {
    if (selector === ".my-report-details") return this.details;
    return null;
  }
}

const loadReportTabs = async (reports) => {
  const html = await readFile(new URL("../views/faculty/faculty-report-equipment.html", import.meta.url), "utf8");
  const start = html.indexOf("        const reportTabs =");
  const end = html.indexOf("        let currentEquipmentId =", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const issueTab = new MockElement({ reportTab: "issue" });
  const reportsTab = new MockElement({ reportTab: "reports" });
  const elements = new Map([
    ["reportIssuePanel", new MockElement()],
    ["myReportsPanel", new MockElement()],
    ["myReportsList", new MockElement()],
    ["myReportsSearch", new MockElement()],
    ["myReportsStatus", new MockElement()]
  ]);
  elements.get("myReportsStatus").value = "all";
  const document = {
    activeElement: issueTab,
    querySelectorAll: () => [issueTab, reportsTab],
    querySelector: () => new MockElement(),
    getElementById: (id) => elements.get(id)
  };
  let requestedUrl = "";
  vm.runInNewContext(html.slice(start, end), {
    document,
    fetch: async (url) => {
      requestedUrl = url;
      return { ok: true, json: async () => reports };
    }
  });
  return { elements, issueTab, reportsTab, get requestedUrl() { return requestedUrl; } };
};

test("faculty report tabs load, filter, and safely expand My Reports", async () => {
  const page = await loadReportTabs([
    {
      id: 8,
      equipmentName: "Keyboard",
      equipmentId: "KBD-001",
      status: "Pending",
      category: "Equipment Damage",
      description: "<img src=x onerror=alert(1)>",
      dateReported: "2026-11-27T05:00:00.000Z"
    },
    {
      id: 9,
      equipmentName: "Router",
      equipmentId: "RTR-002",
      status: "Resolved",
      description: "No connection"
    }
  ]);

  await page.reportsTab.listeners.click();
  await new Promise((resolve) => setImmediate(resolve));

  const list = page.elements.get("myReportsList");
  assert.equal(page.requestedUrl, "/api/maintenance?mine=true");
  assert.match(list.innerHTML, /Keyboard/);
  assert.match(list.innerHTML, /my-report-details-heading/);
  assert.match(list.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(list.innerHTML, /<img src=x/);

  const search = page.elements.get("myReportsSearch");
  search.value = "router";
  search.listeners.input();
  assert.match(list.innerHTML, /Router/);
  assert.doesNotMatch(list.innerHTML, /Keyboard/);

  const details = new MockElement();
  details.hidden = true;
  const row = new MockElement();
  row.details = details;
  list.listeners.click({ target: { closest: () => row } });
  assert.equal(row.getAttribute("aria-expanded"), "true");
  assert.equal(details.hidden, false);
});
