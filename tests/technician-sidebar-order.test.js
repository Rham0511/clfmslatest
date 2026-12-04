import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function getTechnicianSidebarItems(path) {
  const html = await readFile(new URL(path, import.meta.url), "utf8");
  const configStart = html.indexOf("window.sidebarConfig");
  const itemsStart = html.indexOf("items: [", configStart);
  const itemsEnd = html.indexOf("]", itemsStart);
  assert.notEqual(configStart, -1);
  assert.notEqual(itemsStart, -1);
  assert.ok(itemsEnd > itemsStart);
  return [...html.slice(itemsStart, itemsEnd).matchAll(/\{ label: '([^']+)'/g)].map((match) => match[1]);
}

for (const path of [
  "../views/technician/technician-dashboard.html",
  "../views/technician/technician-profile.html"
]) {
  test(`technician sidebar on ${path.split("/").at(-1)} uses the accomplishment report label and places it above Audits`, async () => {
    const labels = await getTechnicianSidebarItems(path);
    assert.equal(labels.includes("My Profile"), false);
    assert.deepEqual(labels.slice(-3), ["Accomplishment Report", "Audits", "Logout"]);
  });
}
