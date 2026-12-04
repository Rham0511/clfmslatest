import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

class MockElement {
  constructor(id) {
    this.id = id;
    this.value = "";
    this.textContent = "";
    this.innerHTML = "";
    this.hidden = false;
    this.dataset = {};
    this.listeners = {};
  }

  addEventListener(type, handler) {
    (this.listeners[type] ||= []).push(handler);
  }

  querySelector(selector) {
    return selector === 'input[name="format"]:checked' ? { value: "xlsx" } : null;
  }

  querySelectorAll(selector) {
    if (selector === 'input[name="fields"]:checked') {
      return [{ value: "name" }];
    }
    return [];
  }

  setAttribute() {}

  get options() {
    return [...this.innerHTML.matchAll(/<option value="([^"]*)">[\s\S]*?<\/option>/g)]
      .map(([, value]) => ({ value }));
  }
}

test("user export keeps its download URL alive while the browser starts downloading", async () => {
  const elements = new Map();
  const users = [{ id: 1, name: "Student One", role: "student", email: "student@example.com" }];
  const anchors = [];
  const scheduledCallbacks = [];
  const revokedUrls = [];
  const document = {
    body: { appendChild() {} },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    },
    createElement(tagName) {
      assert.equal(tagName, "a");
      const anchor = {
        click() { anchor.clicked = true; },
        remove() { anchor.removed = true; }
      };
      anchors.push(anchor);
      return anchor;
    }
  };
  const sandbox = {
    document,
    window: {
      __CURRENT_USER__: {},
      location: { origin: "http://localhost" },
      setTimeout(callback, delay) {
        scheduledCallbacks.push({ callback, delay });
      }
    },
    fetch: async (url) => url === "/api/users"
      ? {
          headers: { get: () => "application/json" },
          ok: true,
          json: async () => users
        }
      : { ok: true, blob: async () => ({ size: 10 }) },
    Intl,
    console,
    URL: {
      createObjectURL: () => "blob:user-export",
      revokeObjectURL: (url) => revokedUrls.push(url)
    },
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const exportDialog = elements.get("exportUsersDialog");
  exportDialog.close = () => { exportDialog.closed = true; };
  await elements.get("exportUsersForm").listeners.submit[0]({ preventDefault() {} });

  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].clicked, true);
  assert.equal(exportDialog.closed, true);
  assert.equal(revokedUrls.length, 0);
  assert.equal(scheduledCallbacks.length, 1);
  assert.equal(scheduledCallbacks[0].delay, 1500);

  scheduledCallbacks[0].callback();
  assert.deepEqual(revokedUrls, ["blob:user-export"]);
});
