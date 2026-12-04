import { Op, QueryTypes, Transaction } from 'sequelize';
import SemesterCheck from '../models/semesterCheckModel.js';
import SemesterCheckLab from '../models/semesterCheckLabModel.js';
import SemesterCheckItem from '../models/semesterCheckItemModel.js';
import { Equipment } from '../models/equipmentModel.js';
import { sequelize } from '../models/db.js';
import { canManageRecord, getUserCampusFromSession } from './campusAuthController.js';
import {
    getSemesterCycleStatus,
    isValidSemesterDate,
    selectSpotCheckSample,
    semesterDateRangesOverlap,
    validateSemesterDateRange
} from '../utils/semesterCheckRules.js';

const RESULT_VALUES = new Set(['found', 'missing', 'damaged', 'misplaced']);
const CONDITION_VALUES = new Set(['excellent', 'good', 'fair', 'poor', 'broken']);
const SEMESTER_VALUES = new Set(['1st', '2nd', 'summer']);
const FREQUENCY_VALUES = new Set(['once', 'twice']);

function getCampusVariants(campus) {
    const trimmed = String(campus || '').trim();
    const name = trimmed.replace(/\s*Campus\s*$/i, '').trim();
    return [...new Set([trimmed, name, `${name} Campus`].filter(Boolean))];
}

async function getAuthorizedCampus(req, requestedCampus) {
    const sessionCampus = await getUserCampusFromSession(req);
    const isAdmin = ['admin', 'administrator'].includes(String(req.session?.userRole || '').toLowerCase());
    if (!isAdmin && sessionCampus && requestedCampus && !canManageRecord(sessionCampus, requestedCampus, req.session?.userRole)) {
        const error = new Error('You can only manage semester checks for your assigned campus.');
        error.status = 403;
        throw error;
    }
    const campus = isAdmin
        ? String(requestedCampus || sessionCampus || '').trim()
        : sessionCampus;
    if (!campus) {
        const error = new Error('Your account has no assigned campus.');
        error.status = 403;
        throw error;
    }
    return campus;
}

function serializeLabProgress(lab, items) {
    const labItems = items.filter(item => Number(item.semesterCheckLabId) === Number(lab.id));
    const savedCount = labItems.filter(item => Boolean(item.result)).length;
    const resultCounts = Object.fromEntries([...RESULT_VALUES].map(result => [
        result,
        labItems.filter(item => item.result === result).length
    ]));
    const status = savedCount === labItems.length
        ? 'completed'
        : savedCount > 0
            ? 'in_progress'
            : 'not_started';
    return {
        ...lab.toJSON(),
        status,
        savedCount,
        remainingCount: labItems.length - savedCount,
        resultCounts
    };
}

async function getCheckSummary(check) {
    const [labs, items] = await Promise.all([
        SemesterCheckLab.findAll({ where: { semesterCheckId: check.id }, order: [['labName', 'ASC']] }),
        SemesterCheckItem.findAll({ where: { semesterCheckId: check.id } })
    ]);
    const labProgress = labs.map(lab => serializeLabProgress(lab, items));
    const savedCount = items.filter(item => Boolean(item.result)).length;
    return {
        ...check.toJSON(),
        status: getSemesterCycleStatus(check),
        labs: labProgress,
        totalLabs: labs.length,
        completedLabs: labProgress.filter(lab => lab.status === 'completed').length,
        totalItems: items.length,
        savedItems: savedCount,
        remainingItems: items.length - savedCount,
        issuesFound: items.filter(item => ['missing', 'damaged', 'misplaced'].includes(item.result)).length
    };
}

