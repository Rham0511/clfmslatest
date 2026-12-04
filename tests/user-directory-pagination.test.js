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

  setAttribute() {}

  querySelectorAll(selector) {
    if (selector === "[data-edit-role-groups]") return this.editRoleFields || [];
    if (selector === "[data-create-role-groups]") return this.createRoleFields || [];
    if (selector === ".users-profile-photo") {
      this.profilePhotos = [...this.innerHTML.matchAll(/<img class="users-profile-photo" src="([^"]*)" alt="" loading="eager" decoding="async">/g)]
        .map(([, src]) => ({
          src,
          listeners: {},
          removed: false,
          addEventListener(type, handler) {
            this.listeners[type] = handler;
          },
          remove() {
            this.removed = true;
          }
        }));
      return this.profilePhotos;
    }
    return [];
  }

  reset() {}

  get options() {
    return [...this.innerHTML.matchAll(/<option value="([^"]*)">[\s\S]*?<\/option>/g)]
      .map(([, value]) => ({ value }));
  }

  dispatch(type, event = {}) {
    for (const handler of this.listeners[type] || []) handler(event);
  }
}

test("user directory paginates 20 accounts, prioritizes display-only accounts, and resets after search", async () => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };
  const users = Array.from({ length: 45 }, (_, index) => ({
    id: index + 1,
    name: `Account ${String(index + 1).padStart(2, "0")}`,
    role: "student",
    email: index % 11 === 0 ? `u${index}@students.clfms.invalid` : `u${index}@example.com`,
    email_verified: true
  }));
  const sandbox = {
    document,
    window: { __CURRENT_USER__: {}, location: { origin: "http://localhost" } },
    fetch: async () => ({
      headers: { get: () => "application/json" },
      ok: true,
      json: async () => users
    }),
    Intl,
    console,
    URL,
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const table = elements.get("usersTableBody");
  const pagination = elements.get("usersPagination");
  const getNames = () => [...table.innerHTML.matchAll(/class="users-name-text">([^<]*)<\/span>/g)]
    .map(([, name]) => name);

  assert.equal(getNames().length, 20);
  assert.deepEqual(getNames().slice(0, 5), ["Account 01", "Account 12", "Account 23", "Account 34", "Account 45"]);
  assert.match(elements.get("resultCount").textContent, /Showing 1–20 of 45 accounts/);

  pagination.dispatch("click", {
    target: { closest: () => ({ dataset: { page: "3" }, disabled: false }) }
  });
  assert.deepEqual(getNames(), ["Account 40", "Account 41", "Account 42", "Account 43", "Account 44"]);
  assert.match(elements.get("resultCount").textContent, /Showing 41–45 of 45 accounts/);

  const search = elements.get("userSearch");
  search.value = "Account 44";
  search.dispatch("input");
  assert.deepEqual(getNames(), ["Account 44"]);
  assert.equal(pagination.hidden, true);
  assert.match(elements.get("resultCount").textContent, /Showing 1–1 of 1 account/);
});

test("user directory shows profile icons when photos are missing and removes failed photos", async () => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };
  const users = [
    { id: 1, name: "Account with photo", role: "student", email: "one@example.com", photo: "/uploads/profiles/account-1.jpg" },
    { id: 2, name: "Account without photo", role: "student", email: "two@example.com", photo: null },
    { id: 3, name: "Account with broken photo", role: "student", email: "three@example.com", photo: "/uploads/profiles/missing.jpg" }
  ];
  const sandbox = {
    document,
    window: { __CURRENT_USER__: {}, location: { origin: "http://localhost" } },
    fetch: async () => ({
      headers: { get: () => "application/json" },
      ok: true,
      json: async () => users
    }),
    Intl,
    console,
    URL,
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const table = elements.get("usersTableBody");
  const rows = [...table.innerHTML.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) => row);
  assert.match(rows[0], /<img class="users-profile-photo" src="\/uploads\/profiles\/account-1\.jpg"/);
  assert.match(rows[0], /<i class="fa-solid fa-user"/);
  assert.doesNotMatch(rows[1], /users-profile-photo/);
  assert.match(rows[1], /<i class="fa-solid fa-user"/);
  assert.match(rows[2], /<i class="fa-solid fa-user"/);
  assert.equal(table.profilePhotos.length, 2);
  assert.equal(table.profilePhotos[0].removed, false);
  table.profilePhotos[1].listeners.error();
  assert.equal(table.profilePhotos[1].removed, true);
});

