import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  PageNumber,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";

const BODY_FONT = "Calibri";
const DARK_GREEN = "14532D";
const GREEN = "166534";
const PALE_GREEN = "F1F7F2";
const BORDER_GREEN = "D5E2D8";
const BODY_TEXT = "26332B";
const MUTED_TEXT = "68766D";
const A4_PORTRAIT_WIDTH = 11906;
const A4_PORTRAIT_HEIGHT = 16838;
const A4_LANDSCAPE_WIDTH = A4_PORTRAIT_HEIGHT;
const A4_LANDSCAPE_HEIGHT = A4_PORTRAIT_WIDTH;

function isVerified(value) {
  return value === true || value === 1 || String(value).trim().toLowerCase() === "true";
}

function formatYearSection(user) {
  const year = String(user.year || "").trim().replace(/\s+/g, " ");
  const section = String(user.section || "").trim().replace(/\s+/g, " ");
  if (year && section) return `${year} - ${section}`;
  const savedValue = String(user.year_section || "").trim().replace(/\s+/g, " ");
  if (savedValue) return savedValue;
  return [year, section].filter(Boolean).join(" - ");
}

function getYearSectionSortValue(user) {
  const value = formatYearSection(user);
  if (!value) return { rank: 999, section: "", label: "No Year / Section" };

  const match = value.match(/(?:^|[\s-])(I{1,4}|IV|V?I{0,3}|[1-4])(?:st|nd|rd|th)?\s*(?:Year)?(?:\s*[-]\s*)?/i);
  let rank = 999;
  if (match) {
    const number = match[1].toUpperCase();
    if (/^\d+$/.test(number)) rank = Number(number);
    else {
      const roman = { I: 1, II: 2, III: 3, IV: 4 };
      rank = roman[number] || 999;
    }
  }

  const ordinalMatch = value.match(/([1-4])(?:st|nd|rd|th)\s+year/i);
  if (ordinalMatch) rank = Number(ordinalMatch[1]);
  const sectionMatch = value.match(/(?:-\s*)?(F\d+|[A-Z]\d*)\s*$/i);
  return {
    rank,
    section: sectionMatch ? sectionMatch[1].toUpperCase() : value,
    label: value
  };
}

export function compareUsersByYearSection(left, right) {
  const leftValue = getYearSectionSortValue(left);
  const rightValue = getYearSectionSortValue(right);
  if (leftValue.rank !== rightValue.rank) return leftValue.rank - rightValue.rank;
  if (leftValue.section !== rightValue.section) return leftValue.section.localeCompare(rightValue.section, "en", { numeric: true });
  return String(left.name || "").localeCompare(String(right.name || ""), "en", { sensitivity: "base", numeric: true });
}

export function sortUsersByYearSection(users) {
  return [...users].sort(compareUsersByYearSection);
}

export function groupUsersByYearSection(users) {
  const groups = new Map();
  sortUsersByYearSection(users).forEach((user) => {
    const label = formatYearSection(user) || "No Year / Section";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(user);
  });
  return [...groups.entries()].map(([label, accounts]) => ({ label, accounts }));
}

export function formatUserDirectoryValue(user, field) {
  if (field === "year_section") return formatYearSection(user);
  if (field === "email_verified") return isVerified(user.email_verified) ? "Verified" : "Unverified";

  const value = user[field];
  if (field === "createdAt" || field === "last_login_at") {
    if (!value) return "";
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
  }
  return value == null ? "" : String(value);
}

function formatDocxValue(user, field) {
  if (field !== "createdAt" && field !== "last_login_at") {
    return formatUserDirectoryValue(user, field);
  }
  const value = user[field];
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function createCellBorders() {
  const border = { style: BorderStyle.SINGLE, size: 4, color: BORDER_GREEN };
  return { top: border, bottom: border, left: border, right: border };
}

function createTableCell(value, width, { header = false, shaded = false, fontSize = 16 } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: "center",
    margins: { top: 80, bottom: 80, left: 90, right: 90 },
    shading: header ? { fill: GREEN } : shaded ? { fill: PALE_GREEN } : undefined,
    borders: createCellBorders(),
    children: [new Paragraph({
      keepLines: true,
      spacing: { before: 0, after: 0 },
      children: [new TextRun({
        text: String(value ?? "") || "—",
        bold: header,
        color: header ? "FFFFFF" : BODY_TEXT,
        size: fontSize,
        font: BODY_FONT
      })]
    })]
  });
}

