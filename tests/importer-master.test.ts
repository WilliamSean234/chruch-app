import { test } from "node:test";
import assert from "node:assert/strict";
import { Report, type Ctx, type Row } from "../src/lib/importer/common";
import { stageOrang, stagePelayanan, stageRuangan, stageTemplate, type MasterState } from "../src/lib/importer/master";
import type { GroupState } from "../src/lib/importer/groups";

const row = (n: number, v: Record<string, string>): Row => ({ n, v });

function setup() {
  const named = (id: string, name: string) => [name.toLowerCase(), { id, name, isNew: false }] as const;
  const st = {
    M: {
      positions: new Map([named("pos1", "Jemaat")]),
      cgs: new Map(), communities: new Map(),
      teams: new Map([named("t1", "Tim pemusik")]),
      rooms: new Map(), ministries: new Map(), persons: new Map(), templates: new Map(), leaders: new Set(),
    },
    W: {
      rooms: [], roomRevive: [], roomUpdates: [], ministries: [], ministryRevive: [], ministryUpdates: [], personMinistries: [], personCommunities: [],
      personUpdates: [], extraPositions: [], extraRemove: [], positionChanges: [], templates: [], templateRevive: [], slots: [], clearSlots: [],
    },
    credentials: [],
  } as unknown as MasterState;
  const rep = new Report();
  const ctx: Ctx = { u: { userId: "u", tenantId: "t", personId: null, roles: [], permissions: [] }, apply: false, rep };
  return { st, ctx, rep };
}

test("ruangan: lantai boleh kosong, harus angka bulat -5 sampai 99", () => {
  const { st, ctx, rep } = setup();
  stageRuangan(ctx, st, [
    row(4, { name: "401A", floor: "4", active: "" }),
    row(5, { name: "Aula", floor: "", active: "" }),
    row(6, { name: "Basement", floor: "-1", active: "" }),
    row(7, { name: "Atap", floor: "100", active: "" }),
    row(8, { name: "Lobi", floor: "dua", active: "" }),
  ]);
  const rooms = (st.W as unknown as { rooms: { name: string; floor: number | null }[] }).rooms;
  assert.deepEqual(rooms.map((r) => [r.name, r.floor]), [["401A", 4], ["Aula", null], ["Basement", -1]]);
  assert.equal(rep.get("Ruangan").errors.length, 2);
  assert.match(rep.get("Ruangan").errors[0].message, /Lantai/);
});

test("pelayanan: Khusus band Ya/Tidak, kosong = Tidak", () => {
  const { st, ctx, rep } = setup();
  stagePelayanan(ctx, st, [
    row(4, { team: "Tim pemusik", name: "Drum", rehearsal: "Ya", bandOnly: "Ya" }),
    row(5, { team: "Tim pemusik", name: "Singer", rehearsal: "Ya", bandOnly: "" }),
    row(6, { team: "Tim pemusik", name: "Piano", rehearsal: "Ya", bandOnly: "mungkin" }),
  ]);
  const list = (st.W as unknown as { ministries: { name: string; bandOnly: boolean }[] }).ministries;
  assert.deepEqual(list.map((m) => [m.name, m.bandOnly]), [["Drum", true], ["Singer", false]]);
  assert.equal(rep.get("Pelayanan").errors.length, 1);
});

test("orang: nama panggilan disimpan, maksimal 40 huruf", () => {
  const { st, ctx, rep } = setup();
  const base = { title: "", gender: "L", position: "Jemaat", cg: "", community: "", birth: "", origin: "", originChurch: "", ministries: "" };
  stageOrang(ctx, st, [
    row(4, { ...base, name: "Yosua Santoso", nickname: "Ko  Yosi" }),
    row(5, { ...base, name: "Maria Susanti", nickname: "" }),
    row(6, { ...base, name: "Daniel Tan", nickname: "x".repeat(41) }),
  ]);
  const byName = new Map([...st.M.persons.values()].map((p) => [p.name, p.data?.nickname]));
  assert.equal(byName.get("Yosua Santoso"), "Ko Yosi");
  assert.equal(byName.get("Maria Susanti"), null);
  assert.equal(byName.has("Daniel Tan"), false);
  assert.match(rep.get("Orang").errors[0].message, /Nama panggilan/);
});

