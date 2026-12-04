import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const draftScript = fs.readFileSync(
  path.join(__dirname, '../public/js/public-report-draft.js'),
  'utf8'
);

function loadDraft(draft) {
  const storage = new Map([['comlab-public-report-draft', JSON.stringify(draft)]]);
  const listeners = new Map();
  const dispatchedEvents = [];
  const elements = new Map();
  let insertedCard;

  function createElement(tagName) {
    const element = {
      tagName,
      className: '',
      textContent: '',
      value: '',
      removed: false,
      setAttribute() {},
      append() {},
      remove() {
        this.removed = true;
      },
      closest() {
        return { before(card) { insertedCard = card; } };
      },
      dispatchEvent() {}
    };
    return element;
  }

  const description = createElement('textarea');
  const category = createElement('select');
  const equipmentInput = createElement('input');
  elements.set('issueDescription', description);
  elements.set('issueCategory', category);
  elements.set('equipmentInput', equipmentInput);

  const window = {
    submitReport() {
      window.submissionCount += 1;
    },
    submissionCount: 0,
    addEventListener(name, listener) {
      listeners.set(name, listener);
    },
    dispatchEvent(event) {
      dispatchedEvents.push(event);
      listeners.get(event.type)?.(event);
    }
  };
  const document = {
    getElementById(id) {
      return elements.get(id) || null;
    },
    createElement
  };
  const localStorage = {
    getItem(key) {
      return storage.get(key) || null;
    },
    removeItem(key) {
      storage.delete(key);
    }
  };

  class CustomEvent extends Event {
    constructor(type, options = {}) {
      super(type);
      this.detail = options.detail;
    }
  }
  vm.runInNewContext(draftScript, { document, localStorage, window, Event, CustomEvent, console });

  return { category, description, elements, equipmentInput, insertedCard: () => insertedCard, listeners, storage, window, dispatchedEvents };
}

test('verified chat draft submits once and is cleared only after successful submission', () => {
  const { category, description, equipmentInput, insertedCard, listeners, storage, window, dispatchedEvents } = loadDraft({
    category: 'equipment',
    equipmentId: 'mouse 50',
    location: 'ComLab 1 Room 204',
    description: 'Mouse is not working'
  });

  assert.match(description.value, /Mouse is not working/);
  assert.equal(equipmentInput.value, 'mouse 50');
  assert.equal(dispatchedEvents[0].type, 'public-report-draft-equipment-search');
  assert.equal(dispatchedEvents[0].detail.query, 'mouse 50');
  assert.equal(category.value, 'Other');

  listeners.get('public-report-equipment-verified')();
  listeners.get('public-report-equipment-verified')();
  assert.equal(window.submissionCount, 1);
  assert.equal(storage.has('comlab-public-report-draft'), true);

  listeners.get('public-report-report-submitted')();
  assert.equal(storage.has('comlab-public-report-draft'), false);
  assert.equal(insertedCard().removed, true);
});

test('PC station chat draft waits for a station and scope confirmation', () => {
  const { listeners, window } = loadDraft({
    category: 'pc_station',
    equipmentId: 'PC-12',
    description: 'The station is not working'
  });

  assert.equal(listeners.has('public-report-equipment-verified'), false);
  listeners.get('public-report-pc-target-confirmed')();
  assert.equal(window.submissionCount, 1);
});