function createFooter() {
  return new Footer({ children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 0 },
    children: [
      new TextRun({
        text: "ComLab Facilities Management · User Directory Export  |  Page ",
        color: MUTED_TEXT,
        size: 15,
        font: BODY_FONT
      }),
      new TextRun({ children: [PageNumber.CURRENT], color: MUTED_TEXT, size: 15, font: BODY_FONT }),
      new TextRun({ text: " of ", color: MUTED_TEXT, size: 15, font: BODY_FONT }),
      new TextRun({ children: [PageNumber.TOTAL_PAGES], color: MUTED_TEXT, size: 15, font: BODY_FONT })
    ]
  })] });
}

export async function createUserDirectoryDocx({ users, fields, labels, generatedAt = new Date() }) {
  if (!Array.isArray(users) || !users.length) throw new Error("At least one account is required for a Word export.");
  if (!Array.isArray(fields) || !fields.length || !Array.isArray(labels) || fields.length !== labels.length) {
    throw new Error("Word export fields and labels must be provided in matching order.");
  }

  const landscape = fields.length > 6;
  const pageWidth = landscape ? A4_LANDSCAPE_WIDTH : A4_PORTRAIT_WIDTH;
  const pageHeight = landscape ? A4_LANDSCAPE_HEIGHT : A4_PORTRAIT_HEIGHT;
  const contentWidth = pageWidth - 1440;
  const columnWeights = labels.map((label) => Math.max(8, Math.min(String(label).length, 22)));
  const totalWeight = columnWeights.reduce((sum, weight) => sum + weight, 0);
  const columnWidths = columnWeights.map((weight) => Math.floor(contentWidth * weight / totalWeight));
  columnWidths[columnWidths.length - 1] += contentWidth - columnWidths.reduce((sum, width) => sum + width, 0);
  const fontSize = fields.length > 9 ? 14 : 16;
  const generatedLabel = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(generatedAt);
  const footer = createFooter();
  const groupChildren = groupUsersByYearSection(users).flatMap((group) => {
    const tableRows = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: labels.map((label, index) => createTableCell(label, columnWidths[index], {
          header: true,
          fontSize
        }))
      }),
      ...group.accounts.map((user, rowIndex) => new TableRow({
        cantSplit: true,
        children: fields.map((field, columnIndex) => createTableCell(
          formatDocxValue(user, field),
          columnWidths[columnIndex],
          { shaded: rowIndex % 2 === 1, fontSize }
        ))
      }))
    ];
    return [
      new Paragraph({
        keepNext: true,
        spacing: { before: 120, after: 70 },
        children: [new TextRun({
          text: `${group.label} (${group.accounts.length})`,
          bold: true,
          color: DARK_GREEN,
          size: 22,
          font: BODY_FONT
        })]
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        columnWidths,
        rows: tableRows
      })
    ];
  });
  const document = new Document({
    creator: "ComLab Facilities Management System",
    title: "ComLab User Directory Export",
    description: "Selected user account information",
    features: { updateFields: true },
    styles: {
      default: {
        document: { run: { font: BODY_FONT, size: 20, color: BODY_TEXT } },
        paragraph: { spacing: { after: 0 } }
      }
    },
    sections: [{
      properties: {
        page: {
          size: { width: pageWidth, height: pageHeight },
          margin: { top: 900, right: 720, bottom: 900, left: 720, footer: 420 }
        }
      },
      footers: { default: footer },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 0, after: 45 },
          children: [new TextRun({
            text: "COMLAB FACILITIES MANAGEMENT",
            bold: true,
            color: GREEN,
            size: 18,
            font: BODY_FONT
          })]
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 0, after: 70 },
          children: [new TextRun({
            text: "USER DIRECTORY EXPORT",
            bold: true,
            color: DARK_GREEN,
            size: 30,
            font: BODY_FONT
          })]
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 0, after: 180 },
          children: [new TextRun({
            text: `${users.length.toLocaleString()} account${users.length === 1 ? "" : "s"}  ·  Generated ${generatedLabel}`,
            color: MUTED_TEXT,
            size: 17,
            font: BODY_FONT
          })]
        }),
        ...groupChildren
      ]
    }]
  });
  return Packer.toBuffer(document);
}
