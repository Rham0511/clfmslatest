export function isValidSemesterDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateSemesterDateRange(startDate, endDate) {
    if (!isValidSemesterDate(startDate) || !isValidSemesterDate(endDate)) {
        return { valid: false, message: 'Enter valid semester start and end dates.' };
    }
    if (endDate <= startDate) {
        return { valid: false, message: 'End date must be after the start date.' };
    }
    return { valid: true, message: '' };
}

export function semesterDateRangesOverlap(first, startDate, endDate) {
    return first.startDate <= endDate && first.endDate >= startDate;
}

export function selectSpotCheckSample(items, random = Math.random) {
    const sample = [...items];
    for (let index = sample.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(random() * (index + 1));
        [sample[index], sample[swapIndex]] = [sample[swapIndex], sample[index]];
    }
    return sample.slice(0, Math.min(sample.length, Math.max(1, Math.ceil(sample.length * 0.1))));
}

export function getSemesterCycleStatus(check, now = new Date()) {
    if (check.status === 'completed') return 'completed';
    const today = now.toISOString().slice(0, 10);
    if (today < check.startDate) return 'upcoming';
    if (today > check.endDate) return 'overdue';
    return 'ongoing';
}
