import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {
  createUserDirectoryDocx,
  formatUserDirectoryValue,
  groupUsersByYearSection,
  sortUsersByYearSection
} from "../utils/userDirectoryExportDocuments.js";

test("year/section export normalizes year and section without changing stored account data", () => {
  assert.equal(formatUserDirectoryValue({
    year_section: "BSIT II - F1",
    year: "2nd Year",
    section: "F1"
  }, "year_section"), "2nd Year - F1");
  assert.equal(formatUserDirectoryValue({
    year_section: "",
    year: "II",
    section: "F1"
  }, "year_section"), "II - F1");
});

test("directory exports sort and group accounts by year and section", () => {
  const users = [
    { name: "B User", year: "4th Year", section: "F2" },
    { name: "A User", year: "III", section: "F1" },
    { name: "C User", year: "I", section: "F1" },
    { name: "D User", year: "III", section: "F1" }
  ];

  assert.deepEqual(
    sortUsersByYearSection(users).map((user) => user.name),
    ["C User", "A User", "D User", "B User"]
  );
  assert.deepEqual(
    groupUsersByYearSection(users).map((group) => [group.label, group.accounts.length]),
    [
      ["I - F1", 1],
      ["III - F1", 2],
      ["4th Year - F2", 1]
    ]
  );
});

test("Word export uses a styled table with repeating headers and page numbering", async () => {
  const buffer = await createUserDirectoryDocx({
    users: [
      { name: "Abigail Duran", email: "abigail@example.com", year_section: "BSIT II - F1", year: "2nd Year", section: "F1", createdAt: new Date("2026-11-24T10:00:00Z") },
      { name: "Juan Santos", email: "juan@example.com", year: "II", section: "F2" }
    ],
    fields: ["name", "email", "year_section"],
    labels: ["Full name", "Email", "Student year / section"],
    generatedAt: new Date("2026-11-26T05:00:00Z")
  });

  assert.equal(buffer.subarray(0, 2).toString(), "PK");
  const archive = await JSZip.loadAsync(buffer);
  const documentXml = await archive.file("word/document.xml").async("string");
  const footerXml = await archive.file("word/footer1.xml").async("string");

  assert.ok(documentXml.includes("USER DIRECTORY EXPORT"));
  assert.ok(documentXml.includes("Student year / section"));
  assert.ok(documentXml.includes("Abigail Duran"));
  assert.ok(documentXml.includes("2nd Year - F1"));
  assert.ok(!documentXml.includes("BSIT II"));
  assert.ok(documentXml.includes("II - F2"));
  assert.ok(documentXml.includes("w:tblHeader"));
  assert.ok(documentXml.includes('w:fill="166534"'));
  assert.equal((documentXml.match(/<w:tr>/g) || []).length, 4);
  assert.ok(footerXml.includes("PAGE"));
  assert.ok(footerXml.includes("NUMPAGES"));
});
