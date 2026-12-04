import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const dashboardHtml = await readFile(new URL("../views/technician/technician-dashboard.html", import.meta.url), "utf8");
const fetchHelper = dashboardHtml.match(/async function fetchTechnicianDashboardApi\(url, options = \{\}, timeoutMs = 20000\) \{[\s\S]*?\n        \}/)?.[0];
const inventoryFetchHelper = dashboardHtml.match(/async function weeklyInventoryFetch\(url, options = \{\}, timeoutMs = 20000\) \{[\s\S]*?\n        \}/)?.[0];

test("Technician dashboard requests time out instead of leaving loading UI indefinitely", async () => {
    assert.ok(fetchHelper, "dashboard request helper should exist");
    const fetchWithTimeout = runInNewContext(`(${fetchHelper})`, {
        AbortController,
        fetch: (_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
                const error = new Error("aborted");
                error.name = "AbortError";
                reject(error);
            });
        }),
        window: { setTimeout, clearTimeout }
    });

    await assert.rejects(
        fetchWithTimeout("/api/maintenance", {}, 5),
        /dashboard request timed out/i
    );
});

test("Dashboard and semester request timeouts cover response-body downloads", async () => {
    for (const [helper, timeoutMessage] of [
        [fetchHelper, /dashboard request timed out/i],
        [inventoryFetchHelper, /inventory request timed out/i]
    ]) {
        assert.ok(helper, "request helper should exist");
        const fetchWithTimeout = runInNewContext(`(${helper})`, {
            AbortController,
            Headers,
            Response,
            fetch: (_url, { signal }) => Promise.resolve({
                status: 200,
                statusText: "OK",
                headers: new Headers({ "content-type": "application/json" }),
                arrayBuffer: () => new Promise((_resolve, reject) => {
                    signal.addEventListener("abort", () => {
                        const error = new Error("aborted");
                        error.name = "AbortError";
                        reject(error);
                    }, { once: true });
                })
            }),
            window: { setTimeout, clearTimeout }
        });

        await assert.rejects(fetchWithTimeout("/api/data", {}, 5), timeoutMessage);
    }
});

test("Maintenance metrics render without waiting on the activity feed and errors replace the loader", () => {
    const dashboardLoad = dashboardHtml.match(/async function loadTechnicianDashboard\(\) \{[\s\S]*?\n        \}\n\n        async function fetchPendingMaintenanceReports/)?.[0];
    assert.ok(dashboardLoad, "dashboard load function should exist");
    assert.doesNotMatch(dashboardLoad, /Promise\.all/);
    assert.match(dashboardLoad, /renderRecentReportsError\(error\)/);
    assert.match(dashboardLoad, /renderRecentReportsTable\(visibleAllRequests\);[\s\S]*?void loadTechnicianEquipmentActivity/);
    assert.match(dashboardHtml, /data-retry-recent-reports/);
});

test("Dashboard data requests start before deferred scripts delay DOMContentLoaded", () => {
    const bootstrapStart = dashboardHtml.lastIndexOf("document.querySelector('[data-recent-reports-table]')?.addEventListener");
    const bootstrapEnd = dashboardHtml.indexOf("window.setInterval(loadBorrowNotifications, 60000);", bootstrapStart);
    const bootstrap = bootstrapStart >= 0 && bootstrapEnd >= 0
        ? dashboardHtml.slice(bootstrapStart, bootstrapEnd + "window.setInterval(loadBorrowNotifications, 60000);".length)
        : null;
    assert.ok(bootstrap, "independent dashboard bootstrap should exist");
    assert.ok(
        dashboardHtml.indexOf(bootstrap) > dashboardHtml.indexOf("async function loadTechnicianDashboard()") &&
        dashboardHtml.indexOf(bootstrap) < dashboardHtml.indexOf("</script>", dashboardHtml.indexOf(bootstrap)),
        "dashboard data bootstrap should run after all dashboard functions are initialized"
    );
    for (const loader of [
        "loadTechnicianDashboard",
        "loadTechnicianEquipmentAvailability",
        "loadBorrowRequests",
        "loadBorrowNotifications",
        "loadWeeklyInventoryChecks"
    ]) {
        assert.match(bootstrap, new RegExp(`void ${loader}\\(\\)`));
    }
    assert.match(dashboardHtml, /Unable to load semester history/);
});

