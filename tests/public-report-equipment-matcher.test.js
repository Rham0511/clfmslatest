import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const matcherScript = fs.readFileSync(
  new URL('../public/js/report-equipment-matcher.js', import.meta.url),
  'utf8'
);

function loadMatcher() {
  const window = {};
  vm.runInNewContext(matcherScript, { window });
  return window.ComlabEquipmentMatcher;
}

test('matches equipment name and serial number as separate search terms', () => {
  const matcher = loadMatcher();
  const inventory = [
    { equipmentId: 'EQ-51', name: 'Mouse', serialNumber: 'MOU-SN-053' },
    { equipmentId: 'EQ-52', name: 'Mouse', serialNumber: 'MOU-SN-054' }
  ];

  const result = matcher.search(inventory, 'mouse 53');
  assert.deepEqual(result.exactMatches.map((item) => item.equipmentId), ['EQ-51']);
});

test('matches serial numbers despite zero padding and does not auto-select ambiguous item names', () => {
  const matcher = loadMatcher();
  const inventory = [
    { equipmentId: 'EQ-51', name: 'Mouse', serialNumber: 'MOU-SN-053' },
    { equipmentId: 'EQ-52', name: 'Mouse', serialNumber: 'MOU-SN-054' }
  ];

  const result = matcher.search(inventory, 'mouse 053');
  assert.deepEqual(result.exactMatches.map((item) => item.equipmentId), ['EQ-51']);
  const ambiguous = matcher.search(inventory, 'mouse');
  assert.equal(ambiguous.exactMatches.length, 2);
  assert.equal(ambiguous.uniqueMatch, null);
});

test('uses the reported ComLab to disambiguate duplicate item matches', () => {
  const matcher = loadMatcher();
  const inventory = [
    { equipmentId: 'EQ-51', name: 'Mouse', serialNumber: 'MOU-SN-053', laboratoryRoom: 'ComLab 1 — Room 201' },
    { equipmentId: 'EQ-52', name: 'Mouse', serialNumber: 'MOU-SN-054', laboratoryRoom: 'ComLab 2 — Room 202' }
  ];

  const result = matcher.search(inventory, 'mouse', 'ComLab 1 Room 201');
  assert.equal(result.uniqueMatch.equipmentId, 'EQ-51');
});
