import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

class MockElement {
  constructor() {
    this.dataset = {};
    this.hidden = false;
    this.listeners = {};
    this.textContent = "";
    this.innerHTML = "";
  }

  addEventListener(type, handler) {
    this.listeners[type] = handler;
  }

  querySelector(selector) {
    if (selector === ".borrow-request-scroll") return { scrollTo() {} };
    if (selector === '[data-borrow-request-count="mine"]') return this.mineCount;
    if (selector === '[data-borrow-request-count="students"]') return this.studentCount;
    return null;
  }

  showModal() {
    this.open = true;
  }

  close() {
    this.open = false;
  }

  setAttribute() {}
}

const renderRequests = async (records) => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement());
      return elements.get(id);
    }
  };
  const requestSelect = document.getElementById("facultyBorrowRequestSelect");
  requestSelect.mineCount = new MockElement();
  requestSelect.studentCount = new MockElement();
  const target = document.getElementById("borrowRequestsState");
  const sandbox = {
    document,
    window: { __CURRENT_USER__: { role: "faculty" } },
    fetch: async () => ({ ok: true, json: async () => records }),
    console
  };

  vm.runInNewContext(
    await readFile(new URL("../public/js/faculty-borrow-requests.js", import.meta.url), "utf8"),
    sandbox
  );
  await new Promise((resolve) => setImmediate(resolve));
  target.elements = elements;
  return target;
};

const makeRequests = (count) => Array.from({ length: count }, (_, index) => ({
  id: index + 1,
  equipmentName: `Equipment ${index + 1}`,
  isMyRequest: true,
  status: "returned"
}));

test("borrow requests render ten rows with numeric pagination and advance to the selected page", async () => {
  const target = await renderRequests(makeRequests(25));

  assert.match(target.innerHTML, /Showing 1–10 of 25 requests/);
  assert.equal((target.innerHTML.match(/<td data-label=/g) || []).length, 60);
  assert.doesNotMatch(target.innerHTML, /<th scope="col">Reason<\/th>/);
  assert.match(target.innerHTML, /aria-label="Go to page 2"/);

  await target.listeners.click({
    target: {
      closest(selector) {
        return selector === "[data-page]" ? { dataset: { page: "2" } } : null;
      }
    }
  });

  assert.match(target.innerHTML, /Showing 11–20 of 25 requests/);
  assert.match(target.innerHTML, /Equipment 11/);
  assert.match(target.innerHTML, /Equipment 20/);
  assert.doesNotMatch(target.innerHTML, /Equipment 21/);
});

test("borrow request pagination controls are disabled when fewer than ten requests exist", async () => {
  const target = await renderRequests(makeRequests(5));

  assert.match(target.innerHTML, /Showing 1–5 of 5 requests/);
  assert.equal((target.innerHTML.match(/<td data-label=/g) || []).length, 30);
  assert.equal((target.innerHTML.match(/<button[^>]*data-page="[^"]+"[^>]*disabled/g) || []).length, 3);
  assert.match(target.innerHTML, /data-page="1"[^>]*aria-current="page"/);
});

test("borrow request view modal shows reason and accountability details outside the table row", async () => {
  const [request] = makeRequests(1);
  request.borrowerName = "Glenda P. Binay";
  request.currentAccountableFacultyName = "Glenda Binay";
  request.takenOverFrom = "Christian Cabrera";
  request.purpose = "<script>Project work</script>";
  const target = await renderRequests([request]);

  assert.match(target.innerHTML, /data-view-borrow-request="1"/);
  assert.doesNotMatch(target.innerHTML, /Accountable:|Christian Cabrera/);

  await target.listeners.click({
    target: {
      closest(selector) {
        return selector === "[data-view-borrow-request]"
          ? { dataset: { viewBorrowRequest: "1" } }
          : null;
      }
    }
  });

  const dialog = target.elements.get("borrowRequestDetailsDialog");
  const content = target.elements.get("borrowRequestDetailsContent");
  assert.equal(dialog.open, true);
  assert.match(content.innerHTML, /Accountable/);
  assert.match(content.innerHTML, /Glenda P\. Binay took over this item from Christian Cabrera/);
  assert.match(content.innerHTML, /&lt;script&gt;Project work&lt;\/script&gt;/);
  assert.doesNotMatch(content.innerHTML, /<script>/);
});

test("student request table keeps the request reason in the details modal, not as a column", async () => {
  const [request] = makeRequests(1);
  request.isMyRequest = false;
  request.requesterRole = "student";
  request.canApprove = true;
  request.status = "pending";
  request.purpose = "Science project";
  const target = await renderRequests([request]);
  const requestSelect = target.elements.get("facultyBorrowRequestSelect");
  requestSelect.value = "students";
  requestSelect.listeners.change();

  assert.doesNotMatch(target.innerHTML, /<th scope="col">Reason<\/th>/);
  assert.doesNotMatch(target.innerHTML, /data-label="Reason"/);
  await target.listeners.click({
    target: {
      closest(selector) {
        return selector === "[data-view-borrow-request]"
          ? { dataset: { viewBorrowRequest: "1" } }
          : null;
      }
    }
  });
  assert.match(target.elements.get("borrowRequestDetailsContent").innerHTML, /Science project/);
});

test("laboratory column uses the equipment room and never substitutes the campus", async () => {
  const [request] = makeRequests(1);
  request.campus = "Bongabong Campus";
  request.laboratoryRoom = "COMLAB 1";
  const target = await renderRequests([request]);
  const laboratoryCell = target.innerHTML.match(/<td data-label="Laboratory">([\s\S]*?)<\/td>/)?.[1];

  assert.equal(laboratoryCell, "COMLAB 1");
  assert.doesNotMatch(laboratoryCell, /Bongabong Campus/);

  delete request.laboratoryRoom;
  const missingLabTarget = await renderRequests([request]);
  const missingLaboratoryCell = missingLabTarget.innerHTML.match(/<td data-label="Laboratory">([\s\S]*?)<\/td>/)?.[1];
  assert.equal(missingLaboratoryCell, "—");
});