test("orang yang sudah ada: pelayanan baru tetap ditambahkan, yang sudah dimiliki dilewati", () => {
  const { st, ctx, rep } = setup();
  const M = st.M as unknown as { persons: Map<string, unknown>; ministries: Map<string, unknown[]> };
  M.ministries.set("drum", [{ id: "m-drum", name: "Drum", isNew: false, teamId: "t1", rehearsal: true, deleted: false }]);
  M.ministries.set("singer", [{ id: "m-singer", name: "Singer", isNew: false, teamId: "t1", rehearsal: true, deleted: false }]);
  M.persons.set("budi", { id: "p1", name: "Budi", key: "budi", isNew: false, cgId: null, hasUser: false, ministryIds: new Set(["m-drum"]) });
  const base = { title: "", gender: "L", position: "Jemaat", cg: "", community: "", birth: "", origin: "", originChurch: "", nickname: "" };
  stageOrang(ctx, st, [
    row(4, { ...base, name: "Budi", ministries: "Drum, Singer" }), // Drum sudah ada, Singer baru
    row(5, { ...base, name: "Budi", ministries: "Drum" }), // tidak ada yang baru
  ]);
  const added = (st.W as unknown as { personMinistries: { personId: string; ministryId: string }[] }).personMinistries;
  assert.deepEqual(added, [{ personId: "p1", ministryId: "m-singer" }]);
  assert.equal(rep.get("Orang").created, 1);
  assert.equal(rep.get("Orang").skipped, 1);
});

test("baris hanya-pelayanan (dari kuesioner): orang harus sudah ada, jangan membuat orang baru", () => {
  const { st, ctx, rep } = setup();
  const M = st.M as unknown as { persons: Map<string, unknown>; ministries: Map<string, unknown[]> };
  M.ministries.set("drum", [{ id: "m-drum", name: "Drum", isNew: false, teamId: "t1", rehearsal: true, deleted: false }]);
  M.persons.set("budi", { id: "p1", name: "Budi", key: "budi", isNew: false, cgId: null, hasUser: false, ministryIds: new Set() });
  const only = { title: "", nickname: "", birth: "", gender: "", position: "", cg: "", community: "", origin: "", originChurch: "", addOnly: "1" };
  stageOrang(ctx, st, [row(4, { ...only, name: "Budi", ministries: "Drum" }), row(5, { ...only, name: "Orang Asing", ministries: "Drum" })]);
  const w = st.W as unknown as { personMinistries: unknown[] };
  assert.equal(w.personMinistries.length, 1);
  assert.equal(rep.get("Orang").created, 1);
  assert.equal(rep.get("Orang").errors.length, 1);
  assert.match(rep.get("Orang").errors[0].message, /belum ada di data Orang/);
});

// ───────── kolom baru dan mode perbarui ─────────
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const M_ = (st: MasterState) => st.M as unknown as Any;
const W_ = (st: MasterState) => st.W as unknown as Any;
const ORANG = { title: "", nickname: "", birth: "", gender: "L", position: "Jemaat", cg: "", community: "", origin: "", originChurch: "", ministries: "", extraPositions: "" };
const person = (o: Any = {}) => ({
  id: "p1", name: "Budi", key: "budi", isNew: false, cgId: "cg1", hasUser: false, ministryIds: new Set(), title: null, nickname: "Ko Budi", birth: null, gender: "L",
  positionId: "pos1", extraIds: new Set(), origin: "DALAM", originChurch: null, communityIds: new Set(), ...o,
});

test("orang baru: posisi tambahan boleh banyak, yang salah ketik ditolak, dan kelompok terhubung disiapkan", () => {
  const { st, ctx, rep } = setup();
  M_(st).positions.set("pendeta", { id: "pos2", name: "Pendeta", isNew: false });
  M_(st).positions.set("pembina", { id: "pos3", name: "Pembina", isNew: false });
  stageOrang(ctx, st, [
    row(4, { ...ORANG, name: "Andi", extraPositions: "Pendeta, Pembina, Jemaat" }), // Jemaat = posisi utama, diabaikan
    row(5, { ...ORANG, name: "Bima", extraPositions: "Tidak Ada" }),
  ]);
  const w = W_(st);
  assert.deepEqual(w.extraPositions.map((x: Any) => x.positionId), ["pos2", "pos3"]);
  assert.deepEqual(w.positionChanges[0].after, ["pos1", "pos2", "pos3"]);
  assert.equal(rep.get("Orang").created, 1);
  assert.match(rep.get("Orang").errors[0].message, /Posisi tambahan "Tidak Ada"/);
});

