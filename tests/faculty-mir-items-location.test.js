import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

class MockElement {
  constructor() {
    this.children = [];
    this.className = "";
    this.textContent = "";
  }

  append(child) {
    this.children.push(child);
  }
}

const loadLocationHelpers = async () => {
  const html = await readFile(new URL("../views/faculty/faculty-mir-items.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)?.[1] || "";
  const start = script.indexOf("    function normalizeComLabLocation(value)");
  const end = script.indexOf("    function itemCondition(item)", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const sandbox = { document: { createElement: () => new MockElement() } };
  vm.runInNewContext(script.slice(start, end), sandbox);
  return { html, sandbox };
};

test("MR item location shows the ComLab first and room below without a separator", async () => {
  const { html, sandbox } = await loadLocationHelpers();
  const cell = vm.runInNewContext(`createMirLocationCell({
    laboratoryRoom: "Lab 2 — Room 204"
  })`, sandbox);

  assert.equal(cell.className, "mir-location-cell");
  assert.deepEqual(cell.children.map(({ className, textContent }) => [className, textContent]), [
    ["mir-location-lab", "COMLAB 2"],
    ["mir-location-room", "Room 204"]
  ]);
  assert.match(html, /\.mir-location-room[\s\S]*?font-size: \.68rem !important;/);
});
