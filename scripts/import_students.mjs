import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcryptjs from "bcryptjs";
import { Op } from "sequelize";
import XLSX from "xlsx";
import { User, sequelize } from "../models/userModel.js";

const EMAIL_DOMAIN = "gmail.com";
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_INPUT = path.join(PROJECT_ROOT, "img", "1F11-60.xlsx");
const DEFAULT_OUTPUT = path.join(PROJECT_ROOT, "credentials.csv");
const PASSWORD = "student";
const YEARS_BY_ROMAN = new Map([
  ["I", "1st Year"],
  ["II", "2nd Year"],
  ["III", "3rd Year"],
  ["IV", "4th Year"]
]);
const REQUIRED_COLUMNS = [
  "StudentName",
  "YearSection",
  "StudentID",
  "CardNo"
];

function parseArguments(args) {
  let commit = false;
  let dryRun = false;
  let file = DEFAULT_INPUT;
  let output = DEFAULT_OUTPUT;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--commit") {
      commit = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--file" || arg === "--output") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a path.`);
      if (arg === "--file") file = path.resolve(value);
      else output = path.resolve(value);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (commit && dryRun) throw new Error("Use either --dry-run or --commit, not both.");
  return { commit, file, output };
}

function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function removePunctuationOnlyTokens(value) {
  return cleanText(value)
    .replace(/(?:^|\s)[.,;:]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCase(value) {
  return cleanText(value)
    .toLocaleLowerCase("en")
    .replace(/(^|[\s'-])([\p{L}])/gu, (_, separator, letter) =>
      `${separator}${letter.toLocaleUpperCase("en")}`);
}

function emailPart(value) {
  return cleanText(value)
    .normalize("NFD")
    .toLocaleLowerCase("en")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]/g, "");
}

function parseStudentName(value, rowNumber) {
  const normalized = removePunctuationOnlyTokens(value);
  const commaIndex = normalized.indexOf(",");
  if (commaIndex < 1 || commaIndex !== normalized.lastIndexOf(",")) {
    throw new Error(`Row ${rowNumber}: StudentName must contain exactly one comma.`);
  }

  const lastName = removePunctuationOnlyTokens(normalized.slice(0, commaIndex));
  const rightSide = removePunctuationOnlyTokens(normalized.slice(commaIndex + 1));
  const parts = rightSide.split(" ").filter(Boolean);
  const lastPart = parts.at(-1) || "";
  const middleMatch = lastPart.match(/^([\p{L}])\.?$/u);
  const middleInitial = middleMatch ? `${middleMatch[1].toLocaleUpperCase("en")}.` : "";
  if (middleMatch) parts.pop();
  const firstName = parts.join(" ");

  if (!lastName || !firstName) {
    throw new Error(`Row ${rowNumber}: StudentName must include a first and last name.`);
  }

  const emailFirstName = emailPart(firstName);
  const emailLastName = emailPart(lastName);
  if (!emailFirstName || !emailLastName) {
    throw new Error(`Row ${rowNumber}: StudentName has no usable ASCII email name.`);
  }

  return {
    fullName: [titleCase(firstName), middleInitial, titleCase(lastName)]
      .filter(Boolean)
      .join(" "),
    firstName,
    lastName,
    middleInitial,
    baseEmail: `${emailFirstName}.${emailLastName}@${EMAIL_DOMAIN}`
  };
}

function parseYearSection(value, rowNumber) {
  const yearSection = String(value ?? "").trim();
  const match = yearSection.match(/^(BSIT|BSCPE)\s+(I|II|III|IV)\s*-\s*(F[1-3])$/i);
  if (!match) {
    throw new Error(`Row ${rowNumber}: unsupported YearSection "${yearSection}".`);
  }
  const [, program, romanYear, section] = match;
  const year = YEARS_BY_ROMAN.get(romanYear.toUpperCase());
  if (!year) throw new Error(`Row ${rowNumber}: unsupported year level "${romanYear}".`);

  return {
    yearSection,
    program: program.toUpperCase(),
    year,
    section: section.toUpperCase()
  };
}

function readStudents(file) {
  const workbook = XLSX.readFile(file, { cellDates: false });
  const worksheet = workbook.Sheets.Students;
  if (!worksheet) throw new Error('Workbook is missing the "Students" sheet.');

  const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "", raw: false });
  if (!rows.length) throw new Error('The "Students" sheet has no student rows.');
  const missingColumns = REQUIRED_COLUMNS.filter((column) =>
    !Object.prototype.hasOwnProperty.call(rows[0], column));
  if (missingColumns.length) {
    throw new Error(`Missing required columns: ${missingColumns.join(", ")}`);
  }

  const errors = [];
  const students = rows.map((row, index) => {
    const rowNumber = index + 2;
    try {
      const studentId = String(row.StudentID ?? "").trim();
      const cardNo = String(row.CardNo ?? "").trim();
      if (!studentId) throw new Error(`Row ${rowNumber}: StudentID is blank.`);
      if (!cardNo) throw new Error(`Row ${rowNumber}: CardNo is blank.`);
      const name = parseStudentName(row.StudentName, rowNumber);
      const academic = parseYearSection(row.YearSection, rowNumber);
      return {
        rowNumber,
        ...name,
        ...academic,
        studentId,
        cardNo
      };
    } catch (error) {
      errors.push(error.message);
      return null;
    }
  }).filter(Boolean);

  for (const [label, key] of [["StudentID", "studentId"], ["CardNo", "cardNo"]]) {
    const seen = new Set();
    for (const student of students) {
      const value = student[key].toLocaleLowerCase("en");
      if (seen.has(value)) errors.push(`Row ${student.rowNumber}: duplicate ${label} "${student[key]}" in workbook.`);
      seen.add(value);
    }
  }

  return { students, errors, total: rows.length };
}