export async function listSemesterCheckLabs(req, res) {
    try {
        const campus = await getAuthorizedCampus(req, req.query.campusId);
        const equipment = await Equipment.findAll({
            where: { campus: { [Op.in]: getCampusVariants(campus) } },
            attributes: ['computerLabId', 'laboratoryRoom']
        });
        const labIds = [...new Set(equipment.map(item => Number(item.computerLabId)).filter(Boolean))];
        const registeredLabs = labIds.length
            ? await sequelize.query(
                'SELECT id, name, roomNumber FROM computer_labs WHERE id IN (:labIds)',
                { replacements: { labIds }, type: QueryTypes.SELECT }
            )
            : [];
        const registeredById = new Map(registeredLabs.map(lab => [String(lab.id), lab]));
        const grouped = new Map();
        equipment.forEach(item => {
            const room = String(item.laboratoryRoom || '').trim();
            if (!item.computerLabId && !room) return;
            const key = item.computerLabId ? `lab:${item.computerLabId}` : `room:${room.toLowerCase()}`;
            const current = grouped.get(key) || {
                key,
                name: item.computerLabId
                    ? registeredById.get(String(item.computerLabId))?.name || room || `Laboratory ${item.computerLabId}`
                    : room,
                roomNumber: item.computerLabId ? registeredById.get(String(item.computerLabId))?.roomNumber || null : null,
                equipmentCount: 0
            };
            current.equipmentCount += 1;
            grouped.set(key, current);
        });
        return res.json({ success: true, labs: [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name)) });
    } catch (error) {
        console.error('Unable to load semester check laboratories:', error);
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Unable to load laboratories.' });
    }
}

export async function listSemesterChecks(req, res) {
    try {
        const campus = await getAuthorizedCampus(req, req.query.campusId);
        const checks = await SemesterCheck.findAll({
            where: { campusId: { [Op.in]: getCampusVariants(campus) } },
            order: [['startDate', 'DESC'], ['createdAt', 'DESC']]
        });
        const summaries = await Promise.all(checks.map(getCheckSummary));
        return res.json({ success: true, checks: summaries });
    } catch (error) {
        console.error('Unable to list semester checks:', error);
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Unable to load semester checks.' });
    }
}

export async function getSemesterCheck(req, res) {
    try {
        const check = await SemesterCheck.findByPk(req.params.id);
        if (!check) return res.status(404).json({ success: false, message: 'Semester check not found.' });
        const campus = await getAuthorizedCampus(req, check.campusId);
        if (!canManageRecord(campus, check.campusId, req.session?.userRole)) {
            return res.status(403).json({ success: false, message: 'You cannot view this semester check.' });
        }
        const summary = await getCheckSummary(check);
        const items = await SemesterCheckItem.findAll({
            where: { semesterCheckId: check.id },
            order: [['equipmentName', 'ASC']]
        });
        return res.json({ success: true, check: { ...summary, items } });
    } catch (error) {
        console.error('Unable to load semester check:', error);
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Unable to load semester check.' });
    }
}