test("mode perbarui: orang yang sudah ada diisi ulang, sel kosong tidak menghapus, yang sama dilewati", () => {
  const { st, ctx, rep } = setup();
  ctx.update = true;
  M_(st).positions.set("pendeta", { id: "pos2", name: "Pendeta", isNew: false });
  M_(st).cgs.set("cg darmo", { id: "cg2", name: "CG Darmo", isNew: false });
  M_(st).persons.set("budi", person());
  stageOrang(ctx, st, [
    row(4, { ...ORANG, name: "Budi", title: "Pdt.", birth: "1990-04-12", position: "Pendeta", cg: "CG Darmo", extraPositions: "Jemaat" }),
    row(5, { ...ORANG, name: "Budi", title: "Pdt.", birth: "1990-04-12", position: "Pendeta", cg: "CG Darmo" }), // sudah sama setelah baris 4
  ]);
  const u = W_(st).personUpdates[0].data;
  assert.equal(u.title, "Pdt.");
  assert.equal(u.positionId, "pos2");
  assert.equal(u.cgGroupId, "cg2");
  assert.ok(u.birthDate instanceof Date);
  assert.equal("nickname" in u, false); // sel kosong tidak menghapus panggilan
  assert.deepEqual(W_(st).extraPositions.map((x: Any) => x.positionId), ["pos1"]); // posisi lama jadi tambahan lewat file
  assert.equal(rep.get("Orang").updated, 1);
  assert.equal(rep.get("Orang").skipped, 1);
  assert.match(rep.get("Orang").notes[0].message, /Posisi: Jemaat → Pendeta/);
});

test("mode perbarui: leader CG tidak dipindah CG-nya, dan posisi utama yang ada di tambahan dilepas dari tambahan", () => {
  const { st, ctx, rep } = setup();
  ctx.update = true;
  M_(st).cgs.set("cg darmo", { id: "cg2", name: "CG Darmo", isNew: false });
  M_(st).positions.set("pendeta", { id: "pos2", name: "Pendeta", isNew: false });
  M_(st).leaders = new Set(["cg1|p1"]);
  M_(st).persons.set("budi", person());
  M_(st).persons.set("sari", person({ id: "p2", name: "Sari", key: "sari", cgId: null, extraIds: new Set(["pos2"]) }));
  stageOrang(ctx, st, [row(4, { ...ORANG, name: "Budi", cg: "CG Darmo" }), row(5, { ...ORANG, name: "Sari", position: "Pendeta" })]);
  assert.match(rep.get("Orang").errors[0].message, /leader CG lain/);
  assert.deepEqual(W_(st).extraRemove, [{ personId: "p2", positionId: "pos2" }]);
  assert.equal(rep.get("Orang").updated, 1);
});

test("tanpa mode perbarui, orang yang sudah ada tidak diubah", () => {
  const { st, ctx, rep } = setup();
  M_(st).persons.set("budi", person());
  stageOrang(ctx, st, [row(4, { ...ORANG, name: "Budi", title: "Pdt." })]);
  assert.equal(W_(st).personUpdates.length, 0);
  assert.equal(rep.get("Orang").skipped, 1);
});

test("ruangan: Di luar gedung tersimpan; mode perbarui mengubah lantai dan penanda, ruangan online dilewati", () => {
  const { st, ctx, rep } = setup();
  stageRuangan(ctx, st, [row(4, { name: "Gedung B", floor: "", active: "", external: "Ya" }), row(5, { name: "Aula", floor: "", active: "", external: "mungkin" })]);
  assert.equal(W_(st).rooms[0].isExternal, true);
  assert.equal(rep.get("Ruangan").errors.length, 1);

  const b = setup();
  b.ctx.update = true;
  M_(b.st).rooms.set("401a", { id: "r1", name: "401A", isNew: false, active: true, floor: 4, external: false, online: false });
  M_(b.st).rooms.set("online", { id: "r2", name: "Online", isNew: false, active: true, floor: null, external: false, online: true });
  stageRuangan(b.ctx, b.st, [
    row(4, { name: "401A", floor: "5", active: "", external: "Ya" }),
    row(5, { name: "Online", floor: "1", active: "", external: "" }),
    row(6, { name: "401A", floor: "5", active: "", external: "" }), // dobel di file
  ]);
  assert.deepEqual(W_(b.st).roomUpdates[0].data, { floor: 5, isExternal: true });
  assert.equal(b.rep.get("Ruangan").updated, 1);
  assert.equal(b.rep.get("Ruangan").skipped, 1);
  assert.match(b.rep.get("Ruangan").errors[0].message, /dua kali/);
});