test("custom export filters accounts by role and refreshes the year and section choices", async () => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };
  const users = [
    { id: 1, name: "Student One", role: "student", year: "1st Year", section: "F1" },
    { id: 2, name: "Student Two", role: "student", year: "2nd Year", section: "F2" },
    { id: 3, name: "Faculty One", role: "faculty" },
    { id: 4, name: "Admin One", role: "admin" },
    { id: 5, name: "Other One", role: "observer" }
  ];
  const sandbox = {
    document,
    window: { __CURRENT_USER__: {}, location: { origin: "http://localhost" } },
    fetch: async () => ({
      headers: { get: () => "application/json" },
      ok: true,
      json: async () => users
    }),
    Intl,
    console,
    URL,
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const roleFilter = elements.get("exportRoleFilter");
  const exportForm = elements.get("exportUsersForm");
  const yearSectionField = elements.get("exportYearSectionField");
  const yearSectionFilter = elements.get("exportYearSectionFilter");

  roleFilter.value = "student";
  exportForm.dispatch("change", { target: roleFilter });
  assert.match(elements.get("exportPreviewSummary").textContent, /^2 accounts/);
  assert.equal(yearSectionField.hidden, false);
  assert.match(yearSectionFilter.innerHTML, /All students · 2 students/);
  assert.match(yearSectionFilter.innerHTML, /1st Year - F1 · 1 student/);

  roleFilter.value = "other";
  exportForm.dispatch("change", { target: roleFilter });
  assert.match(elements.get("exportPreviewSummary").textContent, /^1 account/);
  assert.equal(yearSectionField.hidden, true);
});

test("account status is a separate table column and filters replace the Other role tab", async () => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };
  const users = [
    { id: 1, name: "Verified Student", role: "student", email: "verified@example.com", email_verified: true },
    { id: 2, name: "Unverified Student", role: "student", email: "unverified@example.com", email_verified: false },
    { id: 3, name: "Display Only Student", role: "student", email: "display@students.clfms.invalid", email_verified: true }
  ];
  const sandbox = {
    document,
    window: { __CURRENT_USER__: {}, location: { origin: "http://localhost" } },
    fetch: async () => ({
      headers: { get: () => "application/json" },
      ok: true,
      json: async () => users
    }),
    Intl,
    console,
    URL,
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const table = elements.get("usersTableBody");
  const statusFilter = elements.get("accountStatusFilter");
  const roleTabs = elements.get("roleTabs");
  const emailCell = table.innerHTML.match(/<td class="users-email-cell">[\s\S]*?<\/td>/)?.[0] || "";
  assert.doesNotMatch(emailCell, /users-verify-badge/);
  assert.match(table.innerHTML, /<td><span class="users-verify-badge">Verified<\/span><\/td>/);
  assert.match(table.innerHTML, /<td><span class="users-verify-badge is-unverified"[^>]*>Display only<\/span><\/td>/);
  assert.doesNotMatch(roleTabs.innerHTML, /data-role="other"/);

  statusFilter.value = "unverified";
  statusFilter.dispatch("change");
  assert.match(elements.get("resultCount").textContent, /Showing 1–1 of 1 account/);
  assert.match(table.innerHTML, /Unverified Student/);
  assert.doesNotMatch(table.innerHTML, /Verified Student|Display Only Student/);
});

test("edit form removes legacy fields and fills categorical dropdowns from available accounts", async () => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };
  const users = [
    { id: 1, name: "Student One", email: "one@example.com", role: "student", college: "College A", program: "BS Information Technology", year: "1st Year", section: "F1", campus: "Campus A" },
    { id: 2, name: "Student Two", email: "two@example.com", role: "student", college: "College B", program: "BSIT", year: "2nd Year", section: "F2", campus: "Campus B" },
    { id: 3, name: "Student Three", email: "three@example.com", role: "student", college: "College B", program: "BSCS", year: "3rd Year", section: "F3", campus: "Campus B" }
  ];
  const sandbox = {
    document,
    window: { __CURRENT_USER__: { role: "central_admin" }, location: { origin: "http://localhost" } },
    fetch: async () => ({
      headers: { get: () => "application/json" },
      ok: true,
      json: async () => users
    }),
    Intl,
    console,
    URL,
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const makeControl = () => ({ value: "", innerHTML: "", disabled: false });
  const editForm = elements.get("editUserForm");
  const studentOnlyFields = Array.from({ length: 4 }, () => ({
    dataset: { editRoleGroups: "student" },
    hidden: false
  }));
  const collegeField = { dataset: { editRoleGroups: "student faculty" }, hidden: false };
  editForm.editRoleFields = [...studentOnlyFields, collegeField];
  editForm.elements = {
    name: makeControl(),
    email: makeControl(),
    role: { options: [{ value: "student" }, { value: "faculty" }, { value: "admin" }], value: "", disabled: false },
    student_number: makeControl(),
    college: makeControl(),
    program: makeControl(),
    year: makeControl(),
    section: makeControl(),
    campus: makeControl()
  };
  let dialogOpened = false;
  elements.get("editUserDialog").showModal = () => { dialogOpened = true; };
  elements.get("usersTableBody").dispatch("click", {
    target: { closest: () => ({ dataset: { editUser: "1" } }) }
  });

  assert.equal(dialogOpened, true);
  assert.equal(editForm.elements.program.value, "BSIT");
  assert.match(editForm.elements.program.innerHTML, /BSCS/);
  assert.doesNotMatch(editForm.elements.program.innerHTML, /BS Information Technology/);
  assert.equal(editForm.elements.college.value, "College A");
  assert.equal(editForm.elements.year.value, "1st Year");
  assert.equal(editForm.elements.section.value, "F1");
  assert.equal(editForm.elements.campus.value, "Campus A");
  assert.ok(studentOnlyFields.every((field) => !field.hidden));
  assert.equal(collegeField.hidden, false);

  editForm.dispatch("change", { target: { name: "role", value: "faculty" } });
  assert.ok(studentOnlyFields.every((field) => field.hidden));
  assert.equal(collegeField.hidden, false);
  editForm.dispatch("change", { target: { name: "role", value: "admin" } });
  assert.equal(collegeField.hidden, true);

  const markup = await readFile(new URL("../views/admin/admin-users.html", import.meta.url), "utf8");
  const editDialogMarkup = markup.split('id="editUserDialog"')[1].split("</dialog>")[0];
  assert.match(editDialogMarkup, /<select name="program">/);
  assert.doesNotMatch(editDialogMarkup, /name="card_no"|name="year_section"|Card number|Student Year \/ Section/);
});

