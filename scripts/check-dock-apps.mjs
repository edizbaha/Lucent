// Self-check for src/lib/dockApps.ts (Node >= 23 strips the TypeScript types): node scripts/check-dock-apps.mjs
import assert from "node:assert/strict";
import { addItemToGroup, appIconCandidates, customAppIconKey, defaultSiteName, exeKey, findCustomAppIcon, findCustomAppIconFit, isWebUrl, moveId, newAppGroupId, newWebShortcutId, normalizeWebUrl, orderApps, removeItemFromGroup, resolveAppName, resolveImageExtension, stepVolume, webFaviconUrl } from "../src/lib/dockApps.ts";

// Volume step: wheel up = louder, clamped to 0..100, only 1 / 2 / 5.
assert.equal(stepVolume(40, -100, 5), 45);
assert.equal(stepVolume(40, 100, 2), 38);
assert.equal(stepVolume(98, -100, 5), 100);
assert.equal(stepVolume(1, 100, 5), 0);
assert.equal(stepVolume(0, 100, 1), 0);
assert.equal(stepVolume(100, -100, 1), 100);
assert.equal(stepVolume(50, 0, 5), 50);
assert.equal(stepVolume(50, -1, 7), 55); // unknown step -> 5
assert.equal(stepVolume(44.6, -1, 1), 46);

assert.equal(exeKey("C:\\Apps\\Spotify.exe"), "spotify");
assert.equal(exeKey("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic"), "microsoft.zunemusic");

// Order: saved ids first, the rest keep the backend order; max keeps the first N.
const apps = ["a", "b", "c", "d"].map((id) => ({ id }));
const ids = (list) => list.map((x) => x.id).join("");
assert.equal(ids(orderApps(apps, [])), "abcd");
assert.equal(ids(orderApps(apps, ["c", "a"])), "cabd");
assert.equal(ids(orderApps(apps, ["gone", "d"])), "dabc");
assert.equal(ids(orderApps(apps, ["c", "a"], 2)), "ca");
assert.equal(ids(orderApps(apps, [], 10)), "abcd");

assert.deepEqual(moveId(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
assert.deepEqual(moveId(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
assert.deepEqual(moveId(["a", "b"], 1, 9), ["a", "b"]);

// Custom app icons: extension fallback, candidate order, case-insensitive lookup.
assert.equal(resolveImageExtension({ name: "icon.PNG", type: "" }), "png");
assert.equal(resolveImageExtension({ name: "app.ico", type: "image/x-icon" }), "ico");
assert.equal(resolveImageExtension({ name: "photo.jpeg", type: "" }), "jpg");
assert.equal(resolveImageExtension({ name: "bad.svg", type: "image/svg+xml" }), null);

const sampleApp = {
  id: "C:\\Apps\\Foo.lnk",
  pinnedPath: "C:\\Apps\\Foo.lnk",
  launchPath: "C:\\Apps\\Foo.lnk",
  exePath: "C:\\Apps\\Foo.exe",
  iconKey: "C:\\Apps\\Foo.lnk",
};
assert.equal(customAppIconKey(sampleApp), "c:\\apps\\foo.lnk");
assert.deepEqual(appIconCandidates(sampleApp), ["c:\\apps\\foo.lnk", "c:\\apps\\foo.exe"]);
assert.equal(
  findCustomAppIcon({ "C:\\Apps\\Foo.EXE": "frame-99.png" }, appIconCandidates(sampleApp)),
  "frame-99.png",
);
assert.equal(findCustomAppIcon({}, appIconCandidates(sampleApp)), null);
assert.equal(findCustomAppIconFit({ "C:\\Apps\\Foo.EXE": "cover" }, appIconCandidates(sampleApp)), "cover");
assert.equal(findCustomAppIconFit({}, appIconCandidates(sampleApp)), "contain");

// App Group helpers: unique id, case-insensitive deduplication, removal.
const gid = newAppGroupId();
assert.ok(gid.startsWith("group-"));
let grp = { id: gid, name: "Tools", apps: [] };
grp = addItemToGroup(grp, { name: "Code", launchPath: "C:\\Apps\\Code.exe", iconKey: "C:\\Apps\\Code.exe" });
grp = addItemToGroup(grp, { name: "Code Dup", launchPath: "c:\\apps\\code.exe", iconKey: "c:\\apps\\code.exe" });
grp = addItemToGroup(grp, { name: "Git", launchPath: "C:\\Apps\\Git.exe", iconKey: "C:\\Apps\\Git.exe" });
assert.equal(grp.apps.length, 2);
grp = removeItemFromGroup(grp, "c:\\apps\\code.exe");
assert.equal(grp.apps.length, 1);
assert.equal(grp.apps[0].name, "Git");

// Web shortcut helpers: URL normalization, domain default name, favicon, scheme filtering.
assert.equal(normalizeWebUrl("youtube.com"), "https://youtube.com");
assert.equal(normalizeWebUrl("http://localhost:3000/test"), "http://localhost:3000/test");
assert.equal(normalizeWebUrl("javascript:alert(1)"), null);
assert.equal(normalizeWebUrl("not a url"), null);
assert.equal(defaultSiteName("https://www.github.com/edizbaha"), "github.com");
assert.equal(isWebUrl("https://github.com"), true);
assert.equal(isWebUrl("C:\\Apps\\Code.exe"), false);
assert.ok(webFaviconUrl("https://youtube.com")?.includes("youtube.com"));
assert.ok(newWebShortcutId().startsWith("web-"));
assert.equal(resolveAppName(sampleApp, { "C:\\Apps\\Foo.EXE": "My Foo" }, "Foo"), "My Foo");
assert.equal(resolveAppName(sampleApp, {}, "Foo"), "Foo");

console.log("dock apps: ok");
