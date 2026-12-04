import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const sidebarSource = await readFile(new URL("../public/js/sidebar-component.js", import.meta.url), "utf8");
const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const dashboardCss = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
const functionStart = sidebarSource.indexOf("function setProfileAvatarContent(");
const functionEnd = sidebarSource.indexOf("\nfunction hydrateStudentPageHeader()", functionStart);

function makeAvatar() {
  const classes = new Set();
  return {
    dataset: { profileAvatarFallback: "icon" },
    children: [],
    attributes: {},
    style: { setProperty() {} },
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    matches() { return false; },
    replaceChildren(...children) {
      this.children = children;
      this.textContent = "";
    },
  };
}

function loadAvatarSetter() {
  let createdImage;
  const context = {
    document: {
      body: { classList: { contains: () => false } },
      createElement(tagName) {
        const element = {
          tagName,
          style: { setProperty() {} },
          attributes: {},
          addEventListener(type, callback) {
            this.listeners ||= {};
            this.listeners[type] = callback;
          },
          setAttribute(name, value) {
            this.attributes[name] = value;
          },
        };
        if (tagName === "img") createdImage = element;
        return element;
      },
    },
    getCurrentComLabRole: () => "technician",
    window: {},
  };
  runInNewContext(
    `${sidebarSource.slice(functionStart, functionEnd)}\nthis.setAvatar = setProfileAvatarContent;`,
    context
  );
  return { setAvatar: context.setAvatar, getCreatedImage: () => createdImage };
}

test("Technician header uses a user icon when no profile photo is available", () => {
  assert.notEqual(functionStart, -1);
  assert.notEqual(functionEnd, -1);
  assert.match(
    dashboardHtml,
    /system-profile-badge-avatar[^>]*data-profile-avatar-fallback="icon"><i class="fas fa-user" aria-hidden="true"><\/i>/
  );
  assert.doesNotMatch(dashboardHtml, /system-profile-badge-avatar[^>]*data-tech-header-initials/);
  assert.match(dashboardHtml, /sidebar-component\.js\?v=128/);
  assert.match(dashboardHtml, /technician-dashboard\.css\?v=70/);
  assert.match(
    dashboardCss,
    /@media \(max-width: 767px\) \{[\s\S]*?body\.app-shell\.technician-portal\.system-layout-page\.technician-dashboard-page[\s\S]*?\.system-profile-badge-copy \{[^}]*display:\s*none !important;/
  );

  const avatar = makeAvatar();
  loadAvatarSetter().setAvatar(avatar, "TB", "");

  assert.equal(avatar.children[0].className, "fas fa-user");
  assert.equal(avatar.children[0].attributes["aria-hidden"], "true");
  assert.equal(avatar.classList.contains("has-profile-photo"), false);
});

test("Technician header keeps profile photos and falls back to the icon if one fails", () => {
  const avatar = makeAvatar();
  const { setAvatar, getCreatedImage } = loadAvatarSetter();
  setAvatar(avatar, "TB", "/uploads/technician.png");

  const image = getCreatedImage();
  assert.equal(avatar.children[0], image);
  assert.equal(image.className, "profile-avatar-photo");
  assert.equal(avatar.classList.contains("has-profile-photo"), true);

  image.listeners.error();

  assert.equal(avatar.children[0].className, "fas fa-user");
  assert.equal(avatar.classList.contains("has-profile-photo"), false);
});