test("Deep-linked technician sections render before the dashboard script initializes", () => {
    const head = dashboardHtml.slice(0, dashboardHtml.indexOf("</head>"));
    const initialSectionScript = head.match(/<script>\s*\(\(\) => \{\s*const section = window\.location\.hash\.slice\(1\);[\s\S]*?<\/script>/)?.[0];
    assert.ok(initialSectionScript, "the initial hash should be read synchronously in the head");
    assert.match(initialSectionScript, /document\.documentElement\.dataset\.initialTechnicianSection = section/);
    assert.ok(dashboardHtml.indexOf(initialSectionScript) < dashboardHtml.indexOf("</head>"));
    assert.match(dashboardHtml, /html\[data-initial-technician-section\] body\.technician-dashboard-page \.page-section\.active \{ display: none; \}/);
    assert.match(dashboardHtml, /html\[data-initial-technician-section="new-reports"\] body\.technician-dashboard-page #new-reports,[\s\S]*?\{ display: block; \}/);
    assert.match(dashboardHtml, /if \(document\.documentElement\.dataset\.initialTechnicianSection === 'new-reports'\)[\s\S]*?Maintenance & Issue Reports/);
    assert.match(dashboardHtml, /document\.documentElement\.removeAttribute\('data-initial-technician-section'\)/);
});

test("Saved technician theme is applied before the dashboard content is parsed", () => {
    const head = dashboardHtml.slice(0, dashboardHtml.indexOf("</head>"));
    const themeBootstrap = head.match(/<script>\s*\(\(\) => \{[\s\S]*?window\.localStorage\.getItem\('comlab-main-theme'\)[\s\S]*?<\/script>/)?.[0];
    assert.ok(themeBootstrap, "saved theme should be read synchronously in the head");
    const rootClasses = new Set();
    const root = {
        dataset: {},
        classList: {
            toggle(name, enabled) {
                if (enabled) rootClasses.add(name);
                else rootClasses.delete(name);
            }
        },
        setAttribute(name, value) {
            if (name === "data-theme") this.dataset.theme = value;
        }
    };
    runInNewContext(themeBootstrap.replace(/^<script>|<\/script>$/g, ""), {
        window: { location: { hash: "#new-reports" }, localStorage: { getItem: () => "light" } },
        document: { documentElement: root },
        console
    });
    assert.ok(rootClasses.has("theme-light"));
    assert.equal(root.dataset.theme, "light");

    const bodyBootstrap = dashboardHtml.match(/<div class="main-container">\s*<script>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(bodyBootstrap, "body and shell theme classes should be applied before main content");
    const makeElement = () => {
        const classes = new Set();
        return {
            classes,
            classList: {
                toggle(name, enabled) {
                    if (enabled) classes.add(name);
                    else classes.delete(name);
                },
                contains: (name) => classes.has(name)
            },
            setAttribute() {}
        };
    };
    const body = makeElement();
    const sidebar = makeElement();
    const container = makeElement();
    runInNewContext(bodyBootstrap, {
        document: {
            documentElement: { classList: { contains: (name) => rootClasses.has(name) } },
            body,
            getElementById: () => sidebar,
            querySelector: () => container
        }
    });
    for (const element of [body, sidebar, container]) {
        assert.ok(element.classes.has("theme-light"));
        assert.ok(!element.classes.has("theme-dark"));
    }
});

test("Semester inventory section stays hidden unless it is the active section", async () => {
    const styles = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
    assert.match(styles, /#weekly-inventory\.active\s*\{\s*display:\s*grid;/);
    assert.doesNotMatch(styles, /#weekly-inventory\s*\{\s*display:\s*grid;/);
});

test("Technician dashboard keeps visual styles loaded before rendering", () => {
    const head = dashboardHtml.slice(0, dashboardHtml.indexOf("</head>"));
    assert.match(head, /<script src="\/js\/custom-dialogs\.js\?v=6" defer><\/script>/);
    assert.match(head, /<script src="https:\/\/cdn\.tailwindcss\.com" defer><\/script>/);
    for (const stylesheet of [
        'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
        '/css/sidebar.css?v=103',
        '/css/system-layout.css?v=8',
        '/css/table-readability.css?v=1',
        '/css/technician-dashboard.css?v=101',
        '/css/technician-readable.css?v=1'
    ]) {
        const escaped = stylesheet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        assert.match(head, new RegExp(`<link rel="stylesheet" href="${escaped}">`));
    }
});

test("Dashboard loading placeholders get a visible retry state if startup stalls", () => {
    const watchdogStart = dashboardHtml.lastIndexOf("window.setTimeout(() => {");
    const watchdogEnd = dashboardHtml.indexOf("}, 25000);", watchdogStart);
    const watchdog = watchdogStart >= 0 && watchdogEnd >= 0 ? dashboardHtml.slice(watchdogStart, watchdogEnd) : null;
    assert.ok(watchdog, "independent loading watchdog should exist");
    assert.match(watchdog, /dashboard-module-card\.is-loading/);
    assert.match(watchdog, /Loading recent reports/);
    assert.match(watchdog, /Loading borrow requests/);
    assert.match(watchdog, /Loading equipment availability/);
    assert.match(watchdog, /Semester history unavailable/);
    assert.match(watchdog, /semesterCheckSummary[\s\S]*?semester-check-skeleton/);
    assert.match(watchdog, /button\.addEventListener\('click', \(\) => window\.location\.reload\(\)\)/);
    assert.match(watchdog, /'dashboardEquipmentTotal', 'dashboardEquipmentServiceable'/);
});

test("Dashboard cards keep their final layout while their own data loads", async () => {
    assert.match(dashboardHtml, /dashboard-module-card--maintenance is-loading" data-dashboard-maintenance-card[^>]*aria-busy="true"/);
    assert.match(dashboardHtml, /dashboard-module-card--borrow is-loading" data-dashboard-borrow-card[^>]*aria-busy="true"/);
    assert.match(dashboardHtml, /dashboard-module-card--equipment is-loading"[^>]*aria-busy="true"/);
    assert.match(dashboardHtml, /dashboard-module-card--reports is-loading" data-dashboard-reporter-card[^>]*aria-busy="true"/);
    assert.match(dashboardHtml, /data-new-reports>—<\/span>/);
    const styles = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
    assert.doesNotMatch(styles, /dashboard-module-card\.is-loading[\s\S]*?technician-dashboard-skeleton/);
    assert.match(dashboardHtml, /renderRecentReportsTable\(reports\)[\s\S]*?setAttribute\('aria-busy', 'false'\)/);
    assert.match(dashboardHtml, /Unable to load technician dashboard maintenance counts\.[\s\S]*?setAttribute\('aria-busy', 'false'\)/);
});

test("Technician dashboard hides the redundant page header and spacer", async () => {
    const styles = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
    assert.match(styles, /html body\.app-shell\.technician-dashboard-page \.system-dashboard-heading,\s*html body\.app-shell\.technician-dashboard-page \.main-container > main > \.comlab-page-header-spacer\s*\{\s*display:\s*none !important;/);
});

test("Technician sidebar close button and light content frame match desktop theme", async () => {
    const styles = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
    assert.match(styles, /@media \(min-width: 768px\)\s*\{\s*html body\.app-shell\.technician-dashboard-page #shared-sidebar #sidebar \.sidebar-close-btn\s*\{\s*display: none !important;/);
    assert.match(styles, /html\.theme-light body\.app-shell\.technician-dashboard-page \.main-container > main > \.page-section\.active\s*\{\s*border: 1px solid #edf1ee !important;\s*background: #ffffff !important;\s*box-shadow: none !important;/);
    assert.match(styles, /html\.theme-light body\.app-shell\.technician-dashboard-page \.main-container\.theme-light main :is\([\s\S]*?border-width: 1px !important;\s*border-color: #edf1ee !important;\s*box-shadow: none !important;/);
});

test("Technician light theme removes frame shadow and keeps report summaries responsive", async () => {
    const styles = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
    assert.match(styles, /html\.theme-light body\.app-shell\.technician-dashboard-page #shared-sidebar #sidebar\s*\{\s*box-shadow: none !important;/);
    assert.match(styles, /html\.theme-light body\.app-shell\.technician-dashboard-page \.main-container\.theme-light #new-reports :is\([\s\S]*?box-shadow: none !important;/);
    assert.match(styles, /@media \(max-width: 1023px\)\s*\{\s*html body\.app-shell\.technician-dashboard-page #new-reports \.maintenance-report-stats \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
});

test("Technician dashboard reveals the full app shell after startup initialization", async () => {
    const styles = await readFile(new URL("../public/css/technician-dashboard.css", import.meta.url), "utf8");
    const bootstrap = dashboardHtml.match(/<script>\s*\(\(\) => \{\s*const section = window\.location\.hash\.slice\(1\);[\s\S]*?<\/script>/)?.[0];
    assert.ok(bootstrap, "startup bootstrap should exist in the document head");
    assert.match(bootstrap, /dataset\.technicianDashboardStarting = 'true'/);
    assert.match(bootstrap, /requestAnimationFrame\(\(\) => \{\s*window\.requestAnimationFrame\(\(\) => \{\s*delete document\.documentElement\.dataset\.technicianDashboardStarting/);
    assert.match(styles, /data-technician-dashboard-starting\] body\.technician-dashboard-page > :not\(#technician-dashboard-startup\)\s*\{\s*visibility:\s*hidden !important;/);
    assert.match(dashboardHtml, /id="technician-dashboard-startup" role="status"/);
});

test("Periodic equipment refresh keeps the last rendered inventory visible", () => {
    const equipmentLoader = dashboardHtml.match(/async function loadTechnicianEquipmentAvailability\(\) \{[\s\S]*?\n        \}\n\n        function closeTechnicianAvailabilityHistory/)?.[0];
    assert.ok(equipmentLoader, "equipment loader should exist");
    assert.match(equipmentLoader, /const hasExistingRows = technicianAvailabilityState\.rows\.length > 0/);
    assert.match(equipmentLoader, /if \(!hasExistingRows\) \{\s*technicianAvailabilityState\.summaryAuthoritative = false;\s*body\.innerHTML = '<div class="tech-availability-empty">Loading equipment availability\.\.\.<\/div>';/);
    assert.match(equipmentLoader, /if \(hasExistingRows\) return;/);
    assert.match(dashboardHtml, /setInterval\(loadTechnicianEquipmentAvailability, 60000\)/);
});
