import { test } from "node:test";
import assert from "node:assert/strict";
import { isNotifKind, kindsFor, NOTIF_KINDS } from "../src/lib/notificationKinds";

test("setiap jenis notifikasi punya kunci unik", () => {
  assert.equal(new Set(NOTIF_KINDS.map((k) => k.kind)).size, NOTIF_KINDS.length);
});

test("jenis yang ditampilkan mengikuti peran akun", () => {
  assert.equal(kindsFor(["PELAYAN"]).length, 10);
  assert.ok(kindsFor(["PELAYAN"]).every((k) => k.audience === "PELAYAN"));
  assert.ok(kindsFor(["PELAYAN"]).some((k) => k.kind === "LATIHAN_CATATAN" || k.kind === "LAGU_DIBAGIKAN"));
  assert.ok(kindsFor(["PELAYAN"]).some((k) => k.kind === "PELAYAN_ALERT")); // alert yang dipasang pelayan sendiri
  assert.ok(kindsFor(["SEMUA", "PELAYAN", "PENJADWAL", "PENGELOLA", "SUPERADMIN", "AKUN", "KELOMPOK", "ABSEN", "RUANGAN", "JEMAAT", "PENGURUS"]).length === NOTIF_KINDS.length);
  assert.deepEqual(kindsFor(["SEMUA"]).map((k) => k.kind), ["ULANG_TAHUN", "RENUNGAN", "ONLINE_H1"]);
  assert.deepEqual(kindsFor(["PENGELOLA"]).map((k) => k.kind), ["TUKAR_MASUK", "ORANG_BARU_DIPUTUSKAN"]); // Penjadwal dan Admin Tim
  assert.deepEqual(kindsFor(["JEMAAT"]).map((k) => k.kind), ["ORANG_BARU_DIAJUKAN"]); // Admin Jemaat dan Superadmin
  assert.deepEqual(kindsFor(["SUPERADMIN"]).map((k) => k.kind), ["CADANGAN_BULANAN"]);
  assert.deepEqual(kindsFor(["AKUN"]).map((k) => k.kind), ["PENDAFTARAN_BARU"]);
  assert.deepEqual(kindsFor(["RUANGAN"]).map((k) => k.kind), ["RUANGAN_H1", "RUANGAN_CATAT"]); // Admin Ruangan
  assert.deepEqual(kindsFor(["ABSEN"]).map((k) => k.kind), ["ABSEN_BELUM"]); // Petugas Absen
  assert.ok(kindsFor(["PELAYAN"]).some((k) => k.kind === "TUKAR_DITOLAK"));
  assert.equal(kindsFor([]).length, 0);
});

test("hanya jenis yang dikenal yang diterima", () => {
  assert.ok(isNotifKind("PELAYAN_H1"));
  assert.ok(isNotifKind("ULANG_TAHUN"));
  assert.ok(!isNotifKind("ASAL"));
});
