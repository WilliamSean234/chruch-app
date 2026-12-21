import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_ACCESS, canTab, cleanAccess, importSheets, mergeAccess } from "../src/lib/settingsAccessRules";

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
