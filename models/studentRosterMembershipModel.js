import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";

export const StudentRosterMembership = sequelize.define("StudentRosterMembership", {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  rosterKey: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  rosterLabel: {
    type: DataTypes.STRING(100),
    allowNull: false
  },
  userId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: { model: "users", key: "id" },
    onDelete: "CASCADE",
    onUpdate: "CASCADE"
  },
  program: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  year: {
    type: DataTypes.STRING(100),
    allowNull: true
  },
  section: {
    type: DataTypes.STRING(100),
    allowNull: true
  }
}, {
  tableName: "student_roster_memberships",
  timestamps: true,
  indexes: [
    { unique: true, fields: ["rosterKey", "userId"] },
    { fields: ["userId"] }
  ]
});

export async function ensureStudentRosterMembershipTable() {
  await StudentRosterMembership.sync({ alter: false, logging: false });
  return true;
}

export { sequelize };
