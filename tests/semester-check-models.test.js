import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import SemesterCheck from '../models/semesterCheckModel.js';
import SemesterCheckLab from '../models/semesterCheckLabModel.js';
import SemesterCheckItem from '../models/semesterCheckItemModel.js';

const semesterCheckMigration = await readFile(
    new URL('../migrations/044_semester_equipment_checks.sql', import.meta.url),
    'utf8'
);

test('semester check models define cycle, laboratory, and generated item tables', () => {
    assert.equal(SemesterCheck.getTableName(), 'semester_checks');
    assert.equal(SemesterCheckLab.getTableName(), 'semester_check_labs');
    assert.equal(SemesterCheckItem.getTableName(), 'semester_check_items');
    assert.ok(SemesterCheck.options.indexes.some(index =>
        index.unique && index.fields.join(',') === 'campusId,academicYear,semester'
    ));
    assert.ok(SemesterCheckLab.options.indexes.some(index =>
        index.unique && index.fields.join(',') === 'semesterCheckId,labKey'
    ));
});

test('semester check SQL migration contains every model column and required indexes', () => {
    for (const model of [SemesterCheck, SemesterCheckLab, SemesterCheckItem]) {
        const tableName = model.getTableName();
        const tableSql = semesterCheckMigration.match(
            new RegExp(`CREATE TABLE IF NOT EXISTS \`${tableName}\` \\(([\\s\\S]*?)\\) ENGINE=InnoDB`)
        )?.[1];
        assert.ok(tableSql, `migration should create ${tableName}`);
        for (const attributeName of Object.keys(model.rawAttributes)) {
            assert.match(tableSql, new RegExp(`\`${attributeName}\`\\s+`), `${tableName}.${attributeName} should exist`);
        }
    }
    assert.match(semesterCheckMigration, /UNIQUE KEY `semester_check_term_unique`/);
    assert.match(semesterCheckMigration, /UNIQUE KEY `semester_check_lab_unique`/);
    assert.match(semesterCheckMigration, /UNIQUE KEY `semester_check_equipment_unique`/);
});

test('generated inventory items remain incomplete until a result is saved', () => {
    assert.equal(SemesterCheckItem.rawAttributes.result.allowNull, true);
    assert.equal(SemesterCheckItem.rawAttributes.semesterCheckId.allowNull, false);
    assert.equal(SemesterCheckItem.rawAttributes.semesterCheckLabId.allowNull, false);
    assert.equal(SemesterCheckItem.rawAttributes.equipmentId.allowNull, false);
});
