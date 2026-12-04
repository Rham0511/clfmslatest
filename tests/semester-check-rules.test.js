import test from 'node:test';
import assert from 'node:assert/strict';
import {
    getSemesterCycleStatus,
    isValidSemesterDate,
    selectSpotCheckSample,
    semesterDateRangesOverlap,
    validateSemesterDateRange
} from '../utils/semesterCheckRules.js';

test('semester check dates reject invalid calendar dates and require end after start', () => {
    assert.equal(isValidSemesterDate('2026-02-28'), true);
    assert.equal(isValidSemesterDate('2026-02-31'), false);
    assert.deepEqual(validateSemesterDateRange('2026-08-01', '2026-12-31'), { valid: true, message: '' });
    assert.equal(validateSemesterDateRange('2026-08-01', '2026-08-01').valid, false);
});

test('spot check samples 10 percent of each lab with a minimum of one item', () => {
    const items = Array.from({ length: 21 }, (_, id) => ({ id }));
    const oneItemSample = selectSpotCheckSample(items.slice(0, 1), () => 0);
    const tenItemSample = selectSpotCheckSample(items.slice(0, 10), () => 0);
    const twentyOneItemSample = selectSpotCheckSample(items, () => 0);
    assert.equal(oneItemSample.length, 1);
    assert.equal(tenItemSample.length, 1);
    assert.equal(twentyOneItemSample.length, 3);
    assert.equal(new Set(twentyOneItemSample.map(item => item.id)).size, 3);
});

test('semester date ranges treat shared boundary dates as an overlap', () => {
    assert.equal(semesterDateRangesOverlap(
        { startDate: '2026-08-01', endDate: '2026-12-31' },
        '2027-01-01',
        '2027-05-31'
    ), false);
    assert.equal(semesterDateRangesOverlap(
        { startDate: '2026-08-01', endDate: '2026-12-31' },
        '2026-12-31',
        '2027-05-31'
    ), true);
});

test('semester cycle status reflects dates but keeps completed cycles completed', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    assert.equal(getSemesterCycleStatus({ startDate: '2027-01-01', endDate: '2027-05-31' }, now), 'upcoming');
    assert.equal(getSemesterCycleStatus({ startDate: '2026-08-01', endDate: '2026-12-31' }, now), 'ongoing');
    assert.equal(getSemesterCycleStatus({ startDate: '2026-01-01', endDate: '2026-05-31' }, now), 'overdue');
    assert.equal(getSemesterCycleStatus({ status: 'completed', startDate: '2026-01-01', endDate: '2026-05-31' }, now), 'completed');
});
