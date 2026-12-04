import test from "node:test";
import assert from "node:assert/strict";
import { classifyEquipmentAvailability } from "../utils/equipmentAvailability.js";

test("serviceable inventory remains available without an active faculty assignment", () => {
  assert.deepEqual(classifyEquipmentAvailability({
    status: "Serviceable",
    nonBorrowable: false,
    currentlyBorrowed: false,
    hasPendingRequest: false,
    quantity: 1
  }), {
    availability: "AVAILABLE",
    availabilityReason: "Ready to borrow"
  });
});

test("availability still excludes active requests, borrowed equipment, and blocked inventory", () => {
  assert.equal(classifyEquipmentAvailability({
    status: "Serviceable",
    currentlyBorrowed: false,
    hasPendingRequest: true,
    quantity: 1
  }).availability, "UNAVAILABLE");
  assert.equal(classifyEquipmentAvailability({
    status: "Serviceable",
    currentlyBorrowed: true,
    hasPendingRequest: false,
    quantity: 1
  }).availability, "BORROWED");
  assert.equal(classifyEquipmentAvailability({
    status: "Under Maintenance",
    currentlyBorrowed: false,
    hasPendingRequest: false,
    quantity: 1
  }).availability, "UNAVAILABLE");
  assert.equal(classifyEquipmentAvailability({
    status: "Serviceable",
    nonBorrowable: true,
    currentlyBorrowed: false,
    hasPendingRequest: false,
    quantity: 1
  }).availability, "UNAVAILABLE");
  assert.equal(classifyEquipmentAvailability({
    status: "Serviceable",
    currentlyBorrowed: false,
    hasPendingRequest: false,
    quantity: 0
  }).availability, "UNAVAILABLE");
});