function uniqueLastFourDigits(studentId) {
  const digits = studentId.replace(/\D/g, "");
  if (digits.length < 4) {
    throw new Error(`StudentID "${studentId}" does not contain four digits for an email collision suffix.`);
  }
  return digits.slice(-4);
}

function normalizeEmail(email) {
  return String(email ?? "").trim().toLocaleLowerCase("en");
}

function addSkip(student, reason, email = student.baseEmail) {
  return { ...student, email, status: "skipped-existing", reason };
}

async function findExistingUsers(students, transaction) {
  const emailCandidates = new Set();
  for (const student of students) {
    emailCandidates.add(student.baseEmail);
    emailCandidates.add(student.baseEmail.replace("@", `${uniqueLastFourDigits(student.studentId)}@`));
  }
  const existing = await User.findAll({
    where: {
      [Op.or]: [
        { student_number: { [Op.in]: students.map(({ studentId }) => studentId) } },
        { card_no: { [Op.in]: students.map(({ cardNo }) => cardNo) } },
        { email: { [Op.in]: [...emailCandidates] } }
      ]
    },
    attributes: ["id", "email", "student_number", "card_no"],
    transaction,
    raw: true
  });
  return {
    rows: existing,
    byEmail: new Map(existing.map((user) => [normalizeEmail(user.email), user]))
  };
}

