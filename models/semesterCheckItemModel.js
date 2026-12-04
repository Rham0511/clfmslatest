import { DataTypes } from 'sequelize';
import { sequelize } from './db.js';

const SemesterCheckItem = sequelize.define('SemesterCheckItem', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    semesterCheckId: { type: DataTypes.INTEGER, allowNull: false },
    semesterCheckLabId: { type: DataTypes.INTEGER, allowNull: false },
    equipmentId: { type: DataTypes.INTEGER, allowNull: false },
    equipmentCode: { type: DataTypes.STRING(100), allowNull: true },
    equipmentName: { type: DataTypes.STRING(255), allowNull: false },
    category: { type: DataTypes.STRING(120), allowNull: true },
    serialNumber: { type: DataTypes.STRING(100), allowNull: true },
    setId: { type: DataTypes.STRING(50), allowNull: true },
    expectedLocation: { type: DataTypes.STRING(255), allowNull: true },
    result: { type: DataTypes.STRING(20), allowNull: true },
    conditionAfter: { type: DataTypes.STRING(20), allowNull: true },
    checkedBy: { type: DataTypes.INTEGER, allowNull: true },
    checkedAt: { type: DataTypes.DATE, allowNull: true }
}, {
    tableName: 'semester_check_items',
    timestamps: true,
    indexes: [
        { unique: true, fields: ['semesterCheckId', 'equipmentId'], name: 'semester_check_equipment_unique' },
        { fields: ['semesterCheckLabId', 'result'], name: 'semester_check_item_lab_result' }
    ]
});

export default SemesterCheckItem;
