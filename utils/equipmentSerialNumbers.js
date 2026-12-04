export const getNextEquipmentSerialSuggestion = (prefix, existingSerials) => {
  const serialPrefix = String(prefix || "").trim();
  if (!serialPrefix) throw new TypeError("A serial number prefix is required.");
  const escapedPrefix = serialPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const serialPattern = new RegExp(`^${escapedPrefix}(\\d+)$`, "i");
  const usedNumbers = new Set((Array.isArray(existingSerials) ? existingSerials : []).reduce((numbers, serial) => {
    const match = String(serial || "").match(serialPattern);
    if (match) numbers.push(Number(match[1]));
    return numbers;
  }, []));

  let nextNumber = 1;
  while (usedNumbers.has(nextNumber)) nextNumber += 1;

  return {
    prefix: serialPrefix,
    nextNumber,
    serialNumber: `${serialPrefix}${String(nextNumber).padStart(3, "0")}`
  };
};
