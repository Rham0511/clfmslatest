import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const appThemeCss = await readFile(new URL("../public/css/app-theme.css", import.meta.url), "utf8");
const appEntry = await readFile(new URL("../index.js", import.meta.url), "utf8");

test("App shell profile badges use the saved light theme before page scripts finish", () => {
    assert.match(appEntry, /const appThemeHead = `[\s\S]*localStorage\.getItem\('comlab-main-theme'\)[\s\S]*\/css\/app-theme\.css\?v=20/);
    assert.ok(appEntry.includes('body = body.replace(/<\\/head>/i, `${appThemeHead}</head>`);'));

    const badgeRule = appThemeCss.match(/html\.theme-light body\.app-shell[\s\S]*?\.profile-theme-static\s*\{[^}]*\}/)?.[0];
    assert.ok(badgeRule, "light-theme badge styles should apply from the root theme class");
    assert.match(badgeRule, /background:\s*#ffffff\s*!important/);
    assert.match(badgeRule, /color:\s*#1f2937\s*!important/);
    assert.match(appThemeCss, /\.profile-theme-static\s*:is\(\.system-profile-badge-role,[\s\S]*?color:\s*#16a34a\s*!important/);
});
