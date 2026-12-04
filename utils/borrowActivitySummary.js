const transferredHandoffRecipientPattern = /^Transferred to (.+?)\s+via (?:equipment\s+)?QR handoff\b/i;

export function getTransferredBorrowerName(remarks) {
  return String(remarks || '').match(transferredHandoffRecipientPattern)?.[1] || null;
}

export function isTransferredBorrowRecord(record) {
  return String(record?.status || '').trim().toLowerCase() === 'returned' &&
    Boolean(getTransferredBorrowerName(record?.remarks));
}

export function countTransferredBorrowRecords(records) {
  return records.filter(isTransferredBorrowRecord).length;
}
