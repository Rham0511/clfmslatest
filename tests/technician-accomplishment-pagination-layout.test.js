import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("My Reports pagination controls are grouped on the right", async () => {
  const css = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const rule = css.match(/#accomplishments \.accomplishment-report-pagination\s*\{([^}]+)\}/);

  assert.ok(rule);
  assert.match(rule[1], /justify-content:\s*flex-end/);
  assert.match(
    html,
    /<div class="accomplishment-report-pagination"[^>]*>\s*<button id="accomplishmentReportPrevious"[\s\S]*?<div id="accomplishmentReportPages"[\s\S]*?<button id="accomplishmentReportNext"/
  );
});

test("My Reports pagination displays a current page number and updates it when selected", async () => {
  const html = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
  const start = html.indexOf("        function renderReportPagination(pageCount)");
  const end = html.indexOf("\n\n        const renderReportList", start);
  assert.notEqual(start, -1);
  assert.ok(end > start);

  const pageLabel = { textContent: "" };
  const previous = { disabled: false };
  const next = { disabled: false };
  const pageNumbers = {
    buttons: [],
    set innerHTML(markup) {
      this.markup = markup;
      this.buttons = [...markup.matchAll(/<button\b[^>]*data-report-page="([^"]+)"[^>]*>/g)].map((match) => ({
        dataset: { reportPage: match[1] },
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
  const sandbox = { reportPage: 1, reportPageLabel: pageLabel, reportPrevious: previous, reportNext: next, reportPageNumbers: pageNumbers };
  vm.runInNewContext(`${html.slice(start, end)}\nthis.renderPagination = renderReportPagination;`, sandbox);
  sandbox.renderReportList = () => sandbox.renderPagination(4);

  sandbox.renderPagination(1);
  assert.match(pageNumbers.markup, /data-report-page="1"[^>]*aria-current="page"/);
  assert.equal(previous.disabled, true);
  assert.equal(next.disabled, true);

  sandbox.reportPage = 2;
  sandbox.renderPagination(4);
  assert.match(pageNumbers.markup, /data-report-page="2"[^>]*aria-current="page"/);
  assert.equal(previous.disabled, false);
  assert.equal(next.disabled, false);

  pageNumbers.buttons.find((button) => button.dataset.reportPage === "4").listeners.click();
  assert.equal(sandbox.reportPage, 4);
  assert.match(pageNumbers.markup, /data-report-page="4"[^>]*aria-current="page"/);
});
