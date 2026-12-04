import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const routes = await readFile(new URL("../routes/equipmentEnhancementsRoutes.js", import.meta.url), "utf8");
const server = await readFile(new URL("../index.js", import.meta.url), "utf8");
const semesterJsonHelper = dashboardHtml.match(/async function semesterCheckJson\(response, action\) \{[\s\S]*?\n        \}/)?.[0];

test("Semester check requests use an origin-absolute API URL and report non-JSON responses", async () => {
    assert.match(dashboardHtml, /new URL\('\/api\/equipment-enhancements\/semester-checks', window\.location\.origin\)\.toString\(\)/);
    assert.ok(semesterJsonHelper, "semesterCheckJson helper should exist");
    const parseResponse = runInNewContext(`(${semesterJsonHelper})`);

    await assert.rejects(
        parseResponse({
            headers: { get: () => "text/html; charset=utf-8" },
            status: 302,
            ok: false
        }, "Unable to load laboratory inventory"),
        /HTTP 302.*text\/html/
    );
    await assert.rejects(
        parseResponse({
            headers: { get: () => "application/json" },
            status: 401,
            ok: false,
            json: async () => ({ message: "Authentication required." })
        }, "Unable to load laboratory inventory"),
        /Authentication required.*HTTP 401/
    );
});

test("Semester check route misses and exceptions return JSON", () => {
    assert.match(routes, /router\.get\('\/semester-checks\/labs', requireInventoryRole, semesterCheckController\.listSemesterCheckLabs\)/);
    assert.match(server, /app\.use\("\/api\/equipment-enhancements", equipmentEnhancementsRouter\)/);
    assert.match(routes, /router\.use\('\/semester-checks', \(req, res\) => \{\s*return res\.status\(404\)\.type\('application\/json'\)\.json/);
    assert.match(routes, /router\.use\('\/semester-checks', \(error, req, res, next\) => \{[\s\S]*?res\.status\(error\.status \|\| 500\)\.type\('application\/json'\)\.json/);
});