test("create account action follows the selected role and shows matching required fields", async () => {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new MockElement(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    }
  };
  const sandbox = {
    document,
    window: { __CURRENT_USER__: { role: "central_admin", campus: "" }, location: { origin: "http://localhost" } },
    fetch: async () => ({
      headers: { get: () => "application/json" },
      ok: true,
      json: async () => []
    }),
    Intl,
    console,
    URL,
    FormData: class {},
    navigator: {}
  };

  vm.runInNewContext(await readFile(new URL("../public/js/admin-users.js", import.meta.url), "utf8"), sandbox);
  await new Promise((resolve) => setImmediate(resolve));

  const roleOptions = elements.get("staffRole");
  roleOptions.innerHTML = [
    '<option value="">Select role</option>',
    '<option value="student">Student</option>',
    '<option value="faculty">Faculty</option>',
    '<option value="technician">Technician</option>',
    '<option value="admin">Administrator</option>'
  ].join("");
  const createForm = elements.get("createStaffForm");
  createForm.elements = Object.fromEntries(
    ["role", "name", "email", "password", "student_number", "program", "year", "section", "college", "campus"]
      .map((field) => [
        field,
        field === "role" ? roleOptions
          : field === "campus" ? document.getElementById("createAccountCampus")
            : new MockElement(field)
      ])
  );
  const createFields = [
    { dataset: { createRoleGroups: "student" }, hidden: true },
    { dataset: { createRoleGroups: "student faculty" }, hidden: true },
    { dataset: { createRoleGroups: "faculty" }, hidden: true }
  ];
  createForm.createRoleFields = createFields;
  let dialogOpened = false;
  elements.get("createStaffDialog").showModal = () => { dialogOpened = true; };

  elements.get("roleTabs").dispatch("click", {
    target: { closest: () => ({ dataset: { role: "student" } }) }
  });
  assert.equal(elements.get("openCreateStaffLabel").textContent, "Add Student");
  elements.get("openCreateStaffButton").dispatch("click");

  assert.equal(dialogOpened, true);
  assert.equal(createForm.elements.role.value, "student");
  assert.equal(createFields[0].hidden, false);
  assert.equal(createFields[1].hidden, false);
  assert.equal(createFields[2].hidden, true);
  assert.equal(createForm.elements.student_number.required, true);
  assert.equal(createForm.elements.college.required, false);

  elements.get("roleTabs").dispatch("click", {
    target: { closest: () => ({ dataset: { role: "faculty" } }) }
  });
  assert.equal(elements.get("openCreateStaffLabel").textContent, "Add Faculty");
  elements.get("openCreateStaffButton").dispatch("click");
  assert.equal(createForm.elements.role.value, "faculty");
  assert.equal(createFields[0].hidden, true);
  assert.equal(createFields[1].hidden, false);
  assert.equal(createFields[2].hidden, false);
  assert.equal(createForm.elements.student_number.required, false);
  assert.equal(createForm.elements.college.required, true);
  assert.equal(createForm.elements.campus.required, true);

  elements.get("roleTabs").dispatch("click", {
    target: { closest: () => ({ dataset: { role: "technician" } }) }
  });
  assert.equal(elements.get("openCreateStaffLabel").textContent, "Add Technician");
  elements.get("openCreateStaffButton").dispatch("click");
  assert.equal(createForm.elements.role.value, "technician");
  assert.ok(createFields.every((field) => field.hidden));
  assert.equal(createForm.elements.college.required, false);
  assert.equal(createForm.elements.campus.required, false);

  elements.get("roleTabs").dispatch("click", {
    target: { closest: () => ({ dataset: { role: "admin" } }) }
  });
  assert.equal(elements.get("openCreateStaffLabel").textContent, "Add Admin");
  assert.equal(elements.get("openCreateStaffButton").disabled, false);
  elements.get("openCreateStaffButton").dispatch("click");
  assert.equal(createForm.elements.role.value, "admin");
  assert.equal(elements.get("createStaffTitle").textContent, "Create Administrator Account");
});

