import path from "node:path";
import { fileURLToPath } from "node:url";
import { Op } from "sequelize";
import XLSX from "xlsx";
import { User, sequelize } from "../models/userModel.js";
import {
  ensureStudentRosterMembershipTable,
  StudentRosterMembership
} from "../models/studentRosterMembershipModel.js";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const WORKBOOK_PATH = path.join(SCRIPT_DIRECTORY, "..", "img", "1F11-60.xlsx");
const EXPECTED_ROWS = 60;
const ROSTER_KEY = "bsit-2-f1-1f11-60";
const ROSTER_LABEL = "2nd Year - F1";
const LEGACY_YEAR_SECTION = "BSIT II - F1";

function parseArguments(args) {
  let commit = false;
  for (const arg of args) {
    if (arg === "--commit") commit = true;
    else if (arg !== "--dry-run") throw new Error(`Unknown argument: ${arg}`);
  }
  if (args.includes("--commit") && args.includes("--dry-run")) {
    throw new Error("Use either --dry-run or --commit, not both.");
  }
  return { commit };
}

function readRoster() {
  const workbook = XLSX.readFile(WORKBOOK_PATH, { cellDates: false });
  const worksheet = workbook.Sheets.Students;
  if (!worksheet) throw new Error('Workbook is missing the "Students" sheet.');
  const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "", raw: false });
  if (rows.length !== EXPECTED_ROWS) {
    throw new Error(`Expected ${EXPECTED_ROWS} roster rows, found ${rows.length}.`);
  }
  const studentIds = rows.map((row) => String(row.StudentID || "").trim());
  if (studentIds.some((studentId) => !studentId) ||
      new Set(studentIds.map((studentId) => studentId.toLowerCase())).size !== EXPECTED_ROWS) {
    throw new Error("The roster must contain 60 unique, non-empty Student IDs.");
  }
  if (rows.some((row) => String(row.YearSection || "").trim().toUpperCase() !== LEGACY_YEAR_SECTION)) {
    throw new Error('The workbook contains rows outside the expected "BSIT II - F1" roster.');
  }
  return studentIds;
}

function validateUsers(users, studentIds) {
  const byStudentId = new Map(users.map((user) => [String(user.student_number).trim().toLowerCase(), user]));
  const missing = studentIds.filter((studentId) => !byStudentId.has(studentId.toLowerCase()));
  if (missing.length) {
    throw new Error(`${missing.length} roster Student ID(s) do not match an account. No membership records were written.`);
  }
  const invalid = studentIds.filter((studentId) => {
    const user = byStudentId.get(studentId.toLowerCase());
    const savedYearSection = String(user.year_section || "").trim().replace(/\s+/g, " ").toLowerCase();
    return String(user.role || "").trim().toLowerCase() !== "student" ||
      String(user.program || "").trim().toUpperCase() !== "BSIT" ||
      String(user.year || "").trim().toLowerCase() !== "2nd year" ||
      String(user.section || "").trim().toUpperCase() !== "F1" ||
      !["", LEGACY_YEAR_SECTION.toLowerCase(), ROSTER_LABEL.toLowerCase()].includes(savedYearSection);
  });
  if (invalid.length) {
    throw new Error(`${invalid.length} matched account(s) do not have the expected student, BSIT, 2nd Year, F1 values. No membership records were written.`);
  }
  return studentIds.map((studentId) => byStudentId.get(studentId.toLowerCase()));
}

function needsYearSectionUpdate(user) {
  return String(user.year_section || "").trim().replace(/\s+/g, " ").toLowerCase() ===
    LEGACY_YEAR_SECTION.toLowerCase();
}

function hasBlankYearSection(user) {
  return !String(user.year_section || "").trim();
}

async function main() {
  const { commit } = parseArguments(process.argv.slice(2));
  const studentIds = readRoster();
  const query = {
    where: { student_number: { [Op.in]: studentIds } },
    attributes: ["id", "student_number", "role", "program", "year", "section", "year_section"],
    raw: true
  };
  const users = validateUsers(await User.findAll(query), studentIds);
  const accountsToNormalize = users.filter(needsYearSectionUpdate).length;
  const blankYearSectionCount = users.filter(hasBlankYearSection).length;
  const alreadyNormalizedCount = users.length - accountsToNormalize - blankYearSectionCount;

  let existingMemberships = 0;
  const [tableRows] = await sequelize.query(
    "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'student_roster_memberships' LIMIT 1"
  );
  if (tableRows.length) {
    existingMemberships = await StudentRosterMembership.count({ where: { rosterKey: ROSTER_KEY } });
  }

  if (!commit) {
    console.log("Mode: DRY RUN (no database writes)");
    console.log(`Roster rows: ${studentIds.length}`);
    console.log(`Matched accounts: ${users.length}`);
    console.log(`Existing memberships: ${existingMemberships}`);
    console.log(`Would link: ${users.length - existingMemberships} account(s)`);
    console.log(`Would set Year / Section to "${ROSTER_LABEL}" for: ${accountsToNormalize} account(s)`);
    console.log(`Already normalized: ${alreadyNormalizedCount} account(s)`);
    console.log(`Blank Year / Section values left untouched: ${blankYearSectionCount} account(s)`);
    return;
  }

  await ensureStudentRosterMembershipTable();
  await sequelize.transaction(async (transaction) => {
    const transactionUsers = validateUsers(await User.findAll({
      where: { student_number: { [Op.in]: studentIds } },
      attributes: ["id", "student_number", "role", "program", "year", "section", "year_section"],
      transaction
    }), studentIds);
    for (const user of transactionUsers) {
      if (needsYearSectionUpdate(user)) {
        await user.update({ year_section: ROSTER_LABEL }, { transaction });
      }
    }
    await StudentRosterMembership.bulkCreate(transactionUsers.map((user) => ({
      rosterKey: ROSTER_KEY,
      rosterLabel: ROSTER_LABEL,
      userId: user.id,
      program: "BSIT",
      year: "2nd Year",
      section: "F1"
    })), {
      transaction,
      ignoreDuplicates: true
    });
  });

  const linkedCount = await StudentRosterMembership.count({ where: { rosterKey: ROSTER_KEY } });
  if (linkedCount !== EXPECTED_ROWS) {
    throw new Error(`Expected ${EXPECTED_ROWS} roster memberships after commit, found ${linkedCount}.`);
  }
  console.log("Mode: COMMIT");
  console.log(`Roster rows linked: ${linkedCount}`);
  console.log(`Year / Section normalized: ${accountsToNormalize} account(s)`);
  console.log(`Blank Year / Section values left untouched: ${blankYearSectionCount} account(s)`);
}

main()
  .catch((error) => {
    console.error(`Roster linking failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
