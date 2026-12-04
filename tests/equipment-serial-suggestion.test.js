import test from "node:test";
import assert from "node:assert/strict";
import { getNextEquipmentSerialSuggestion } from "../utils/equipmentSerialNumbers.js";

test("suggests the next unused serial number for the selected category prefix", () => {
  assert.deepEqual(
    getNextEquipmentSerialSuggestion("CPU-SN-", ["CPU-SN-001", "CPU-SN-009", "MON-SN-120", "CPU-SN-old"]),
    { prefix: "CPU-SN-", nextNumber: 10, serialNumber: "CPU-SN-010" }
  );
});

test("starts each prefix at 001 and grows beyond three digits", () => {
  assert.deepEqual(
    getNextEquipmentSerialSuggestion("MOU-SN-", []),
    { prefix: "MOU-SN-", nextNumber: 1, serialNumber: "MOU-SN-001" }
  );
  assert.equal(getNextEquipmentSerialSuggestion("MOU-SN-", ["MOU-SN-999"]).serialNumber, "MOU-SN-1000");
});
