import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_ACCESS, canTab, cleanAccess, importSheets, mergeAccess, registrationRolesAllowed } from "../src/lib/settingsAccessRules";

test("cleanAccess membuang nilai tak dikenal, duplikat, dan sheet Akun", () => {
  const a = cleanAccess({ tabs: ["impor", "impor", "akun", 5], sheets: ["Orang", "Orang", "Akun", "Foo"] });
  assert.deepEqual(a, { tabs: ["impor"], sheets: ["Orang"] });
  assert.deepEqual(cleanAccess(null), { tabs: [], sheets: [] });
  assert.deepEqual(cleanAccess("x"), { tabs: [], sheets: [] });
});

test("akses beberapa role digabung", () => {
  const m = mergeAccess([{ tabs: ["impor"], sheets: ["Orang", "CGLeader"] }, { tabs: ["impor", "profil"], sheets: ["Ruangan"] }]);
  assert.equal(canTab(m, "profil"), true);
  assert.deepEqual(importSheets(m), ["Ruangan", "Orang", "CGLeader"]);
});

test("sheet tidak berlaku tanpa tab Impor data", () => {
  assert.deepEqual(importSheets(mergeAccess([{ tabs: ["profil"], sheets: ["Orang"] }])), []);
  assert.equal(canTab(mergeAccess([]), "impor"), false);
});

test("Superadmin boleh semua sheet termasuk Akun", () => {
  assert.equal(canTab(ALL_ACCESS, "impor"), true);
  assert.ok(importSheets(ALL_ACCESS).includes("Akun"));
  assert.equal(importSheets(ALL_ACCESS).length, 11);
});

test("Permintaan daftar bisa diberikan, tetapi pemegangnya hanya boleh memberi role Pelayan atau tanpa role", () => {
  assert.deepEqual(cleanAccess({ tabs: ["daftar", "akun"], sheets: [] }), { tabs: ["daftar"], sheets: [] });
  assert.equal(canTab(mergeAccess([{ tabs: ["daftar"], sheets: [] }]), "daftar"), true);
  assert.equal(registrationRolesAllowed([]), true);
  assert.equal(registrationRolesAllowed(["PELAYAN"]), true);
  assert.equal(registrationRolesAllowed(["PELAYAN", "PENJADWAL"]), false);
  assert.equal(registrationRolesAllowed(["PETUGAS_ABSEN"]), false);
  assert.equal(registrationRolesAllowed(["SUPERADMIN"]), false);
});

test("tab Cadangan data dan Log aktivitas bisa diberikan, tab Kelola akun dan Akses tidak", () => {
  const a = cleanAccess({ tabs: ["cadangan", "log", "akun", "akses", "daftar"], sheets: [] });
  assert.deepEqual(a.tabs, ["cadangan", "log", "daftar"]);
});
