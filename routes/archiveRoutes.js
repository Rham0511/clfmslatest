import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { User } from "../models/userModel.js";
import {
  archiveRecord,
  deleteArchivedRecord,
  getArchivedRecordsRevision,
  listArchivedRecords,
  restoreArchivedRecordPayload,
  restoreArchivedRecordsPayload,
  restoreArchivedRecords,
  restoreArchivedRecord
} from "../controllers/archiveController.js";

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const adminRoles = new Set(["admin", "administrator", "superadmin", "centraladmin", "systemadmin"]);

async function requireAdminPage(req, res, next) {
  if (!req.session?.userId) return res.redirect("/login");

  try {
    const user = await User.findByPk(req.session.userId, {
      attributes: ["name", "email", "role", "campus", "photo"]
    });
    const role = String(user?.role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (!user || !adminRoles.has(role)) {
      return res.status(403).send("Forbidden: administrator access required.");
    }
    req.archivePageUser = user;
    return next();
  } catch (error) {
    console.error("Failed to authorize archived records page:", error);
    return res.status(500).send("Unable to authorize archived records page.");
  }
}

router.get("/archived-records", requireAdminPage, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const user = req.archivePageUser;
    const currentUser = {
      name: user.name || "Administrator",
      email: user.email || "",
      role: user.role || "admin",
      campus: user.campus || "",
      photo: user.photo || null
    };
    const html = await fs.promises.readFile(path.join(__dirname, "../views/admin/archived-records.html"), "utf8");
    const safeUserJson = JSON.stringify(currentUser).replaceAll("<", "\\u003c");
    res.type("html").send(html.replaceAll("__CURRENT_USER_JSON__", safeUserJson));
  } catch (error) {
    console.error("Failed to render archived records page:", error);
    res.status(500).send("Failed to load archived records page.");
  }
});
router.get("/api/archived-records/revision", getArchivedRecordsRevision);
router.get("/api/archived-records", listArchivedRecords);
router.delete("/api/archive/:archiveId", deleteArchivedRecord);
router.post("/api/archive/restore", restoreArchivedRecordPayload);
router.post("/api/archive/restore-selected", restoreArchivedRecordsPayload);
router.post("/api/archived-records/restore", restoreArchivedRecordPayload);
router.post("/api/archived-records/restore-selected", restoreArchivedRecordsPayload);
router.post("/api/archived-records/restore-by-id", restoreArchivedRecords);
router.post("/api/archived-records/:archiveId/restore", restoreArchivedRecord);
router.post("/api/archive/:archiveId/restore", restoreArchivedRecord);
router.post("/api/archive/computer-lab/:id", archiveRecord);
router.post(
  "/api/archive/:entityType(equipment|equipment-category|pc-set|laboratory-schedule|computer-lab|maintenance-report|technician-report|borrow-record|borrow-request|faculty-account|equipment-audit-log)/:entityId",
  archiveRecord
);

export default router;
