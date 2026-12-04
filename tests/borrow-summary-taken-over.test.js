import test from "node:test";
import assert from "node:assert/strict";
import {
  countTransferredBorrowRecords,
  getTransferredBorrowerName
} from "../utils/borrowActivitySummary.js";

test("counts each returned QR handoff record once", () => {
  const records = [
    { status: "Returned", remarks: "Transferred to Alex via QR handoff after approval." },
    { status: "Returned", remarks: "Transferred to Jamie via equipment QR handoff." },
    { status: "Borrowed", remarks: "Borrowed directly via QR handoff from Pat." },
    { status: "Returned", remarks: "Transferred to Sam via Turn Over by Lee." },
    { status: "Returned", remarks: "Returned normally." }
  ];

  assert.equal(countTransferredBorrowRecords(records), 2);
  assert.equal(getTransferredBorrowerName(records[0].remarks), "Alex");
  assert.equal(getTransferredBorrowerName(records[1].remarks), "Jamie");
});
