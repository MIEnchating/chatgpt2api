import { compileModule, sourceHandler } from "./source-fixtures.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { canAccessPath } from "../src/lib/auth-session.ts";

const exports = {};
vm.runInNewContext(compileModule("../src/lib/settings-navigation.ts"), {
  exports,
  require: name => name === "@/lib/auth-session" ? { canAccessPath } : new Proxy({}, { get: (_, key) => String(key) }),
});
const { personalSettingsSections, getSystemSettingsSections } = exports;
const session = (role, menuPaths = []) => ({ role, menuPaths });

test("settings navigation respects route access and administrator-only sections", () => {
  assert.equal(personalSettingsSections.length, 5);
  assert.equal(getSystemSettingsSections(session("user")).length, 0);
  const delegated = getSystemSettingsSections(session("user", ["/settings"]));
  assert.equal(delegated.length, 5);
  assert.ok(delegated.every(item => item.id !== "model-config"));
  assert.ok(delegated.every(item => item.id !== "model-groups"));
  assert.ok(delegated.every(item => !item.adminOnly));
  const admin = getSystemSettingsSections(session("admin"));
  assert.equal(admin.length, 10);
  assert.ok(admin.some(item => item.id === "model-groups" && item.href === "/settings#model-groups"));
  assert.equal(new Set(admin.map(item => item.id)).size, admin.length);
  assert.ok(admin.every(item => item.href.endsWith(`#${item.id}`)));
});

test("system settings fragments follow the sections allowed for the current account", () => {
  const resolve = sourceHandler("../src/app/settings/page.tsx", "settingsSectionFromHash");
  const admin = getSystemSettingsSections(session("admin"));
  const delegated = getSystemSettingsSections(session("user", ["/settings"]));
  for (const item of admin) assert.equal(resolve(`#${item.id}`, admin), item.id);
  assert.equal(resolve("#%E0%A4%A", [{ id: "config" }]), "config");
  assert.equal(resolve("#announcements", delegated), "config");
  assert.equal(resolve("#model-config", delegated), "config");
  assert.equal(resolve("#model-groups", delegated), "config");
  assert.equal(resolve("#model%2Dconfig", admin), "model-config");
  assert.equal(resolve("#database-connection", admin), "config");
  assert.equal(resolve("#image-storage-governance", admin), "media-storage-governance");
  for (const hash of ["", "#unknown", "#%E0%A4%A"]) assert.equal(resolve(hash, admin), "config");
});

test("personal settings fragments preserve direct links and include appearance", () => {
  const resolve = sourceHandler("../src/app/profile/page.tsx", "profileSectionFromHash");
  for (const item of personalSettingsSections) assert.equal(resolve(`#${item.id}`), item.id);
  for (const hash of ["", "#unknown", "#%E0%A4%A"]) assert.equal(resolve(hash), "account");
});