export async function createSemesterCheck(req, res) {
    let transaction;
    try {
        transaction = await sequelize.transaction({
            isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE
        });
        const body = req.body || {};
        const campus = await getAuthorizedCampus(req, body.campusId);
        const { academicYear, semester, startDate, endDate, checkingType = 'full_inventory', frequency = 'once', labs = [] } = body;

        if (!/^\d{4}-\d{4}$/.test(String(academicYear || ''))) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Select a valid academic year.' });
        }
        const [academicYearStart, academicYearEnd] = academicYear.split('-').map(Number);
        if (academicYearEnd !== academicYearStart + 1) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Academic year must contain two consecutive calendar years.' });
        }
        if (!SEMESTER_VALUES.has(semester)) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Select a valid semester.' });
        }
        const dateRange = validateSemesterDateRange(startDate, endDate);
        if (!dateRange.valid) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: dateRange.message });
        }
        if (!['full_inventory', 'spot_check'].includes(checkingType) || !FREQUENCY_VALUES.has(frequency)) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Select a valid checking type and frequency.' });
        }
        if (!Array.isArray(labs) || labs.length === 0) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Select at least one laboratory.' });
        }

        const campusVariants = getCampusVariants(campus);
        const existingTerm = await SemesterCheck.findOne({
            where: {
                campusId: { [Op.in]: campusVariants },
                academicYear,
                semester
            },
            transaction,
            lock: transaction.LOCK.UPDATE
        });
        if (existingTerm) {
            await transaction.rollback();
            return res.status(409).json({
                success: false,
                existingCheckId: existingTerm.id,
                message: 'A check cycle already exists for this semester. Open the existing cycle from history.'
            });
        }

        const existingCycles = await SemesterCheck.findAll({
            where: { campusId: { [Op.in]: campusVariants } },
            attributes: ['id', 'academicYear', 'semester', 'startDate', 'endDate'],
            transaction,
            lock: transaction.LOCK.UPDATE
        });
        const overlap = existingCycles.find(cycle => semesterDateRangesOverlap(cycle, startDate, endDate));
        if (overlap) {
            await transaction.rollback();
            return res.status(409).json({
                success: false,
                existingCheckId: overlap.id,
                message: `These dates overlap the ${overlap.academicYear} ${overlap.semester} semester check.`
            });
        }

        const uniqueLabKeys = [...new Set(labs.map(lab => String(lab?.key || '').trim()).filter(Boolean))];
        if (uniqueLabKeys.length !== labs.length || labs.some(lab => !/^(lab|room):.+$/i.test(String(lab?.key || '').trim()))) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Remove duplicate or invalid laboratories.' });
        }
        const invalidTargetDate = labs.find(lab => lab.targetDate && (
            !isValidSemesterDate(lab.targetDate) || lab.targetDate < startDate || lab.targetDate > endDate
        ));
        if (invalidTargetDate) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: `The target date for ${invalidTargetDate.name || 'a laboratory'} must be within the semester dates.` });
        }

        const cycle = await SemesterCheck.create({
            checkCode: `SEM-${academicYear}-${semester.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`,
            campusId: campus,
            academicYear,
            semester,
            startDate,
            endDate,
            checkingType,
            frequency,
            scheduledDates: Array.isArray(body.scheduledDates) ? body.scheduledDates : [startDate, ...(frequency === 'twice' ? [endDate] : [])],
            notes: String(body.notes || '').trim() || null,
            status: getSemesterCycleStatus({ status: 'upcoming', startDate, endDate }),
            createdBy: req.session?.userId || req.user?.id,
            createdByName: req.session?.userName || req.user?.name || req.user?.email || null
        }, { transaction });

        const allEquipment = await Equipment.findAll({
            where: { campus: { [Op.in]: campusVariants } },
            attributes: ['id', 'equipmentId', 'name', 'category', 'serialNumber', 'setId', 'laboratoryRoom', 'computerLabId'],
            transaction
        });
        const selectedLabs = labs.map(lab => {
            const key = String(lab.key);
            const rawValue = key.slice(key.indexOf(':') + 1);
            const labEquipment = allEquipment.filter(item => {
                if (key.startsWith('lab:')) {
                    return String(item.computerLabId || '') === rawValue;
                }
                return String(item.laboratoryRoom || '').trim().toLowerCase() === rawValue.toLowerCase();
            });
            const equipment = checkingType === 'spot_check'
                ? selectSpotCheckSample(labEquipment)
                : labEquipment;
            return { lab, key, equipment };
        });
        const noEquipmentLab = selectedLabs.find(entry => entry.equipment.length === 0);
        if (noEquipmentLab) {
            await transaction.rollback();
            return res.status(400).json({
                success: false,
                message: `${noEquipmentLab.lab.name || 'A selected laboratory'} has no equipment in the current inventory.`
            });
        }

        for (const { lab, key, equipment } of selectedLabs) {
            const checkLab = await SemesterCheckLab.create({
                semesterCheckId: cycle.id,
                labKey: key,
                labName: String(lab.name || '').trim().slice(0, 150),
                roomNumber: String(lab.roomNumber || '').trim().slice(0, 80) || null,
                equipmentExpected: equipment.length,
                targetDate: lab.targetDate && isValidSemesterDate(lab.targetDate) ? lab.targetDate : null,
                status: 'not_started'
            }, { transaction });
            await SemesterCheckItem.bulkCreate(equipment.map(item => ({
                semesterCheckId: cycle.id,
                semesterCheckLabId: checkLab.id,
                equipmentId: item.id,
                equipmentCode: item.equipmentId,
                equipmentName: item.name,
                category: item.category,
                serialNumber: item.serialNumber,
                setId: item.setId,
                expectedLocation: item.laboratoryRoom
            })), { transaction });
        }

        await transaction.commit();
        const created = await SemesterCheck.findByPk(cycle.id);
        return res.status(201).json({ success: true, message: 'Semester equipment check created.', check: await getCheckSummary(created) });
    } catch (error) {
        if (transaction && !transaction.finished) await transaction.rollback();
        console.error('Unable to create semester check:', error);
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ success: false, message: 'A check cycle already exists for this semester.' });
        }
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Unable to create semester check.' });
    }
}

