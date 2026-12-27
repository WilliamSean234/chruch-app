import test from "node:test";
import assert from "node:assert/strict";
import { editableEbmTeamIds, requireEbmEdit } from "../src/lib/ebmAccess";
import type { AuthUser } from "../src/lib/rbac";

const ebm = { id: "ebm1", name: "Tim EBM", eventId: null };
const mk = (roles: AuthUser["roles"]) => ({ userId: "u", tenantId: "t", personId: "p", roles, permissions: [] }) as unknown as AuthUser;
const adminEbm = mk([{ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: "ebm1" }]);
const adminUsher = mk([{ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: "ush1" }]);
const penjadwal = mk([{ code: "PENJADWAL", isSuperadmin: false, teamTypeId: null }]);
const anggota = mk([{ code: "PELAYAN", isSuperadmin: false, teamTypeId: null }]);
const sa = mk([{ code: "SUPERADMIN", isSuperadmin: true, teamTypeId: null }]);

test("Admin Tim EBM boleh mengatur tim EBM-nya", async () => {
  assert.deepEqual(await editableEbmTeamIds(adminEbm), { all: false, ids: ["ebm1"] });
  await requireEbmEdit(adminEbm, ebm);
});

test("Superadmin dan Admin Tim semua tim boleh mengatur semua tim EBM", async () => {
  assert.equal((await editableEbmTeamIds(sa)).all, true);
  assert.equal((await editableEbmTeamIds(mk([{ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: null }]))).all, true);
});

test("Anggota EBM biasa, Penjadwal, dan Admin Tim Usher hanya melihat tim EBM", async () => {
  for (const u of [anggota, penjadwal, adminUsher]) {
    assert.deepEqual(await editableEbmTeamIds(u), { all: false, ids: u === adminUsher ? ["ush1"] : [] });
    await assert.rejects(() => requireEbmEdit(u, ebm), /Admin Tim Petugas EBM/);
  }
});

test("Tim non-EBM tidak dibatasi aturan EBM", async () => {
  await requireEbmEdit(anggota, { id: "ush1", name: "Usher", eventId: null });
});

test("Sesi latihan tidak bisa diatur akun yang hanya mengurus tim EBM", async () => {
  const { canManageRehearsals } = await import("../src/lib/ebmAccess");
  const withPerm = (roles: AuthUser["roles"]) => ({ ...mk(roles), permissions: ["rehearsal.write"] }) as AuthUser;
  assert.equal(await canManageRehearsals(withPerm([{ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: "ebm1" }])), false);
  assert.equal(await canManageRehearsals(withPerm([{ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: "ush1" }])), true);
  assert.equal(await canManageRehearsals(withPerm([{ code: "PENJADWAL", isSuperadmin: false, teamTypeId: null }])), true);
  assert.equal(await canManageRehearsals(mk([{ code: "ADMIN_TIM", isSuperadmin: false, teamTypeId: "ush1" }])), false); // tanpa izin latihan
});
