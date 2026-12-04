(() => {
  const currentUser = window.__CURRENT_USER__ || {};
  const currentRole = String(currentUser.role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  const isCentralAdmin = ["superadmin", "centraladmin", "systemadmin"].includes(currentRole);
  const exportPreviewLimit = 8;
  const usersPerPage = 20;
  const noYearSectionFilter = "__no_year_section__";
  const usersById = new Map();
  let users = [];
  let activeRole = "all";
  let activeAccountStatus = "all";
  let currentPage = 1;
  const yearSectionCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  const roleGroups = [
    { key: "all", label: "All accounts", heading: "Account management", icon: "fa-users" },
    { key: "admin", label: "Admins", heading: "Administrator accounts", icon: "fa-user-shield" },
    { key: "faculty", label: "Faculty", heading: "Faculty accounts", icon: "fa-chalkboard-user" },
    { key: "student", label: "Students", heading: "Student accounts", icon: "fa-user-graduate" },
    { key: "technician", label: "Technicians", heading: "Technician accounts", icon: "fa-screwdriver-wrench" }
  ];
  const createRoleLabels = {
    admin: "Administrator",
    faculty: "Faculty",
    student: "Student",
    technician: "Technician"
  };
  const createButtonRoleLabels = {
    admin: "Admin",
    faculty: "Faculty",
    student: "Student",
    technician: "Technician"
  };
  const campuses = ["Bongabong", "Calapan", "Victoria"];

  const exportFieldLabels = {
    name: "Full name",
    email: "Email",
    role: "Role",
    student_number: "Student ID",
    year_section: "Student year / section",
    college: "College",
    program: "Program",
    email_verified: "Email status",
    createdAt: "Created date",
    last_login_at: "Last login"
  };

  const tableBody = document.getElementById("usersTableBody");
  const paginationContainer = document.getElementById("usersPagination");
  const notice = document.getElementById("pageNotice");
  const roleTabs = document.getElementById("roleTabs");
  const accountStatusFilter = document.getElementById("accountStatusFilter");
  const directoryYearSectionField = document.getElementById("directoryYearSectionField");
  const directoryYearSectionFilter = document.getElementById("directoryYearSectionFilter");
  const createStaffDialog = document.getElementById("createStaffDialog");
  const createStaffForm = document.getElementById("createStaffForm");
  const createStaffButton = document.getElementById("openCreateStaffButton");
  const editDialog = document.getElementById("editUserDialog");
  const exportDialog = document.getElementById("exportUsersDialog");
  const editForm = document.getElementById("editUserForm");
  const exportForm = document.getElementById("exportUsersForm");
  const exportRoleFilter = document.getElementById("exportRoleFilter");
  const exportYearSectionField = document.getElementById("exportYearSectionField");
  const yearSectionFilter = document.getElementById("exportYearSectionFilter");

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);

  const normalizeRole = (role) => String(role || "").trim().toLowerCase().replace(/[\s_-]+/g, "");

  function getRoleGroup(role) {
    const normalized = normalizeRole(role);
    if (normalized.includes("admin")) return "admin";
    if (["faculty", "instructor"].includes(normalized)) return "faculty";
    if (normalized === "student") return "student";
    if (normalized.includes("technician")) return "technician";
    return "other";
  }

  const isStudent = (user) => getRoleGroup(user.role) === "student";

  function getDisplayEmail(user) {
    const email = String(user.email || "");
    const placeholderMatch = email.match(/^([^@]+)@students\.clfms\.invalid$/i);
    return placeholderMatch ? `${placeholderMatch[1]}@gmail.com` : email;
  }

  function isDisplayOnlyEmail(user) {
    return /@students\.clfms\.invalid$/i.test(String(user.email || ""));
  }

  function getAccountStatus(user) {
    if (isDisplayOnlyEmail(user)) return "display_only";
    return user.email_verified === true || user.email_verified === 1 ? "verified" : "unverified";
  }

  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
  }

  function formatRole(role) {
    return String(role || "Unknown")
      .trim()
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function setNotice(element, message, type = "") {
    element.textContent = message;
    element.className = `users-notice${type ? ` ${type}` : ""}`;
  }

  async function fetchJson(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(options.headers || {}) },
      ...options
    });
    const type = response.headers.get("content-type") || "";
    if (!type.includes("application/json")) {
      throw new Error(response.redirected
        ? "Your session may have expired. Sign in again and retry."
        : `The server returned an unexpected response (HTTP ${response.status}).`);
    }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "The request could not be completed.");
    return payload;
  }

  function getUserYearSection(user) {
    const year = String(user.year || "").trim().replace(/\s+/g, " ");
    const section = String(user.section || "").trim().replace(/\s+/g, " ");
    if (year && section) return `${year} - ${section}`;
    const savedValue = String(user.year_section || "").trim().replace(/\s+/g, " ");
    if (savedValue) return savedValue;
    return [year, section].filter(Boolean).join(" - ");
  }

  function getRoleFilteredUsers() {
    return users.filter((user) =>
      (activeRole === "all" || getRoleGroup(user.role) === activeRole)
      && (activeAccountStatus === "all" || getAccountStatus(user) === activeAccountStatus)
    );
  }

  function getVisibleUsers() {
    const query = document.getElementById("userSearch").value.trim().toLowerCase();
    return filterUsersByYearSection(getRoleFilteredUsers(), directoryYearSectionFilter.value)
      .filter((user) => !query || [
        user.name,
        user.email,
        getDisplayEmail(user),
        user.role,
        user.student_number,
        user.card_no,
        user.campus
      ].some((value) => String(value || "").toLowerCase().includes(query)));
  }

  function getYearSectionGroups(baseUsers) {
    const counts = new Map();
    const students = baseUsers.filter(isStudent);
    let withoutYearSection = 0;

    students.forEach((user) => {
      const value = getUserYearSection(user);
      if (value) counts.set(value, (counts.get(value) || 0) + 1);
      else withoutYearSection += 1;
    });

    return { counts, withoutYearSection };
  }

  function compareYearSectionLabels(left, right) {
    const yearPattern = /^(\d+)(?:st|nd|rd|th)?\s+year(?:\s*-\s*(.*))?$/i;
    const leftMatch = String(left).match(yearPattern);
    const rightMatch = String(right).match(yearPattern);
    if (leftMatch && rightMatch) {
      const yearDifference = Number(leftMatch[1]) - Number(rightMatch[1]);
      if (yearDifference) return yearDifference;
      return yearSectionCollator.compare(leftMatch[2] || "", rightMatch[2] || "");
    }
    if (leftMatch || rightMatch) return leftMatch ? -1 : 1;
    return yearSectionCollator.compare(left, right);
  }

  function renderYearSectionOptionsFor(select, baseUsers) {
    const previousValue = select.value;
    const studentCount = baseUsers.filter(isStudent).length;
    const hasNonStudents = studentCount < baseUsers.length;
    const allCount = hasNonStudents ? baseUsers.length : studentCount;
    const allLabel = hasNonStudents ? "All accounts" : "All students";
    const allUnit = hasNonStudents ? "accounts" : "students";
    const { counts, withoutYearSection } = getYearSectionGroups(baseUsers);
    const options = [
      `<option value="">${allLabel} · ${allCount.toLocaleString()} ${allUnit}</option>`,
      ...[...counts.entries()]
        .sort(([left], [right]) => compareYearSectionLabels(left, right))
        .map(([value, count]) => `<option value="${escapeHtml(value)}">${escapeHtml(value)} · ${count.toLocaleString()} student${count === 1 ? "" : "s"}</option>`)
    ];
    if (withoutYearSection) {
      options.push(`<option value="${noYearSectionFilter}">Students without Year / Section · ${withoutYearSection.toLocaleString()} students</option>`);
    }
    select.innerHTML = options.join("");
    select.value = [...select.options].some((option) => option.value === previousValue) ? previousValue : "";
  }

  function filterUsersByYearSection(baseUsers, section) {
    if (!section) return baseUsers;
    const students = baseUsers.filter(isStudent);
    return students.filter((user) => {
      const value = getUserYearSection(user);
      if (section === noYearSectionFilter) return !value;
      return value === section;
    });
  }

  function getExportBaseUsers() {
    const role = exportRoleFilter.value || "all";
    return getVisibleUsers().filter((user) => role === "all" || getRoleGroup(user.role) === role);
  }

  function renderDirectoryYearSectionOptions() {
    const baseUsers = getRoleFilteredUsers();
    const hasStudents = baseUsers.some(isStudent);
    directoryYearSectionField.hidden = !hasStudents;
    if (!hasStudents) {
      directoryYearSectionFilter.value = "";
      return;
    }
    renderYearSectionOptionsFor(directoryYearSectionFilter, baseUsers);
  }

  function renderYearSectionOptions() {
    const baseUsers = getExportBaseUsers();
    const hasStudents = baseUsers.some(isStudent);
    exportYearSectionField.hidden = !hasStudents;
    if (!hasStudents) {
      yearSectionFilter.value = "";
      return;
    }
    renderYearSectionOptionsFor(yearSectionFilter, baseUsers);
  }

  function getExportRows() {
    return filterUsersByYearSection(getExportBaseUsers(), yearSectionFilter.value)
      .sort((left, right) => String(left.name || "").localeCompare(String(right.name || "")));
  }

  function getExportFields() {
    return [...exportForm.querySelectorAll('input[name="fields"]:checked')].map((input) => input.value);
  }

  function updateExportPreview() {
    const rows = getExportRows();
    const fields = getExportFields();
    const summary = document.getElementById("exportPreviewSummary");
    const head = document.getElementById("exportPreviewHead");
    const body = document.getElementById("exportPreviewBody");
    const note = document.getElementById("exportPreviewNote");
    const button = document.getElementById("confirmExportButton");

    summary.textContent = `${rows.length.toLocaleString()} account${rows.length === 1 ? "" : "s"} · ${fields.length.toLocaleString()} field${fields.length === 1 ? "" : "s"}`;
    head.innerHTML = fields.length
      ? `<tr>${fields.map((field) => `<th scope="col">${escapeHtml(exportFieldLabels[field] || field)}</th>`).join("")}</tr>`
      : "";

    if (!fields.length) {
      body.innerHTML = `<tr><td class="users-preview-empty">Select at least one information field to preview.</td></tr>`;
      note.textContent = "";
      button.disabled = true;
      return;
    }
    if (!rows.length) {
      body.innerHTML = `<tr><td class="users-preview-empty" colspan="${fields.length}">No accounts match this selection.</td></tr>`;
      note.textContent = "";
      button.disabled = true;
      return;
    }

    body.innerHTML = rows.slice(0, exportPreviewLimit).map((user) => (
      `<tr>${fields.map((field) => `<td>${escapeHtml(exportValue(user, field) || "—")}</td>`).join("")}</tr>`
    )).join("");
    note.textContent = rows.length > exportPreviewLimit
      ? `Showing the first ${exportPreviewLimit} of ${rows.length.toLocaleString()} accounts. The export will include all matching accounts.`
      : `Previewing all ${rows.length.toLocaleString()} matching account${rows.length === 1 ? "" : "s"}.`;
    button.disabled = false;
  }

  function renderTabs() {
    roleTabs.innerHTML = roleGroups.map((group) => {
      const count = group.key === "all"
        ? users.length
        : users.filter((user) => getRoleGroup(user.role) === group.key).length;
      return `<button class="users-role-tab" type="button" role="tab" data-role="${group.key}" aria-selected="${activeRole === group.key}">
        <i class="fa-solid ${group.icon}" aria-hidden="true"></i>
        <span>${group.label}</span>
        <span class="users-role-count">${count}</span>
      </button>`;
    }).join("");
    updateCreateAccountButton();
  }

  function updateCreateAccountButton() {
    const role = activeRole === "all" ? "" : activeRole;
    const roleLabel = createButtonRoleLabels[role];
    const cannotCreateAdmin = role === "admin" && !isCentralAdmin;
    document.getElementById("openCreateStaffLabel").textContent =
      roleLabel ? `Add ${roleLabel}` : "Add account";
    createStaffButton.disabled = cannotCreateAdmin;
    createStaffButton.title = cannotCreateAdmin
      ? "Only a Central Admin can create Administrator accounts."
      : "";
  }

  function getVisiblePaginationItems(totalPages, page) {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
    if (page <= 2) return [1, 2, "...", totalPages];
    if (page >= totalPages - 1) return ["...", totalPages - 1, totalPages];
    return [1, "...", page, page + 1, "...", totalPages];
  }

  function renderPaginationControls(totalPages) {
    paginationContainer.hidden = totalPages <= 1;
    if (paginationContainer.hidden) {
      paginationContainer.innerHTML = "";
      return;
    }

    const createButton = (label, page, { active = false, disabled = false, isPageNumber = false } = {}) => (
      `<button class="users-page-button${active ? " is-active" : ""}" type="button" data-page="${page}"${disabled ? " disabled" : ""}${active ? ' aria-current="page"' : ""} aria-label="${isPageNumber ? `Page ${label}` : `${label} page`}">${label}</button>`
    );
    const pageItems = getVisiblePaginationItems(totalPages, currentPage).map((item) => (
      item === "..."
        ? '<span class="users-pagination-ellipsis" aria-hidden="true">…</span>'
        : createButton(String(item), item, { active: item === currentPage, isPageNumber: true })
    )).join("");

    paginationContainer.innerHTML = [
      createButton("Previous", currentPage - 1, { disabled: currentPage === 1 }),
      pageItems,
      createButton("Next", currentPage + 1, { disabled: currentPage === totalPages })
    ].join("");
  }

  function renderTable() {
    const matchingUsers = getVisibleUsers().sort((left, right) =>
      Number(isDisplayOnlyEmail(right)) - Number(isDisplayOnlyEmail(left))
    );
    const totalPages = Math.max(1, Math.ceil(matchingUsers.length / usersPerPage));
    currentPage = Math.min(Math.max(currentPage, 1), totalPages);
    const startIndex = (currentPage - 1) * usersPerPage;
    const visibleUsers = matchingUsers.slice(startIndex, startIndex + usersPerPage);
    const showStudentId = activeRole === "all" || activeRole === "student";
    document.getElementById("studentIdHeader").hidden = !showStudentId;
    const columnCount = 6 + Number(showStudentId);
    const firstItem = matchingUsers.length ? startIndex + 1 : 0;
    const lastItem = Math.min(startIndex + usersPerPage, matchingUsers.length);
    document.getElementById("resultCount").textContent =
      matchingUsers.length
        ? `Showing ${firstItem.toLocaleString()}–${lastItem.toLocaleString()} of ${matchingUsers.length.toLocaleString()} account${matchingUsers.length === 1 ? "" : "s"}`
        : "Showing 0 accounts";
    renderPaginationControls(totalPages);
    if (!matchingUsers.length) {
      tableBody.innerHTML = `<tr><td class="users-empty-cell" colspan="${columnCount}">No accounts match this filter.</td></tr>`;
      return;
    }

    tableBody.innerHTML = visibleUsers.map((user) => {
      const id = Number(user.id);
      const role = escapeHtml(formatRole(user.role));
      const emailStatus = getAccountStatus(user);
      const emailStatusLabel = emailStatus === "display_only"
        ? "Display only"
        : emailStatus === "verified" ? "Verified" : "Unverified";
      const emailStatusClass = emailStatus === "verified" ? "" : " is-unverified";
      const emailStatusTitle = emailStatus === "display_only"
        ? ' title="Display-only Gmail-style address; login and email actions still use the reserved .invalid address."'
        : "";
      const photoUrl = typeof user.photo === "string" ? user.photo.trim() : "";
      const profilePhoto = photoUrl
        ? `<img class="users-profile-photo" src="${escapeHtml(photoUrl)}" alt="" loading="eager" decoding="async">`
        : "";
      const profileAvatar = `<span class="users-profile-avatar" aria-hidden="true"><i class="fa-solid fa-user"></i>${profilePhoto}</span>`;
      const userName = escapeHtml(user.name || "Unnamed account");
      const studentIdCell = showStudentId ? `<td>${escapeHtml(user.student_number || "—")}</td>` : "";
      return `<tr>
        <td class="users-name-cell"><span class="users-name-content">${profileAvatar}<span class="users-name-text">${userName}</span></span></td>
        <td class="users-email-cell"><div class="users-email-stack"><span>${escapeHtml(getDisplayEmail(user) || "—")}</span></div></td>
        <td><span class="users-verify-badge${emailStatusClass}"${emailStatusTitle}>${emailStatusLabel}</span></td>
        <td><span class="users-role-badge">${role}</span></td>
        ${studentIdCell}
        <td class="users-date-cell">${escapeHtml(formatDate(user.createdAt))}</td>
        <td><button class="users-edit-button" type="button" data-edit-user="${id}" aria-label="Edit ${escapeHtml(user.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>Edit</span></button></td>
      </tr>`;
    }).join("");
    tableBody.querySelectorAll(".users-profile-photo").forEach((image) => {
      image.addEventListener("error", () => image.remove(), { once: true });
    });
  }

  async function loadUsers() {
    setNotice(notice, "");
    try {
      const result = await fetchJson("/api/users");
      users = Array.isArray(result) ? result : [];
      usersById.clear();
      users.forEach((user) => usersById.set(Number(user.id), user));
      renderTabs();
      renderDirectoryYearSectionOptions();
      renderTable();
    } catch (error) {
      const columnCount = 6 + Number(activeRole === "all" || activeRole === "student");
      tableBody.innerHTML = `<tr><td class="users-empty-cell" colspan="${columnCount}">${escapeHtml(error.message)}</td></tr>`;
      paginationContainer.hidden = true;
      paginationContainer.innerHTML = "";
      setNotice(notice, error.message, "error");
    }
  }

  function updateCreateStaffTitle() {
    const role = createStaffForm.elements.role.value;
    const roleLabel = createRoleLabels[role];
    document.getElementById("createStaffTitle").textContent =
      roleLabel ? `Create ${roleLabel} Account` : "Create Account";
    document.getElementById("createStaffAccount").innerHTML =
      `<i class="fa-solid fa-user-plus" aria-hidden="true"></i> Create ${roleLabel || "account"}`;
  }

  function updateCreateRoleFields(role) {
    const roleGroup = getRoleGroup(role);
    createStaffForm.querySelectorAll("[data-create-role-groups]").forEach((field) => {
      const allowedRoles = String(field.dataset.createRoleGroups || "").split(/\s+/);
      field.hidden = !allowedRoles.includes(roleGroup);
    });

    for (const field of ["student_number", "program", "year", "section"]) {
      createStaffForm.elements[field].required = roleGroup === "student";
    }
    createStaffForm.elements.college.required = roleGroup === "faculty";

    const campusSelect = document.getElementById("createAccountCampus");
    const campusHelp = document.getElementById("createAccountCampusHelp");
    const campusRole = roleGroup === "student" || roleGroup === "faculty";
    campusSelect.required = campusRole && isCentralAdmin;
    campusSelect.disabled = campusRole && !isCentralAdmin;
    const currentCampus = String(currentUser.campus || "").trim().replace(/\s*Campus\s*$/i, "");
    const assignedCampus = campuses.find((campus) => campus.toLowerCase() === currentCampus.toLowerCase()) || "";
    if (isCentralAdmin) {
      campusHelp.textContent = campusRole ? "Choose the campus for this account." : "";
    } else {
      campusSelect.value = assignedCampus;
      campusHelp.textContent = campusRole
        ? `This account will be assigned to your campus: ${assignedCampus ? `${assignedCampus} Campus` : "not assigned"}.`
        : "";
    }
    updateCreateStaffTitle();
  }

  function resetCreateStaffForm(preferredRole = "") {
    document.getElementById("adminRoleOption").hidden = !isCentralAdmin;
    createStaffForm.reset();
    const roleSelect = createStaffForm.elements.role;
    roleSelect.value = [...roleSelect.options].some((option) => option.value === preferredRole)
      ? preferredRole
      : "";
    document.getElementById("createdCredential").hidden = true;
    document.getElementById("temporaryPasswordValue").textContent = "";
    const passwordInput = document.getElementById("staffPassword");
    const passwordToggle = document.getElementById("togglePassword");
    passwordInput.type = "password";
    passwordToggle.setAttribute("aria-label", "Show password");
    passwordToggle.setAttribute("aria-pressed", "false");
    passwordToggle.innerHTML = '<i class="fa-regular fa-eye" aria-hidden="true"></i>';

    setNotice(document.getElementById("formNotice"), "");
    updateCreateRoleFields(roleSelect.value);
  }

  function openCreateStaffDialog() {
    if (createStaffButton.disabled) return;
    resetCreateStaffForm(activeRole === "all" ? "" : activeRole);
    createStaffDialog.showModal();
  }

  async function createStaffAccount(event) {
    event.preventDefault();
    const createButton = document.getElementById("createStaffAccount");
    const password = createStaffForm.elements.password.value;
    const role = createStaffForm.elements.role.value;
    if (!role) {
      setNotice(document.getElementById("formNotice"), "Select an account role.", "error");
      return;
    }
    if (["student", "faculty"].includes(role) && !document.getElementById("createAccountCampus").value &&
        !(currentUser.campus || "").trim()) {
      setNotice(document.getElementById("formNotice"), "Assign a campus to your administrator account before creating this role.", "error");
      return;
    }
    createButton.disabled = true;
    setNotice(document.getElementById("formNotice"), "Creating account…");

    try {
      const result = await fetchJson("/api/staff-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: createStaffForm.elements.name.value,
          email: createStaffForm.elements.email.value,
          role,
          password,
          student_number: createStaffForm.elements.student_number.value,
          college: createStaffForm.elements.college.value,
          program: createStaffForm.elements.program.value,
          year: createStaffForm.elements.year.value,
          section: createStaffForm.elements.section.value,
          campus: document.getElementById("createAccountCampus").value
        })
      });
      const account = result.account;
      document.getElementById("temporaryPasswordValue").textContent = password;
      document.getElementById("createdCredential").hidden = false;
      const accountRoleLabel = createRoleLabels[getRoleGroup(account.role)] || formatRole(account.role);
      const campusMessage = account.campus
        ? ` Assigned to ${account.campus}.`
        : " A Central Admin can assign a campus under Users > Edit.";
      setNotice(document.getElementById("formNotice"), `${account.name} was added as ${accountRoleLabel}.${campusMessage}`, "success");
      createStaffForm.reset();
      createStaffForm.elements.role.value = role;
      updateCreateRoleFields(role);
      await loadUsers();
    } catch (error) {
      setNotice(document.getElementById("formNotice"), error.message, "error");
    } finally {
      createButton.disabled = false;
    }
  }

  function openEditDialog(id) {
    const user = usersById.get(Number(id));
    if (!user) return;
    editForm.dataset.userId = String(user.id);
    editForm.dataset.originalRole = normalizeRole(user.role);
    editForm.dataset.originalYear = String(user.year || "");
    editForm.dataset.originalSection = String(user.section || "");
    editForm.elements.name.value = user.name || "";
    editForm.elements.email.value = user.email || "";
    const roleSelect = editForm.elements.role;
    const existingRoleValue = String(user.role || "").trim().toLowerCase();
    if (![...roleSelect.options].some((option) => option.value === existingRoleValue)) {
      roleSelect.add(new Option(formatRole(user.role), existingRoleValue));
    }
    roleSelect.value = existingRoleValue;
    roleSelect.disabled = !isCentralAdmin;
    updateEditRoleFieldVisibility(existingRoleValue);
    for (const field of ["college", "program", "year", "section", "campus"]) {
      populateEditSelect(field, user[field] || "");
    }
    for (const field of ["student_number"]) {
      editForm.elements[field].value = user[field] || "";
    }
    editForm.elements.campus.disabled = !isCentralAdmin;
    setNotice(document.getElementById("editNotice"), "");
    document.getElementById("saveUserButton").disabled = false;
    editDialog.showModal();
  }

  function populateEditSelect(field, selectedValue) {
    const select = editForm.elements[field];
    const label = {
      college: "college",
      program: "program",
      year: "year level",
      section: "section",
      campus: "campus"
    }[field];
    const normalizeValue = (value) => {
      const text = String(value || "").trim();
      return field === "program" && text.toLowerCase() === "bs information technology"
        ? "BSIT"
        : text;
    };
    const normalizedSelectedValue = normalizeValue(selectedValue);
    const values = [...new Set(users.map((user) => normalizeValue(user[field])).filter(Boolean))];
    if (normalizedSelectedValue && !values.includes(normalizedSelectedValue)) values.push(normalizedSelectedValue);
    values.sort((left, right) => yearSectionCollator.compare(left, right));
    select.innerHTML = [
      `<option value="">Select ${label}</option>`,
      ...values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)
    ].join("");
    select.value = normalizedSelectedValue;
  }

  function updateEditRoleFieldVisibility(role) {
    const roleGroup = getRoleGroup(role);
    editForm.querySelectorAll("[data-edit-role-groups]").forEach((field) => {
      const allowedRoles = String(field.dataset.editRoleGroups || "").split(/\s+/);
      field.hidden = !allowedRoles.includes(roleGroup);
    });
  }

  function openExportDialog() {
    setNotice(document.getElementById("exportNotice"), "");
    renderYearSectionOptions();
    updateExportPreview();
    exportDialog.showModal();
  }

  async function saveUser(event) {
    event.preventDefault();
    const id = editForm.dataset.userId;
    const formData = new FormData(editForm);
    const payload = {
      name: String(formData.get("name") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      student_number: String(formData.get("student_number") || "").trim(),
      college: String(formData.get("college") || "").trim(),
      program: String(formData.get("program") || "").trim(),
      year: String(formData.get("year") || "").trim(),
      section: String(formData.get("section") || "").trim()
    };
    if (payload.year !== editForm.dataset.originalYear || payload.section !== editForm.dataset.originalSection) {
      payload.year_section = [payload.year, payload.section].filter(Boolean).join(" - ");
    }
    const requestedRole = String(formData.get("role") || "").trim();
    if (isCentralAdmin && requestedRole && normalizeRole(requestedRole) !== editForm.dataset.originalRole) {
      payload.role = requestedRole;
    }
    if (isCentralAdmin) payload.campus = String(formData.get("campus") || "").trim();
    for (const field of ["student_number", "year_section", "college", "program", "year", "section", "campus"]) {
      if (field in payload && payload[field] === "") payload[field] = null;
    }

    const button = document.getElementById("saveUserButton");
    button.disabled = true;
    setNotice(document.getElementById("editNotice"), "Saving account changes…");
    try {
      const result = await fetchJson(`/api/users/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      editDialog.close();
      await loadUsers();
      const verificationMessage = result.verificationPath
        ? ` Email changed and is now unverified. Share this verification link securely: ${window.location.origin}${result.verificationPath}`
        : "";
      setNotice(notice, `Account updated successfully.${verificationMessage}`, "success");
    } catch (error) {
      setNotice(document.getElementById("editNotice"), error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  function loadScript(src, isReady) {
    if (isReady()) return Promise.resolve();
    const existing = document.querySelector(`script[data-user-export-script="${src}"]`);
    if (existing) {
      return new Promise((resolve, reject) => {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", () => reject(new Error("PDF export library could not be loaded.")), { once: true });
      });
    }
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.dataset.userExportScript = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error("PDF export library could not be loaded. Check your connection and try again."));
      document.head.appendChild(script);
    });
  }

  async function exportPdf(rows, fields) {
    await loadScript(
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
      () => Boolean(window.jspdf?.jsPDF)
    );
    await loadScript(
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.25/jspdf.plugin.autotable.min.js",
      () => Boolean(window.jspdf?.jsPDF.API?.autoTable)
    );
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: fields.length > 6 ? "landscape" : "portrait" });
    pdf.setFontSize(16);
    pdf.text("ComLab User Directory", 14, 16);
    pdf.setFontSize(9);
    pdf.text(`${rows.length} account${rows.length === 1 ? "" : "s"} · Generated ${new Date().toLocaleString()}`, 14, 22);
    let startY = 28;
    const groups = groupExportRowsByYearSection(rows);
    groups.forEach((group, groupIndex) => {
      if (groupIndex > 0) startY = (pdf.lastAutoTable?.finalY || startY) + 10;
      pdf.setFontSize(11);
      pdf.setTextColor(20, 83, 45);
      pdf.text(`${group.label} (${group.accounts.length})`, 14, startY);
      pdf.autoTable({
        startY: startY + 4,
        head: [fields.map((field) => exportFieldLabels[field])],
        body: group.accounts.map((user) => fields.map((field) => exportValue(user, field))),
        styles: { fontSize: 7, cellPadding: 2.2, overflow: "linebreak" },
        headStyles: { fillColor: [22, 101, 52] },
        alternateRowStyles: { fillColor: [242, 248, 243] },
        margin: { left: 14, right: 14 }
      });
    });
    pdf.save(`comlab-users-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  function sortExportRowsByYearSection(rows) {
    return [...rows].sort((left, right) => {
      const leftValue = getUserYearSection(left);
      const rightValue = getUserYearSection(right);
      const leftRank = getExportYearRank(leftValue);
      const rightRank = getExportYearRank(rightValue);
      if (leftRank !== rightRank) return leftRank - rightRank;
      const sectionCompare = String(leftValue).localeCompare(String(rightValue), "en", { numeric: true, sensitivity: "base" });
      if (sectionCompare) return sectionCompare;
      return String(left.name || "").localeCompare(String(right.name || ""), "en", { numeric: true, sensitivity: "base" });
    });
  }

  function getExportYearRank(value) {
    const ordinal = String(value).match(/([1-4])(?:st|nd|rd|th)\s+year/i);
    if (ordinal) return Number(ordinal[1]);
    const roman = String(value).match(/\b(I{1,3}|IV)\b/i);
    if (roman) return { I: 1, II: 2, III: 3, IV: 4 }[roman[1].toUpperCase()] || 999;
    const numeric = String(value).match(/\b([1-4])\b/);
    return numeric ? Number(numeric[1]) : (value ? 999 : 1000);
  }

  function groupExportRowsByYearSection(rows) {
    const groups = new Map();
    sortExportRowsByYearSection(rows).forEach((user) => {
      const label = getUserYearSection(user) || "No Year / Section";
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(user);
    });
    return [...groups.entries()].map(([label, accounts]) => ({ label, accounts }));
  }

  function exportValue(user, field) {
    if (field === "email_verified") return user.email_verified ? "Verified" : "Unverified";
    if (field === "year_section") return getUserYearSection(user);
    if (field === "createdAt" || field === "last_login_at") {
      return user[field] ? new Date(user[field]).toLocaleString() : "";
    }
    return String(user[field] ?? "");
  }

  async function exportUsers(event) {
    event.preventDefault();
    const rows = getExportRows();
    const fields = getExportFields();
    const format = exportForm.querySelector('input[name="format"]:checked')?.value;
    if (!rows.length) {
      setNotice(document.getElementById("exportNotice"), "Choose at least one account to export.", "error");
      return;
    }
    if (!fields.length) {
      setNotice(document.getElementById("exportNotice"), "Choose at least one information field.", "error");
      return;
    }

    const button = document.getElementById("confirmExportButton");
    button.disabled = true;
    setNotice(document.getElementById("exportNotice"), "Preparing your export…");
    try {
      if (format === "pdf") {
        await exportPdf(rows, fields);
      } else {
        const response = await fetch("/api/users/export", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/octet-stream, application/json" },
          body: JSON.stringify({ userIds: rows.map((user) => user.id), fields, format })
        });
        if (!response.ok) {
          const type = response.headers.get("content-type") || "";
          const payload = type.includes("application/json") ? await response.json() : null;
          throw new Error(payload?.error || `Export failed (HTTP ${response.status}).`);
        }
        const blob = await response.blob();
        const extension = format === "docx" ? "docx" : "xlsx";
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `comlab-users-${new Date().toISOString().slice(0, 10)}.${extension}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
      exportDialog.close();
    } catch (error) {
      setNotice(document.getElementById("exportNotice"), error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  roleTabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-role]");
    if (!tab) return;
    activeRole = tab.dataset.role;
    currentPage = 1;
    renderTabs();
    renderDirectoryYearSectionOptions();
    renderTable();
    document.getElementById("directoryHeading").textContent =
      roleGroups.find((group) => group.key === activeRole)?.heading || "Account management";
  });

  accountStatusFilter.addEventListener("change", () => {
    activeAccountStatus = accountStatusFilter.value || "all";
    currentPage = 1;
    renderDirectoryYearSectionOptions();
    renderTable();
  });

  document.getElementById("userSearch").addEventListener("input", () => {
    currentPage = 1;
    renderTable();
  });
  directoryYearSectionFilter.addEventListener("change", () => {
    currentPage = 1;
    renderTable();
  });
  paginationContainer.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-page]");
    if (!button || button.disabled) return;
    const page = Number(button.dataset.page);
    if (!Number.isInteger(page)) return;
    currentPage = page;
    renderTable();
  });
  tableBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-edit-user]");
    if (button) openEditDialog(button.dataset.editUser);
  });
  document.getElementById("exportFilteredButton").addEventListener("click", openExportDialog);
  exportForm.addEventListener("change", (event) => {
    if (event.target === exportRoleFilter) renderYearSectionOptions();
    updateExportPreview();
  });
  document.getElementById("openCreateStaffButton").addEventListener("click", openCreateStaffDialog);
  document.getElementById("staffRole").addEventListener("change", (event) => {
    updateCreateRoleFields(event.currentTarget.value);
  });
  document.getElementById("togglePassword").addEventListener("click", (event) => {
    const passwordInput = document.getElementById("staffPassword");
    const visible = passwordInput.type === "password";
    passwordInput.type = visible ? "text" : "password";
    event.currentTarget.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    event.currentTarget.setAttribute("aria-pressed", String(visible));
    event.currentTarget.innerHTML = `<i class="fa-regular ${visible ? "fa-eye-slash" : "fa-eye"}" aria-hidden="true"></i>`;
  });
  document.getElementById("copyTemporaryPassword").addEventListener("click", async () => {
    const password = document.getElementById("temporaryPasswordValue").textContent;
    try {
      await navigator.clipboard.writeText(password);
      setNotice(document.getElementById("formNotice"), "Temporary password copied. Share it securely.", "success");
    } catch {
      setNotice(document.getElementById("formNotice"), "Copy is unavailable. Select the password and share it securely.", "error");
    }
  });
  createStaffForm.addEventListener("submit", createStaffAccount);
  editForm.addEventListener("submit", saveUser);
  editForm.addEventListener("change", (event) => {
    if (event.target.name === "role") updateEditRoleFieldVisibility(event.target.value);
  });
  exportForm.addEventListener("submit", exportUsers);
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => button.closest("dialog")?.close());
  });

  loadUsers();
})();
