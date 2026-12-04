import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

async function loadSelectable(isFacultyBorrower) {
  const html = await readFile(new URL("../views/faculty/faculty-borrow-equipment.html", import.meta.url), "utf8");
  const start = html.indexOf("    function hasCurrentAccountability(item)");
  const end = html.indexOf("\n    function activateQrBorrowFocus", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const sandbox = {};
  vm.runInNewContext(
    `const isFacultyBorrower = ${isFacultyBorrower};\n${html.slice(start, end)}\nthis.isEquipmentSelectable = isEquipmentSelectable;`,
    sandbox
  );
  return sandbox.isEquipmentSelectable;
}

test("Faculty can request unassigned serviceable inventory but not inventory assigned to another Faculty member", async () => {
  const isSelectable = await loadSelectable(true);
  const unassignedEquipment = {
    status: "Serviceable",
    quantity: 1,
    hasActiveBorrowRecord: false,
    accountableFacultyUserId: null
  };
  assert.equal(isSelectable(unassignedEquipment), true);
  assert.equal(isSelectable({
    ...unassignedEquipment,
    accountableFacultyUserId: 42,
    isAssignedToCurrentFaculty: false
  }), false);
  assert.equal(isSelectable({
    ...unassignedEquipment,
    hasActiveBorrowRecord: true
  }), false);
});

test("Student selection also permits unassigned serviceable inventory", async () => {
  const isSelectable = await loadSelectable(false);
  assert.equal(isSelectable({
    status: "Serviceable",
    quantity: 1,
    hasActiveBorrowRecord: false,
    accountableFacultyUserId: null
  }), true);
});