function planImport(students, existingUsers) {
  const existingByStudentId = new Map(
    existingUsers.rows
      .filter((user) => user.student_number != null)
      .map((user) => [String(user.student_number).toLocaleLowerCase("en"), user])
  );
  const existingByCardNo = new Map(
    existingUsers.rows
      .filter((user) => user.card_no != null)
      .map((user) => [String(user.card_no).toLocaleLowerCase("en"), user])
  );
  const plannedEmails = new Map();
  const inserts = [];
  const skipped = [];
  const errors = [];

  for (const student of students) {
    const studentIdKey = student.studentId.toLocaleLowerCase("en");
    const cardNoKey = student.cardNo.toLocaleLowerCase("en");
    const studentIdMatch = existingByStudentId.get(studentIdKey);
    const cardNoMatch = existingByCardNo.get(cardNoKey);
    if (studentIdMatch || cardNoMatch) {
      const reasons = [];
      if (studentIdMatch) reasons.push(`StudentID matches user #${studentIdMatch.id}`);
      if (cardNoMatch) reasons.push(`CardNo matches user #${cardNoMatch.id}`);
      skipped.push(addSkip(student, reasons.join("; ")));
      continue;
    }

    let email = student.baseEmail;
    const baseEmailOwner = existingUsers.byEmail.get(normalizeEmail(email)) ||
      plannedEmails.get(normalizeEmail(email));
    if (baseEmailOwner &&
        String(baseEmailOwner.student_number || "").toLocaleLowerCase("en") !== studentIdKey) {
      try {
        email = email.replace("@", `${uniqueLastFourDigits(student.studentId)}@`);
      } catch (error) {
        errors.push(`Row ${student.rowNumber}: ${error.message}`);
        continue;
      }
    }

    const emailKey = normalizeEmail(email);
    const emailOwner = existingUsers.byEmail.get(emailKey) || plannedEmails.get(emailKey);
    if (emailOwner) {
      skipped.push(addSkip(
        student,
        `email ${email} already belongs to user #${emailOwner.id || "another import row"}`,
        email
      ));
      continue;
    }

    const planned = { ...student, email, status: "inserted" };
    inserts.push(planned);
    plannedEmails.set(emailKey, {
      id: null,
      email,
      student_number: student.studentId
    });
  }

  return { inserts, skipped, errors };
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

async function writeCredentialsCsv(file, rows) {
  const columns = ["full name", "StudentID", "email", "password", "YearSection", "status"];
  const lines = [
    columns.map(csvEscape).join(","),
    ...rows.map((row) => [
      row.fullName,
      row.studentId,
      row.email,
      row.status === "inserted" ? PASSWORD : "",
      row.yearSection,
      row.status
    ].map(csvEscape).join(","))
  ];
  await fs.writeFile(file, `${lines.join("\r\n")}\r\n`, { encoding: "utf8", mode: 0o600 });
  await fs.chmod(file, 0o600);
}

function printReport({ total, inserts, skipped, errors, commit, csvPath }) {
  console.log(`Mode: ${commit ? "COMMIT" : "DRY RUN (no account inserts)"}`);
  console.log(`Total rows: ${total}`);
  console.log(`Inserted: ${commit ? inserts.length : 0}${commit ? "" : ` (would insert: ${inserts.length})`}`);
  console.log(`Skipped: ${skipped.length}`);
  console.log(`Errors: ${errors.length}`);
  for (const item of skipped) {
    console.log(`Skipped: ${item.fullName} | ${item.studentId} | ${item.email || item.baseEmail} | ${item.reason}`);
  }
  for (const error of errors) console.error(`Error: ${error}`);
  console.log(`Credentials CSV: ${csvPath}`);
}

async function main() {
  const { commit, file, output } = parseArguments(process.argv.slice(2));
  const { students, errors: parseErrors, total } = readStudents(file);
  const fileErrors = [...parseErrors];
  if (fileErrors.length) {
    printReport({ total, inserts: [], skipped: [], errors: fileErrors, commit, csvPath: output });
    process.exitCode = 1;
    return;
  }

  if (commit) {
    console.warn("Reminder: make sure a recent database backup is available before committing.");
  }

  let report;
  let attemptedPlan = null;
  const csvTempPath = `${output}.${process.pid}.tmp`;
  try {
    report = await sequelize.transaction(async (transaction) => {
      const existingUsers = await findExistingUsers(students, transaction);
      const plan = planImport(students, existingUsers);
      attemptedPlan = plan;
      if (plan.errors.length) throw new Error(plan.errors.join("\n"));

      const csvRows = [...plan.inserts, ...plan.skipped]
        .sort((left, right) => left.rowNumber - right.rowNumber);
      await writeCredentialsCsv(csvTempPath, csvRows);

      if (commit) {
        for (const student of plan.inserts) {
          const passwordHash = await bcryptjs.hash(PASSWORD, 8);
          await User.create({
            name: student.fullName,
            email: student.email,
            password: passwordHash,
            role: "student",
            student_number: student.studentId,
            card_no: student.cardNo,
            year_section: student.yearSection,
            program: student.program,
            year: student.year,
            section: student.section,
            campus: null,
            photo: null,
            last_login_at: null,
            email_verified: true,
            verification_token: null,
            verification_expires_at: null,
            otp_code: null,
            otp_expires_at: null,
            otp_purpose: null
          }, { transaction });
        }
      }
      return plan;
    });
  } catch (error) {
    await fs.rm(csvTempPath, { force: true });
    const message = String(error?.message || error);
    const outcome = commit
      ? "all account inserts were rolled back"
      : "no account rows were written";
    printReport({
      total,
      inserts: [],
      skipped: attemptedPlan?.skipped || [],
      errors: [`Import transaction failed; ${outcome}. ${message}`],
      commit,
      csvPath: output
    });
    process.exitCode = 1;
    return;
  }

  try {
    await fs.rename(csvTempPath, output);
  } catch (error) {
    await fs.rm(csvTempPath, { force: true });
    printReport({
      total,
      inserts: report.inserts,
      skipped: report.skipped,
      errors: [`Account transaction succeeded, but credentials CSV could not be written: ${error.message}`],
      commit,
      csvPath: output
    });
    process.exitCode = 1;
    return;
  }

  printReport({
    total,
    inserts: report.inserts,
    skipped: report.skipped,
    errors: report.errors,
    commit,
    csvPath: output
  });
}

main()
  .catch((error) => {
    console.error(`Student import failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
