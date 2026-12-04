import { DataTypes } from 'sequelize';
import { sequelize } from './db.js';

const SemesterCheck = sequelize.define('SemesterCheck', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    checkCode: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    campusId: { type: DataTypes.STRING(255), allowNull: false },
    academicYear: { type: DataTypes.STRING(20), allowNull: false },
    semester: { type: DataTypes.STRING(20), allowNull: false },
    startDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: false },
    checkingType: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'full_inventory' },
    frequency: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'once' },
    scheduledDates: { type: DataTypes.JSON, allowNull: true },
    notes: { type: DataTypes.TEXT, allowNull: true },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'upcoming' },
    createdBy: { type: DataTypes.INTEGER, allowNull: false },
    createdByName: { type: DataTypes.STRING(255), allowNull: true }
}, {
    tableName: 'semester_checks',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['campusId', 'academicYear', 'semester'], name: 'semester_check_term_unique' },
        { fields: ['campusId', 'startDate', 'endDate'], name: 'semester_check_campus_dates' }
    ]
});

export default SemesterCheck;