export async function saveSemesterCheckItem(req, res) {
    try {
        const check = await SemesterCheck.findByPk(req.params.id);
        if (!check) return res.status(404).json({ success: false, message: 'Semester check not found.' });
        const campus = await getAuthorizedCampus(req, check.campusId);
        if (!canManageRecord(campus, check.campusId, req.session?.userRole)) {
            return res.status(403).json({ success: false, message: 'You cannot update this semester check.' });
        }
        if (check.status === 'completed') {
            return res.status(409).json({ success: false, message: 'Completed semester checks are read-only.' });
        }

        const { result, conditionAfter } = req.body || {};
        if (!RESULT_VALUES.has(result)) {
            return res.status(400).json({ success: false, message: 'Choose Found, Missing, Damaged, or Misplaced.' });
        }
        if (conditionAfter && !CONDITION_VALUES.has(conditionAfter)) {
            return res.status(400).json({ success: false, message: 'Choose a valid equipment condition.' });
        }

        const item = await SemesterCheckItem.findOne({
            where: { id: req.params.itemId, semesterCheckId: check.id }
        });
        if (!item) return res.status(404).json({ success: false, message: 'Equipment item was not found in this check.' });
        await item.update({
            result,
            conditionAfter: conditionAfter || null,
            checkedBy: req.session?.userId || req.user?.id,
            checkedAt: new Date()
        });

        const labItems = await SemesterCheckItem.findAll({
            where: { semesterCheckLabId: item.semesterCheckLabId }
        });
        const completed = labItems.every(labItem => Boolean(labItem.result));
        await SemesterCheckLab.update({
            status: completed ? 'completed' : 'in_progress',
            completedAt: completed ? new Date() : null
        }, { where: { id: item.semesterCheckLabId } });

        return res.json({ success: true, message: 'Equipment result saved.', item });
    } catch (error) {
        console.error('Unable to save semester check item:', error);
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Unable to save equipment result.' });
    }
}

export async function completeSemesterCheck(req, res) {
    try {
        const check = await SemesterCheck.findByPk(req.params.id);
        if (!check) return res.status(404).json({ success: false, message: 'Semester check not found.' });
        const campus = await getAuthorizedCampus(req, check.campusId);
        if (!canManageRecord(campus, check.campusId, req.session?.userRole)) {
            return res.status(403).json({ success: false, message: 'You cannot complete this semester check.' });
        }
        if (check.status === 'completed') {
            return res.status(409).json({ success: false, message: 'This semester check is already completed.' });
        }
        const remaining = await SemesterCheckItem.count({
            where: { semesterCheckId: check.id, result: { [Op.is]: null } }
        });
        if (remaining > 0) {
            return res.status(400).json({ success: false, message: `${remaining} equipment item(s) still need a saved result.` });
        }
        await check.update({ status: 'completed' });
        const summary = await getCheckSummary(check);
        return res.json({ success: true, message: 'Semester equipment check completed.', check: summary });
    } catch (error) {
        console.error('Unable to complete semester check:', error);
        return res.status(error.status || 500).json({ success: false, message: error.message || 'Unable to complete semester check.' });
    }
}
