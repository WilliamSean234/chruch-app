import test from "node:test";
import assert from "node:assert/strict";
import { sidebarGroups } from "../src/lib/navGroups";

const nav = (...keys: string[]) => keys.map((key) => ({ key }));

test("sidebarGroups: menu dikelompokkan menurut kegunaannya dan urutan kelompok tetap", () => {
  const g = sidebarGroups(nav("pengaturan", "kalender", "orang", "jadwal", "renungan", "lagu", "notifikasi"));
  assert.deepEqual(g.map((x) => x.title), ["UTAMA", "PELAYANAN", "JEMAAT", "ADMINISTRASI"]);
  assert.deepEqual(g[0]!.items.map((x) => x.key), ["kalender", "renungan", "notifikasi"]);
  assert.deepEqual(g[1]!.items.map((x) => x.key), ["jadwal", "lagu"]);
});

test("sidebarGroups: kelompok tanpa menu berizin disembunyikan", () => {
  const g = sidebarGroups(nav("kalender", "renungan", "ruangan", "notifikasi"));
  assert.deepEqual(g.map((x) => x.title), ["UTAMA", "PELAYANAN"]);
});

test("sidebarGroups: menu baru yang belum dikelompokkan tetap tampil di bawah tanpa judul", () => {
  const g = sidebarGroups(nav("kalender", "menubaru"));
  assert.deepEqual(g.map((x) => x.title), ["UTAMA", null]);
  assert.deepEqual(g[1]!.items.map((x) => x.key), ["menubaru"]);
});
