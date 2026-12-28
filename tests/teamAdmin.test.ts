import test from "node:test";
import assert from "node:assert/strict";
import { adminKindsOfRole, adminTeamPermissions, canRetirePenjadwal, isAdminTeam, teamsOfKinds } from "../src/lib/teamAdmin";
import { isElevatedPosition } from "../src/lib/groupRules";

const teams = [
  { id: "ebm", name: "Tim EBM" }, { id: "ush", name: "Usher" }, { id: "paw", name: "Penatalayan ibadah" }, { id: "mus", name: "Tim pemusik" }, { id: "pan", name: "Panitia" },
];

test("Admin Tim Usher dan PAW boleh mengubah acara; Admin Tim EBM tidak", () => {
  const ush = adminTeamPermissions(["USHER"]);
  for (const p of ["assignment.write", "event.write", "event.publish", "template.write", "attendance.write", "rehearsal.write"]) assert.ok(ush.includes(p), p);
  const ebm = adminTeamPermissions(["EBM"]);
  assert.ok(ebm.includes("assignment.write"));
  for (const p of ["event.write", "event.publish", "template.write", "attendance.write", "rehearsal.write"]) assert.ok(!ebm.includes(p), p);
  assert.deepEqual(adminTeamPermissions([]), []);
});

test("Merangkap Usher dan EBM: tetap mendapat hak ubah acara dari Usher", () => {
  assert.ok(adminTeamPermissions(["EBM", "USHER"]).includes("event.write"));
});

test("Jabatan Admin Tim memetakan ke tim yang sesuai; PAW juga mencakup tim pemusik", () => {
  assert.deepEqual(teamsOfKinds(teams, ["USHER"]), ["ush"]);
  assert.deepEqual(teamsOfKinds(teams, ["EBM"]), ["ebm"]);
  assert.deepEqual(teamsOfKinds(teams, ["PIMPINAN"]).sort(), ["mus", "paw"]);
  assert.deepEqual(teamsOfKinds(teams, []), []);
});

test("isAdminTeam menolak nilai lain", () => {
  assert.ok(isAdminTeam("EBM")); assert.ok(!isAdminTeam("PW")); assert.ok(!isAdminTeam(null));
});

test("Jabatan Admin Tim termasuk jabatan berhak khusus (hanya Pengelola Kelompok yang boleh memberi)", () => {
  const base = { name: "Admin Tim Petugas Usher", canSchedule: false, canWriteMinutes: false, canFinalize: false, canManageMembers: false, canScheduleEvents: false };
  assert.ok(isElevatedPosition({ ...base, adminTeam: "USHER" }));
  assert.ok(!isElevatedPosition({ ...base, adminTeam: null }));
});

test("Role Penjadwal lama hanya dicabut dari pemegang jabatan Usher atau PAW", () => {
  assert.ok(canRetirePenjadwal(["USHER"])); assert.ok(canRetirePenjadwal(["PIMPINAN", "USHER"]));
  assert.ok(!canRetirePenjadwal([])); assert.ok(!canRetirePenjadwal(["EBM"]));
});

test("Role Admin Tim lama dipetakan ke jabatan sesuai timnya", () => {
  assert.deepEqual(adminKindsOfRole([{ teamName: "Usher" }]), { kinds: ["USHER"], complete: true });
  assert.deepEqual(adminKindsOfRole([{ teamName: "Penatalayan ibadah" }]), { kinds: ["PIMPINAN"], complete: true });
  assert.deepEqual(adminKindsOfRole([{ teamName: "Tim pemusik" }]), { kinds: ["PIMPINAN"], complete: true });
  assert.deepEqual(adminKindsOfRole([{ teamName: "Tim EBM" }]), { kinds: ["EBM"], complete: true });
});

test("Admin Tim semua tim mendapat ketiga jabatan; tim lain membuat role lama tetap", () => {
  assert.deepEqual([...adminKindsOfRole([{ teamName: null }]).kinds].sort(), ["EBM", "PIMPINAN", "USHER"]);
  assert.equal(adminKindsOfRole([{ teamName: "Tim publikasi" }]).complete, false);
  assert.equal(adminKindsOfRole([{ teamName: "Usher" }, { teamName: "Tim publikasi" }]).complete, false);
  assert.equal(adminKindsOfRole([]).complete, false);
});
