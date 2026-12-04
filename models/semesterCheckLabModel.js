import { DataTypes } from 'sequelize';
import { sequelize } from './db.js';

const SemesterCheckLab = sequelize.define('SemesterCheckLab', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    semesterCheckId: { type: DataTypes.INTEGER, allowNull: false },
    labKey: { type: DataTypes.STRING(120), allowNull: false },
    labName: { type: DataTypes.STRING(150), allowNull: false },
    roomNumber: { type: DataTypes.STRING(80), allowNull: true },
    equipmentExpected: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'not_started' },
    targetDate: { type: DataTypes.DATEONLY, allowNull: true },
    completedAt: { type: DataTypes.DATE, allowNull: true }
}, {
    tableName: 'semester_check_labs',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['semesterCheckId', 'labKey'], name: 'semester_check_lab_unique' },
        { fields: ['semesterCheckId', 'status'], name: 'semester_check_lab_status' }
    ]
});

export default SemesterCheckLab;
