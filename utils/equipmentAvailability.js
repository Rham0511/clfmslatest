const BORROWING_BLOCKED_STATUSES = new Set([
  "unserviceable",
  "lost",
  "missing",
  "under maintenance",
  "in use",
  "for repair",
  "for disposal"
]);

export function classifyEquipmentAvailability({
  status,
  nonBorrowable,
  currentlyBorrowed,
  hasPendingRequest,
  quantity
}) {
  if (nonBorrowable) {
    return {
      availability: "UNAVAILABLE",
      availabilityReason: "Air conditioners/AC units, CBT equipment, and cabinets cannot be borrowed"
    };
  }
  if (BORROWING_BLOCKED_STATUSES.has(String(status || "").trim().toLowerCase())) {
    return {
      availability: "UNAVAILABLE",
      availabilityReason: "Equipment condition/status does not allow borrowing"
    };
  }
  if (currentlyBorrowed) {
    return { availability: "BORROWED", availabilityReason: "Currently borrowed" };
  }
  if (hasPendingRequest) {
    return { availability: "UNAVAILABLE", availabilityReason: "A borrow request is pending or approved" };
  }
  if (Number(quantity ?? 0) < 1) {
    return { availability: "UNAVAILABLE", availabilityReason: "No inventory is currently available" };
  }
  return { availability: "AVAILABLE", availabilityReason: "Ready to borrow" };
}