test("pelayanan: mode perbarui mengubah wajib latihan dan khusus band yang diisi; sel kosong dibiarkan", () => {
  const { st, ctx, rep } = setup();
  ctx.update = true;
  M_(st).ministries.set("drum", [{ id: "m-drum", name: "Drum", isNew: false, teamId: "t1", rehearsal: false, bandOnly: false, deleted: false }]);
  stagePelayanan(ctx, st, [row(4, { team: "Tim pemusik", name: "Drum", rehearsal: "Ya", bandOnly: "" })]);
  assert.deepEqual(W_(st).ministryUpdates[0].data, { rehearsalRequiredDefault: true });
  assert.equal(rep.get("Pelayanan").updated, 1);
});

const TPL_BASE = { name: "Ibadah Minggu I", pattern: "Mingguan", day: "Minggu", nth: "", start: "07:00", dur: "", room: "Ruang A", mode: "", community: "", skip: "", audience: "", locked: "", owner: "", schedulerEdit: "" };
const tplSetup = () => {
  const b = setup();
  M_(b.st).rooms.set("ruang a", { id: "r1", name: "Ruang A", isNew: false, active: true, floor: null, external: false, online: false });
  M_(b.st).communities.set("pemuda", { id: "c1", name: "Pemuda", isNew: false });
  const cur = { weekday: 0, recurrence: "WEEKLY", ordinal: null, skipOrdinals: [], startTime: "07:00", durationMin: 120, roomId: "r1", mode: "COUNT", communityId: null, audience: [], locked: false, ownerGroupId: null, schedulerCanEdit: false, isOnline: false };
  M_(b.st).templates.set("ibadah minggu i", { id: "t1", name: "Ibadah Minggu I", isNew: false, slots: new Map(), mode: "COUNT", reused: false, cur });
  const gs = { groups: new Map([["panitia", { id: "g9", name: "Panitia", deleted: false }]]) } as unknown as GroupState;
  return { ...b, gs, cur };
};

test("template: mode perbarui mengubah jam dan minggu dilewati; kolom kosong dibiarkan", () => {
  const { st, ctx, rep, gs } = tplSetup();
  ctx.update = true;
  stageTemplate(ctx, st, [row(4, { ...TPL_BASE, start: "08:00", skip: "5" })], gs);
  assert.deepEqual(W_(st).templateRevive[0].data, { startTime: "08:00", skipOrdinals: [5] });
  assert.equal(rep.get("TemplateAcara").updated, 1);
});

test("template: yang dikunci atau online dilewati; minggu dilewati hanya untuk Mingguan; Penjadwal boleh ubah butuh kelompok", () => {
  const { st, ctx, rep, gs, cur } = tplSetup();
  ctx.update = true;
  cur.locked = true;
  stageTemplate(ctx, st, [row(4, { ...TPL_BASE, start: "08:00" })], gs);
  assert.equal(rep.get("TemplateAcara").skipped, 1);
  cur.locked = false;
  stageTemplate(ctx, st, [row(5, { ...TPL_BASE, pattern: "Bulanan", nth: "2", skip: "1" }), row(6, { ...TPL_BASE, schedulerEdit: "Ya" }), row(7, { ...TPL_BASE, owner: "Tidak Ada" })], gs);
  const errs = rep.get("TemplateAcara").errors.map((e) => e.message);
  assert.ok(errs[0].includes("hanya untuk pola Mingguan"));
  assert.ok(errs[1].includes("butuh Kelompok pengelola"));
  assert.ok(errs[2].includes("belum ada"));
  assert.equal(W_(st).templateRevive.length, 0);
});

test("template baru: kelompok pengelola, penjadwal boleh ubah, dikunci, khusus komunitas, dan minggu dilewati tersimpan", () => {
  const { st, ctx, rep, gs } = tplSetup();
  stageTemplate(ctx, st, [row(4, { ...TPL_BASE, name: "Fellowship", owner: "Panitia", schedulerEdit: "Ya", locked: "Ya", audience: "Pemuda", skip: "2, terakhir" })], gs);
  const t = W_(st).templates[0];
  assert.equal(t.ownerGroupId, "g9");
  assert.equal(t.schedulerCanEdit, true);
  assert.equal(t.locked, true);
  assert.deepEqual(t.audienceCommunityIds, ["c1"]);
  assert.deepEqual(t.skipOrdinals, [2, 5]);
  assert.equal(rep.get("TemplateAcara").created, 1);
});
