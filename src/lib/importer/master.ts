import { randomInt, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { nameKey } from "../names";
import { chg, isYesNo, k, parseDate, parseInt0, parseTime, splitList, val, yes, type Credential, type Ctx, type Row } from "./common";
import type { GroupState } from "./groups";

export type Named = { id: string; name: string; isNew: boolean; deleted?: boolean; revive?: boolean };
export type RoomRec = Named & { active: boolean; floor: number | null; external: boolean; online: boolean };
export type MinRec = Named & { teamId: string; rehearsal: boolean; bandOnly: boolean };
export type PersonRec = {
  id: string; name: string; key: string; isNew: boolean; cgId: string | null; hasUser: boolean; ministryIds: Set<string>;
  title: string | null; nickname: string | null; birth: string | null; gender: string; positionId: string; extraIds: Set<string>;
  origin: string; originChurch: string | null; communityIds: Set<string>;
  data?: Prisma.PersonCreateManyInput; // hanya untuk orang baru
};
/** Isi template yang sudah ada di database (untuk mode perbarui). */
export type TplCur = {
  weekday: number; recurrence: string; ordinal: number | null; skipOrdinals: number[]; startTime: string; durationMin: number; roomId: string;
  mode: string; communityId: string | null; audience: string[]; locked: boolean; ownerGroupId: string | null; schedulerCanEdit: boolean; isOnline: boolean;
};
export type TplRec = Named & { slots: Map<string, { count: number; rehearsal: boolean }>; mode: "COUNT" | "NAMES"; reused: boolean; cur?: TplCur };

export type Master = {
  positions: Map<string, Named>;
  cgs: Map<string, Named>;
  communities: Map<string, Named>;
  teams: Map<string, Named>;
  rooms: Map<string, RoomRec>;
  ministries: Map<string, MinRec[]>; // kunci: nama pelayanan (bisa sama di beda tim)
  persons: Map<string, PersonRec>; // kunci: nameKey
  templates: Map<string, TplRec>;
  emails: Set<string>;
  roleIds: Map<string, string>;
  leaders: Set<string>; // pasangan "cgId|personId" yang sudah ada
};

type W = {
  positions: Prisma.PersonPositionCreateManyInput[]; positionRevive: string[];
  cgs: Prisma.CgGroupCreateManyInput[]; cgRevive: string[];
  communities: Prisma.CommunityCreateManyInput[]; communityRevive: string[];
  teams: Prisma.TeamTypeCreateManyInput[]; teamRevive: string[];
  rooms: Prisma.RoomCreateManyInput[]; roomRevive: { id: string; active: boolean; floor: number | null; external: boolean }[]; roomUpdates: { id: string; data: Prisma.RoomUpdateInput }[];
  ministries: Prisma.MinistryCreateManyInput[]; ministryRevive: { id: string; rehearsal: boolean; bandOnly: boolean }[]; ministryUpdates: { id: string; data: Prisma.MinistryUpdateInput }[];
  personUpdates: { id: string; data: Prisma.PersonUncheckedUpdateInput }[];
  extraPositions: Prisma.PersonExtraPositionCreateManyInput[]; extraRemove: { personId: string; positionId: string }[];
  positionChanges: { personId: string; before: string[]; after: string[] }[]; // posisi gereja berubah: kelompok yang terhubung ikut disesuaikan setelah simpan
  personMinistries: Prisma.PersonMinistryCreateManyInput[];
  personCommunities: Prisma.PersonCommunityCreateManyInput[];
  cgUpdates: Map<string, string>; // personId (yang sudah ada) → cgId
  leaders: Prisma.CgLeaderCreateManyInput[];
  users: Prisma.UserCreateManyInput[]; userRoles: Prisma.UserRoleCreateManyInput[];
  templates: Prisma.EventTemplateCreateManyInput[]; templateRevive: { id: string; data: Prisma.EventTemplateUncheckedUpdateInput }[];
  slots: Prisma.EventTemplateSlotCreateManyInput[]; clearSlots: string[];
};

export type MasterState = { M: Master; W: W; credentials: Credential[] };

const GENDER: Record<string, "L" | "P"> = { l: "L", p: "P", laki: "L", "laki laki": "L", pria: "L", perempuan: "P", wanita: "P" };
const DAYS: Record<string, number> = { minggu: 0, ahad: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, sabtu: 6 };
const ROLE_MAP: Record<string, { code: string; label: string }> = {
  penjadwal: { code: "PENJADWAL", label: "Penjadwal" },
  "admin tim": { code: "ADMIN_TIM", label: "Admin Tim" },
  "admin jemaat": { code: "ADMIN_JEMAAT", label: "Admin Jemaat" },
  "admin ruangan": { code: "ADMIN_RUANGAN", label: "Admin Ruangan" },
  "penulis renungan": { code: "PENULIS_RENUNGAN", label: "Penulis Renungan" },
  "petugas absen": { code: "PETUGAS_ABSEN", label: "Petugas Absen" },
  pelayan: { code: "PELAYAN", label: "Pelayan" },
};
const PW_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const genPassword = () => Array.from({ length: 10 }, () => PW_CHARS[randomInt(PW_CHARS.length)]).join("");

const find = <T extends Named>(m: Map<string, T>, name: string) => {
  const e = m.get(k(name));
  return e && !e.deleted ? e : undefined;
};

/** Muat data yang sudah ada supaya sheet bisa dicocokkan dan data dobel dilewati. */
export async function loadMaster(tenantId: string): Promise<MasterState> {
  const [pos, cgs, comms, teams, rooms, mins, persons, tpls, users, roles, pm, leaders] = await Promise.all([
    prisma.personPosition.findMany({ where: { tenantId } }),
    prisma.cgGroup.findMany({ where: { tenantId } }),
    prisma.community.findMany({ where: { tenantId } }),
    prisma.teamType.findMany({ where: { tenantId, eventId: null } }),
    prisma.room.findMany({ where: { tenantId } }),
    prisma.ministry.findMany({ where: { tenantId, teamType: { eventId: null } } }),
    prisma.person.findMany({
      where: { tenantId, deletedAt: null },
      select: {
        id: true, name: true, nameKey: true, cgGroupId: true, user: { select: { id: true } }, title: true, nickname: true, birthDate: true, gender: true, positionId: true,
        origin: true, originChurch: true, extraPositions: { select: { positionId: true } }, communities: { select: { communityId: true } },
      },
    }),
    prisma.eventTemplate.findMany({ where: { tenantId }, include: { slots: true } }),
    prisma.user.findMany({ where: { tenantId }, select: { email: true } }),
    prisma.role.findMany({ where: { tenantId }, select: { id: true, code: true } }),
    prisma.personMinistry.findMany({ where: { person: { tenantId, deletedAt: null } }, select: { personId: true, ministryId: true } }),
    prisma.cgLeader.findMany({ where: { cgGroup: { tenantId } }, select: { cgGroupId: true, personId: true } }),
  ]);
  const named = <T extends { id: string; name: string; deletedAt: Date | null }>(rows: T[]) =>
    new Map(rows.map((r) => [k(r.name), { id: r.id, name: r.name, isNew: false, deleted: !!r.deletedAt } satisfies Named]));

  const M: Master = {
    positions: named(pos), cgs: named(cgs), communities: named(comms), teams: named(teams),
    rooms: new Map(rooms.map((r) => [k(r.name), { id: r.id, name: r.name, isNew: false, deleted: !!r.deletedAt, active: r.isActive, floor: r.floor, external: r.isExternal, online: r.isOnline }])),
    ministries: new Map(),
    persons: new Map(),
    templates: new Map(),
    emails: new Set(users.map((x) => x.email.toLowerCase())),
    roleIds: new Map(roles.map((r) => [r.code, r.id])),
    leaders: new Set(leaders.map((l) => `${l.cgGroupId}|${l.personId}`)),
  };
  for (const m of mins) {
    const list = M.ministries.get(k(m.name)) ?? [];
    list.push({ id: m.id, name: m.name, isNew: false, deleted: !!m.deletedAt, teamId: m.teamTypeId, rehearsal: m.rehearsalRequiredDefault, bandOnly: m.bandOnly });
    M.ministries.set(k(m.name), list);
  }
  const pmBy = new Map<string, Set<string>>();
  for (const x of pm) pmBy.set(x.personId, (pmBy.get(x.personId) ?? new Set()).add(x.ministryId));
  for (const p of persons) {
    if (M.persons.has(p.nameKey)) continue;
    M.persons.set(p.nameKey, {
      id: p.id, name: p.name, key: p.nameKey, isNew: false, cgId: p.cgGroupId, hasUser: !!p.user, ministryIds: pmBy.get(p.id) ?? new Set(),
      title: p.title, nickname: p.nickname, birth: p.birthDate ? p.birthDate.toISOString().slice(0, 10) : null, gender: p.gender, positionId: p.positionId,
      extraIds: new Set(p.extraPositions.map((x) => x.positionId)), origin: p.origin, originChurch: p.originChurch, communityIds: new Set(p.communities.map((x) => x.communityId)),
    });
  }
  for (const t of tpls) {
    const slots = new Map<string, { count: number; rehearsal: boolean }>();
    for (const s of t.slots) {
      const cur = slots.get(s.ministryId);
      if (cur) cur.count++;
      else slots.set(s.ministryId, { count: 1, rehearsal: s.rehearsalRequired });
    }
    M.templates.set(k(t.name), {
      id: t.id, name: t.name, isNew: false, deleted: !!t.deletedAt, slots, mode: t.attendanceModeDefault === "NAMES" ? "NAMES" : "COUNT", reused: false,
      cur: {
        weekday: t.weekday, recurrence: t.recurrence, ordinal: t.ordinal, skipOrdinals: t.skipOrdinals, startTime: t.startTime, durationMin: t.durationMin, roomId: t.roomId,
        mode: t.attendanceModeDefault, communityId: t.attendanceCommunityId, audience: t.audienceCommunityIds, locked: t.locked, ownerGroupId: t.ownerGroupId, schedulerCanEdit: t.schedulerCanEdit, isOnline: t.isOnline,
      },
    });
  }
  const W: W = {
    positions: [], positionRevive: [], cgs: [], cgRevive: [], communities: [], communityRevive: [], teams: [], teamRevive: [], rooms: [], roomRevive: [], roomUpdates: [],
    ministries: [], ministryRevive: [], ministryUpdates: [], personUpdates: [], extraPositions: [], extraRemove: [], positionChanges: [],
    personMinistries: [], personCommunities: [], cgUpdates: new Map(), leaders: [], users: [], userRoles: [],
    templates: [], templateRevive: [], slots: [], clearSlots: [],
  };
  return { M, W, credentials: [] };
}

type EnsureArgs = { ctx: Ctx; sheet: string; row: number; name: string; map: Map<string, Named>; max: number; label: string };
/** Ambil-atau-buat satu entri bernama. Mengembalikan entri baru, atau undefined bila sudah ada / tidak valid. */
function ensure({ ctx, sheet, row, name, map, max, label }: EnsureArgs): Named | undefined {
  const { rep } = ctx;
  rep.seen(sheet);
  const nm = name.trim().replace(/\s+/g, " ");
  if (nm.length > max) { rep.err(sheet, row, `${label} "${nm.slice(0, 30)}…" terlalu panjang (maks ${max} huruf).`); return; }
  const cur = map.get(k(nm));
  if (cur && !cur.deleted) { rep.skip(sheet, row, `${label} "${nm}" sudah ada.`); return; }
  if (cur?.deleted) { cur.deleted = false; cur.revive = true; rep.ok(sheet); return cur; } // hidupkan lagi yang pernah dihapus
  const e: Named = { id: randomUUID(), name: nm, isNew: true };
  map.set(k(nm), e);
  rep.ok(sheet);
  return e;
}

export function findMinistry(M: Master, name: string): { rec?: MinRec; err?: string } {
  const list = (M.ministries.get(k(name)) ?? []).filter((m) => !m.deleted);
  if (!list.length) return { err: `Pelayanan "${name}" belum ada (cek ejaan atau isi sheet Pelayanan).` };
  if (list.length > 1) {
    const teams = new Map([...M.teams.values()].map((t) => [t.id, t.name]));
    return { err: `Pelayanan "${name}" ada di beberapa tim (${list.map((m) => teams.get(m.teamId) ?? "?").join(", ")}), jadi tidak jelas yang mana.` };
  }
  return { rec: list[0] };
}

export function stagePilihan(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const t = ctx.u.tenantId;
  let sortPos = 1000, sortTeam = 1000;
  const put = (e: Named | undefined, revive: string[], create: (x: Named) => void) => { if (!e) return; if (e.revive) revive.push(e.id); else create(e); };
  for (const r of rows) {
    const base = { ctx, sheet: "Pilihan", row: r.n, max: 80 };
    if (r.v.position) put(ensure({ ...base, name: r.v.position, map: M.positions, label: "Posisi" }), W.positionRevive, (e) => W.positions.push({ id: e.id, tenantId: t, name: e.name, sortOrder: sortPos++ }));
    if (r.v.cg) put(ensure({ ...base, name: r.v.cg, map: M.cgs, label: "Kelompok CG" }), W.cgRevive, (e) => W.cgs.push({ id: e.id, tenantId: t, name: e.name }));
    if (r.v.community) put(ensure({ ...base, name: r.v.community, map: M.communities, label: "Komunitas" }), W.communityRevive, (e) => W.communities.push({ id: e.id, tenantId: t, name: e.name }));
    if (r.v.team) put(ensure({ ...base, name: r.v.team, map: M.teams, label: "Tim" }), W.teamRevive, (e) => W.teams.push({ id: e.id, tenantId: t, name: e.name, sortOrder: sortTeam++ }));
  }
}

export function stagePelayanan(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const { rep, u } = ctx;
  const seen = new Set<string>();
  let sort = 1000;
  for (const r of rows) {
    rep.seen("Pelayanan");
    const team = find(M.teams, r.v.team);
    const name = r.v.name.trim().replace(/\s+/g, " ");
    if (!r.v.team || !name) { rep.err("Pelayanan", r.n, "Tim dan nama pelayanan wajib diisi."); continue; }
    if (!team) { rep.err("Pelayanan", r.n, `Tim "${r.v.team}" belum ada. Tambahkan di sheet Pilihan, atau cek ejaannya.`); continue; }
    if (name.length > 80) { rep.err("Pelayanan", r.n, "Nama pelayanan terlalu panjang (maks 80 huruf)."); continue; }
    if (!isYesNo(r.v.rehearsal)) { rep.err("Pelayanan", r.n, `"Wajib latihan" harus Ya atau Tidak (isinya "${r.v.rehearsal}").`); continue; }
    const key = `${team.id}|${k(name)}`;
    if (seen.has(key)) { rep.err("Pelayanan", r.n, `"${name}" muncul dua kali di tim ${team.name}.`); continue; }
    seen.add(key);
    const list = M.ministries.get(k(name)) ?? [];
    const same = list.find((m) => m.teamId === team.id);
    const rehearsal = yes(r.v.rehearsal, false);
    if (!isYesNo(r.v.bandOnly)) { rep.err("Pelayanan", r.n, `"Khusus band" harus Ya atau Tidak (isinya "${r.v.bandOnly}").`); continue; }
    const bandOnly = yes(r.v.bandOnly, false); // posisi band tidak dipakai di ibadah No Band
    if (same && !same.deleted) {
      if (!ctx.update || same.isNew) { rep.skip("Pelayanan", r.n, `"${name}" di ${team.name} sudah ada.`); continue; }
      const ch: string[] = [];
      const data: Prisma.MinistryUpdateInput = {};
      if (r.v.rehearsal.trim() && rehearsal !== same.rehearsal) { ch.push(chg("Wajib latihan", same.rehearsal, rehearsal)); data.rehearsalRequiredDefault = rehearsal; same.rehearsal = rehearsal; }
      if (val(r, "bandOnly") && bandOnly !== same.bandOnly) { ch.push(chg("Khusus band", same.bandOnly, bandOnly)); data.bandOnly = bandOnly; same.bandOnly = bandOnly; }
      if (!ch.length) { rep.skip("Pelayanan", r.n, `"${name}" di ${team.name} sudah sama.`); continue; }
      W.ministryUpdates.push({ id: same.id, data });
      rep.upd("Pelayanan", r.n, `${name} (${team.name}) — ${ch.join("; ")}`);
      continue;
    }
    if (same?.deleted) { same.deleted = false; same.rehearsal = rehearsal; same.bandOnly = bandOnly; W.ministryRevive.push({ id: same.id, rehearsal, bandOnly }); rep.ok("Pelayanan"); continue; }
    const rec: MinRec = { id: randomUUID(), name, isNew: true, teamId: team.id, rehearsal, bandOnly };
    M.ministries.set(k(name), [...list, rec]);
    W.ministries.push({ id: rec.id, tenantId: u.tenantId, teamTypeId: team.id, name, rehearsalRequiredDefault: rehearsal, bandOnly, sortOrder: sort++ });
    rep.ok("Pelayanan");
  }
}

export function stageRuangan(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const { rep } = ctx;
  const done = new Set<string>(); // ruangan yang sudah ada dan sudah diproses di file ini (mode perbarui)
  for (const r of rows) {
    if (!isYesNo(r.v.active)) { rep.seen("Ruangan"); rep.err("Ruangan", r.n, `"Aktif" harus Ya atau Tidak (isinya "${r.v.active}").`); continue; }
    const ext = val(r, "external");
    if (!isYesNo(ext)) { rep.seen("Ruangan"); rep.err("Ruangan", r.n, `"Di luar gedung" harus Ya atau Tidak (isinya "${ext}"). Kosong = Tidak.`); continue; }
    let floor: number | null = null; // kosong = belum diisi
    const fs = r.v.floor.trim();
    if (fs) {
      const n = /^-?\d+(\.0+)?$/.test(fs) ? Number(fs) : NaN;
      if (!Number.isInteger(n) || n < -5 || n > 99) { rep.seen("Ruangan"); rep.err("Ruangan", r.n, `Lantai harus angka bulat -5 sampai 99 (isinya "${r.v.floor}"). Kosongkan bila belum diketahui.`); continue; }
      floor = n;
    }
    const nm = r.v.name.trim().replace(/\s+/g, " ");
    const cur = M.rooms.get(k(nm));
    if (ctx.update && cur && !cur.deleted && !cur.isNew) {
      rep.seen("Ruangan");
      if (cur.online) { rep.skip("Ruangan", r.n, `Ruangan "${cur.name}" (online) diatur otomatis oleh aplikasi.`); continue; }
      if (done.has(k(nm))) { rep.err("Ruangan", r.n, `Ruangan "${cur.name}" muncul dua kali di file.`); continue; }
      done.add(k(nm));
      const ch: string[] = [];
      const data: Prisma.RoomUpdateInput = {};
      if (floor !== null && floor !== cur.floor) { ch.push(chg("Lantai", cur.floor, floor)); data.floor = floor; cur.floor = floor; }
      if (r.v.active.trim() && yes(r.v.active, true) !== cur.active) { const a = yes(r.v.active, true); ch.push(chg("Aktif", cur.active, a)); data.isActive = a; cur.active = a; }
      if (ext && yes(ext, false) !== cur.external) { const e = yes(ext, false); ch.push(chg("Di luar gedung", cur.external, e)); data.isExternal = e; cur.external = e; }
      if (!ch.length) { rep.skip("Ruangan", r.n, `Ruangan "${cur.name}" sudah sama.`); continue; }
      W.roomUpdates.push({ id: cur.id, data });
      rep.upd("Ruangan", r.n, `${cur.name} — ${ch.join("; ")}`);
      continue;
    }
    const e = ensure({ ctx, sheet: "Ruangan", row: r.n, name: r.v.name, map: M.rooms, max: 80, label: "Ruangan" });
    if (!e) continue;
    const active = yes(r.v.active, true);
    const external = yes(ext, false);
    Object.assign(e, { active, floor, external, online: false } satisfies Omit<RoomRec, keyof Named>);
    if (e.revive) W.roomRevive.push({ id: e.id, active, floor, external });
    else W.rooms.push({ id: e.id, tenantId: ctx.u.tenantId, name: e.name, floor, isActive: active, isExternal: external });
  }
}

/** Tambahkan pelayanan ke orang yang sudah ada (hanya menambah, tidak mencabut). Dipakai juga oleh baris Orang yang namanya sudah terdaftar. */
function addMinistries(ctx: Ctx, st: MasterState, p: PersonRec, mins: MinRec[], row: number): boolean {
  const add = mins.filter((m) => !p.ministryIds.has(m.id));
  if (!add.length) return false;
  for (const m of add) { p.ministryIds.add(m.id); st.W.personMinistries.push({ personId: p.id, ministryId: m.id }); }
  ctx.rep.note("Orang", row, `${p.name}: pelayanan ${add.map((x) => x.name).join(", ")} ditambahkan.`);
  return true;
}

/** Baris "hanya pelayanan" (dari kuesioner: orang yang hanya muncul di tab anggota tim): orangnya harus sudah ada. */
function stageMinistriesOnly(ctx: Ctx, st: MasterState, r: Row) {
  const { rep } = ctx;
  rep.seen("Orang");
  const name = r.v.name.trim().replace(/\s+/g, " ");
  const p = st.M.persons.get(nameKey(name));
  if (!p) { rep.err("Orang", r.n, `"${name}" belum ada di data Orang. Isi dulu di tab 1 kuesioner (atau tambahkan di aplikasi), lalu unggah lagi.`); return; }
  const errs: string[] = [];
  const mins: MinRec[] = [];
  for (const m of splitList(r.v.ministries)) { const f = findMinistry(st.M, m); if (f.rec) mins.push(f.rec); else errs.push(f.err!); }
  if (errs.length) { rep.err("Orang", r.n, errs.join(" ")); return; }
  if (addMinistries(ctx, st, p, mins, r.n)) rep.ok("Orang");
  else rep.skip("Orang", r.n, `${p.name} sudah punya pelayanan itu.`);
}

type OrangFile = {
  title: string; nickname: string; birth: string | null; gender: "L" | "P"; position: Named; cg?: Named; origin: "DALAM" | "LUAR" | null; originChurch: string;
  comms: Named[]; extras: Named[]; mins: MinRec[];
};

/**
 * Mode perbarui untuk orang yang sudah ada: isian diisi ulang dari file, sel kosong tidak menghapus apa pun.
 * Komunitas, pelayanan, dan posisi tambahan hanya bertambah. Nama (kunci pencocokan) dan akun tidak diubah.
 */
function updateOrang(ctx: Ctx, st: MasterState, p: PersonRec, r: Row, f: OrangFile) {
  const { M, W } = st;
  const { rep } = ctx;
  const nameOf = (m: Map<string, Named>, id: string | null) => (id ? [...m.values()].find((x) => x.id === id)?.name ?? "?" : null);
  const ch: string[] = [];
  const data: Prisma.PersonUncheckedUpdateInput = {};
  if (f.title && f.title !== (p.title ?? "")) { ch.push(chg("Gelar", p.title, f.title)); data.title = f.title; p.title = f.title; }
  if (f.nickname && f.nickname !== (p.nickname ?? "")) { ch.push(chg("Panggilan", p.nickname, f.nickname)); data.nickname = f.nickname; p.nickname = f.nickname; }
  if (f.birth && f.birth !== p.birth) { ch.push(chg("Tanggal lahir", p.birth, f.birth)); data.birthDate = new Date(`${f.birth}T00:00:00Z`); p.birth = f.birth; }
  if (f.gender !== p.gender) { ch.push(chg("JK", p.gender, f.gender)); data.gender = f.gender; p.gender = f.gender; }
  const before = [p.positionId, ...p.extraIds];
  if (f.position.id !== p.positionId) {
    ch.push(chg("Posisi", nameOf(M.positions, p.positionId), f.position.name));
    data.positionId = f.position.id;
    p.positionId = f.position.id;
    if (p.extraIds.delete(f.position.id)) W.extraRemove.push({ personId: p.id, positionId: f.position.id }); // sudah jadi posisi utama
  }
  const addX = f.extras.filter((x) => x.id !== p.positionId && !p.extraIds.has(x.id));
  if (addX.length) {
    for (const x of addX) { p.extraIds.add(x.id); W.extraPositions.push({ personId: p.id, positionId: x.id }); }
    ch.push(`Posisi tambahan: + ${addX.map((x) => x.name).join(", ")}`);
  }
  if (f.cg && f.cg.id !== p.cgId) {
    const leads = [...M.leaders].some((x) => x.endsWith(`|${p.id}`) && !x.startsWith(`${f.cg!.id}|`));
    if (leads) { rep.err("Orang", r.n, `${p.name} leader CG lain, jadi CG-nya tidak bisa dipindah dari impor. Ubah dulu di aplikasi.`); return; }
    ch.push(chg("Kelompok CG", nameOf(M.cgs, p.cgId), f.cg.name));
    data.cgGroupId = f.cg.id;
    p.cgId = f.cg.id;
  }
  if (f.origin) {
    const church = f.origin === "LUAR" ? f.originChurch : null;
    if (f.origin !== p.origin || church !== p.originChurch) {
      ch.push(chg("Asal", p.origin === "LUAR" ? `Luar (${p.originChurch ?? "-"})` : "Dalam", f.origin === "LUAR" ? `Luar (${church})` : "Dalam"));
      data.origin = f.origin;
      data.originChurch = church;
      p.origin = f.origin;
      p.originChurch = church;
    }
  }
  const addC = f.comms.filter((c) => !p.communityIds.has(c.id));
  if (addC.length) {
    for (const c of addC) { p.communityIds.add(c.id); W.personCommunities.push({ personId: p.id, communityId: c.id }); }
    ch.push(`Komunitas: + ${addC.map((c) => c.name).join(", ")}`);
  }
  const addM = f.mins.filter((m) => !p.ministryIds.has(m.id));
  if (addM.length) {
    for (const m of addM) { p.ministryIds.add(m.id); W.personMinistries.push({ personId: p.id, ministryId: m.id }); }
    ch.push(`Pelayanan: + ${addM.map((m) => m.name).join(", ")}`);
  }
  if (!ch.length) { rep.skip("Orang", r.n, `${p.name} sudah sama.`); return; }
  if (Object.keys(data).length) W.personUpdates.push({ id: p.id, data });
  const after = [p.positionId, ...p.extraIds];
  if (before.join() !== after.join()) W.positionChanges.push({ personId: p.id, before, after });
  rep.upd("Orang", r.n, `${p.name} — ${ch.join("; ")}`);
}

export function stageOrang(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const { rep, u } = ctx;
  const now = new Date();
  for (const r of rows) {
    if (r.v.addOnly) { stageMinistriesOnly(ctx, st, r); continue; }
    rep.seen("Orang");
    const name = r.v.name.trim().replace(/\s+/g, " ");
    const errs: string[] = [];
    if (!name) errs.push("Nama wajib diisi.");
    if (name.length > 120) errs.push("Nama terlalu panjang (maks 120 huruf).");
    if (r.v.title.length > 20) errs.push("Gelar terlalu panjang (maks 20 huruf).");
    const nickname = r.v.nickname.trim().replace(/\s+/g, " ");
    if (nickname.length > 40) errs.push("Nama panggilan terlalu panjang (maks 40 huruf).");
    const gender = GENDER[k(r.v.gender).replace(/-/g, " ")];
    if (!gender) errs.push(`JK harus L atau P (isinya "${r.v.gender}").`);
    const position = r.v.position ? find(M.positions, r.v.position) : undefined;
    if (!r.v.position) errs.push("Posisi di gereja wajib diisi.");
    else if (!position) errs.push(`Posisi "${r.v.position}" belum ada (cek ejaan atau isi sheet Pilihan).`);
    let cg: Named | undefined;
    if (r.v.cg) { cg = find(M.cgs, r.v.cg); if (!cg) errs.push(`Kelompok CG "${r.v.cg}" belum ada.`); }
    const comms: Named[] = [];
    for (const c of splitList(r.v.community)) { const e = find(M.communities, c); if (e) comms.push(e); else errs.push(`Komunitas "${c}" belum ada.`); }
    const mins: MinRec[] = [];
    for (const m of splitList(r.v.ministries)) { const f = findMinistry(M, m); if (f.rec) mins.push(f.rec); else errs.push(f.err!); }
    const extras: Named[] = []; // posisi tambahan (selain posisi utama)
    for (const x of splitList(val(r, "extraPositions"))) {
      const e = find(M.positions, x);
      if (!e) errs.push(`Posisi tambahan "${x}" belum ada (cek ejaan atau isi sheet Pilihan).`);
      else if (e.id !== position?.id && !extras.some((y) => y.id === e.id)) extras.push(e);
    }
    if (extras.length > 7) errs.push("Posisi paling banyak 8 (1 utama dan 7 tambahan).");
    let birth: Date | null = null;
    if (r.v.birth) {
      const d = parseDate(r.v.birth);
      if (!d) errs.push(`Tanggal lahir "${r.v.birth}" tidak terbaca (pakai format 1990-04-12).`);
      else { birth = new Date(`${d}T00:00:00Z`); if (birth > now) errs.push("Tanggal lahir ada di masa depan."); }
    }
    const o = k(r.v.origin);
    if (o && !["dalam", "luar"].includes(o)) errs.push(`Asal harus Dalam atau Luar (isinya "${r.v.origin}").`);
    const origin = o === "luar" ? "LUAR" : "DALAM";
    if (origin === "LUAR" && !r.v.originChurch) errs.push("Orang dari luar wajib punya Gereja asal.");
    const key = nameKey(name);
    const dup = M.persons.get(key);
    if (dup && !errs.length) {
      if (dup.isNew) errs.push("Nama ini muncul dua kali di file (nama yang sama setelah gelar dibuang).");
      else if (ctx.update) { updateOrang(ctx, st, dup, r, { title: r.v.title.trim(), nickname, birth: birth ? birth.toISOString().slice(0, 10) : null, gender: gender!, position: position!, cg, origin: o ? origin : null, originChurch: r.v.originChurch.trim(), comms, extras, mins }); continue; }
      else if (addMinistries(ctx, st, dup, mins, r.n)) { rep.ok("Orang"); continue; } // orang sudah ada: pelayanan baru tetap ditambahkan
      else { rep.skip("Orang", r.n, `${name} sudah ada di data.`); continue; }
    }
    if (errs.length) { rep.err("Orang", r.n, errs.join(" ")); continue; }

    const id = randomUUID();
    const rec: PersonRec = {
      id, name, key, isNew: true, cgId: cg?.id ?? null, hasUser: false, ministryIds: new Set(mins.map((m) => m.id)),
      title: r.v.title || null, nickname: nickname || null, birth: birth ? birth.toISOString().slice(0, 10) : null, gender: gender!, positionId: position!.id,
      extraIds: new Set(extras.map((x) => x.id)), origin, originChurch: origin === "LUAR" ? r.v.originChurch : null, communityIds: new Set(comms.map((c) => c.id)),
      data: { id, tenantId: u.tenantId, name, nameKey: key, title: r.v.title || null, nickname: nickname || null, birthDate: birth, gender: gender!, positionId: position!.id, cgGroupId: cg?.id ?? null, origin, originChurch: origin === "LUAR" ? r.v.originChurch : null },
    };
    M.persons.set(key, rec);
    for (const c of comms) W.personCommunities.push({ personId: id, communityId: c.id });
    for (const m of new Set(mins.map((x) => x.id))) W.personMinistries.push({ personId: id, ministryId: m });
    for (const x of extras) W.extraPositions.push({ personId: id, positionId: x.id });
    W.positionChanges.push({ personId: id, before: [], after: [position!.id, ...extras.map((x) => x.id)] }); // masuk kelompok yang terhubung dengan posisinya
    rep.ok("Orang");
  }
}

export function stageCgLeader(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const { rep } = ctx;
  const cgName = (id: string) => [...M.cgs.values()].find((c) => c.id === id)?.name ?? "CG lain";
  const seen = new Set<string>();
  for (const r of rows) {
    rep.seen("CGLeader");
    const cg = find(M.cgs, r.v.cg);
    if (!r.v.cg || !r.v.person) { rep.err("CGLeader", r.n, "Kelompok CG dan nama leader wajib diisi."); continue; }
    if (!cg) { rep.err("CGLeader", r.n, `Kelompok CG "${r.v.cg}" belum ada.`); continue; }
    const p = M.persons.get(nameKey(r.v.person));
    if (!p) { rep.err("CGLeader", r.n, `"${r.v.person}" belum ada di data Orang.`); continue; }
    const pair = `${cg.id}|${p.id}`;
    if (seen.has(pair)) { rep.err("CGLeader", r.n, `${p.name} dobel sebagai leader ${cg.name}.`); continue; }
    seen.add(pair);
    if (M.leaders.has(pair)) { rep.skip("CGLeader", r.n, `${p.name} sudah menjadi leader ${cg.name}.`); continue; }
    if (p.cgId && p.cgId !== cg.id) { rep.err("CGLeader", r.n, `${p.name} anggota ${cgName(p.cgId)}, bukan ${cg.name}. Leader harus anggota CG-nya.`); continue; }
    if (!p.cgId) {
      p.cgId = cg.id;
      if (p.isNew && p.data) p.data.cgGroupId = cg.id; else W.cgUpdates.set(p.id, cg.id);
      rep.note("CGLeader", r.n, `${p.name} otomatis dimasukkan sebagai anggota ${cg.name}.`);
    }
    W.leaders.push({ cgGroupId: cg.id, personId: p.id });
    rep.ok("CGLeader");
  }
}

export async function stageAkun(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const { rep, u, apply } = ctx;
  const mailInFile = new Set<string>();
  for (const r of rows) {
    rep.seen("Akun");
    const p = M.persons.get(nameKey(r.v.person));
    const email = r.v.email.trim().toLowerCase();
    const errs: string[] = [];
    if (!r.v.person) errs.push("Nama orang wajib diisi.");
    else if (!p) errs.push(`"${r.v.person}" belum ada di data Orang.`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push(`Email "${r.v.email}" tidak valid.`);
    else if (M.emails.has(email) || mailInFile.has(email)) errs.push(`Email ${email} sudah dipakai akun lain.`);
    const roles: { code: string; label: string }[] = [];
    for (const x of splitList(r.v.role)) {
      const kx = k(x);
      if (["tanpa role", "-", "anggota", "tanpa"].includes(kx)) continue;
      if (kx === "superadmin") { errs.push("Superadmin tidak dibuat lewat impor. Buat manual dari halaman Orang."); continue; }
      const m = ROLE_MAP[kx];
      if (!m) { errs.push(`Role "${x}" tidak dikenal (pilih: Penjadwal, Admin Tim, Admin Jemaat, Admin Ruangan, Penulis Renungan, Petugas Absen, Pelayan, atau Tanpa role).`); continue; }
      if (!M.roleIds.has(m.code)) { errs.push(`Role ${m.label} belum ada di sistem. Jalankan seed.`); continue; }
      roles.push(m);
    }
    let team: Named | undefined;
    if (roles.some((x) => x.code === "ADMIN_TIM")) {
      if (!r.v.team) errs.push("Admin Tim wajib mengisi kolom Tim yang dikelola.");
      else { team = find(M.teams, r.v.team); if (!team) errs.push(`Tim "${r.v.team}" belum ada.`); }
    }
    if (p?.hasUser && !errs.length) { rep.skip("Akun", r.n, `${p.name} sudah punya akun.`); continue; }
    if (errs.length) { rep.err("Akun", r.n, errs.join(" ")); continue; }

    const userId = randomUUID();
    const password = genPassword();
    const passwordHash = apply ? await bcrypt.hash(password, 10) : "preview";
    W.users.push({ id: userId, tenantId: u.tenantId, email, passwordHash, personId: p!.id, mustChangePassword: true });
    for (const ro of roles) W.userRoles.push({ userId, roleId: M.roleIds.get(ro.code)!, teamTypeId: ro.code === "ADMIN_TIM" ? team!.id : null });
    p!.hasUser = true;
    M.emails.add(email);
    mailInFile.add(email);
    if (apply) st.credentials.push({ name: p!.name, email, password, role: roles.map((x) => x.label).join(", ") || "Anggota" });
    rep.ok("Akun");
  }
}

const DAY_LABEL = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const patternLabel = (recurrence: string, ordinal: number | null) => (recurrence === "MONTHLY_NTH" ? `Bulanan, minggu ke-${ordinal === 5 ? "terakhir" : ordinal}` : "Mingguan");
const ordinalLabel = (xs: number[]) => (xs.length ? xs.map((n) => (n === 5 ? "terakhir" : n)).join(", ") : "tidak ada");

export function stageTemplate(ctx: Ctx, st: MasterState, rows: Row[], gs?: GroupState) {
  const { M, W } = st;
  const { rep, u } = ctx;
  const done = new Set<string>(); // template yang sudah ada dan sudah diproses di file ini (mode perbarui)
  for (const r of rows) {
    rep.seen("TemplateAcara");
    const name = r.v.name.trim().replace(/\s+/g, " ");
    const errs: string[] = [];
    if (!name) errs.push("Nama template wajib diisi.");
    if (name.length > 80) errs.push("Nama template terlalu panjang (maks 80 huruf).");
    const pat = k(r.v.pattern);
    const recurrence = pat === "mingguan" ? "WEEKLY" : pat === "bulanan" ? "MONTHLY_NTH" : null;
    if (!recurrence) errs.push(`Pola harus Mingguan atau Bulanan (isinya "${r.v.pattern}").`);
    const weekday = DAYS[k(r.v.day).replace(/[^a-z]/g, "")];
    if (weekday === undefined) errs.push(`Hari "${r.v.day}" tidak dikenal (Minggu, Senin, ... Sabtu).`);
    let ordinal: number | null = null;
    if (recurrence === "MONTHLY_NTH") {
      const raw = k(r.v.nth);
      ordinal = raw === "terakhir" ? 5 : parseInt0(raw);
      if (!ordinal || ordinal < 1 || ordinal > 5) errs.push("Pola Bulanan butuh Minggu ke- (1–4, atau 5 = terakhir).");
    }
    const start = parseTime(r.v.start);
    if (!start) errs.push(`Jam mulai "${r.v.start}" tidak terbaca (contoh 09:30).`);
    let dur = 120;
    if (r.v.dur) { const d = parseInt0(r.v.dur); if (d === null || d < 15 || d > 720) errs.push("Durasi harus 15–720 menit."); else dur = d; }
    const room = r.v.room ? find(M.rooms, r.v.room) : undefined;
    if (!r.v.room) errs.push("Ruangan wajib diisi."); else if (!room) errs.push(`Ruangan "${r.v.room}" belum ada.`); else if (!room.active) errs.push(`Ruangan ${room.name} sedang nonaktif.`);
    const mk = k(r.v.mode);
    if (mk && !["jumlah saja", "per nama"].includes(mk)) errs.push(`Mode kehadiran harus "Jumlah saja" atau "Per nama".`);
    const mode = mk === "per nama" ? "NAMES" : "COUNT";
    let comm: Named | undefined;
    if (r.v.community) { comm = find(M.communities, r.v.community); if (!comm) errs.push(`Komunitas "${r.v.community}" belum ada.`); }

    // kolom tambahan (boleh kosong; kosong = tidak diisi)
    let skipOrdinals: number[] | null = null;
    const skipRaw = val(r, "skip");
    if (skipRaw) {
      if (recurrence === "MONTHLY_NTH") errs.push("Minggu dilewati hanya untuk pola Mingguan.");
      else {
        const list = splitList(skipRaw).map((x) => (k(x) === "terakhir" ? 5 : parseInt0(x)));
        if (list.some((n) => !n || n < 1 || n > 5)) errs.push(`Minggu dilewati harus angka 1–4, atau 5 / "terakhir" (isinya "${skipRaw}"). Pisahkan dengan koma.`);
        else skipOrdinals = [...new Set(list as number[])].sort((x, y) => x - y);
      }
    }
    let audience: string[] | null = null;
    const audRaw = val(r, "audience");
    if (audRaw) {
      const ids: string[] = [];
      for (const c of splitList(audRaw)) { const e = find(M.communities, c); if (e) ids.push(e.id); else errs.push(`Komunitas "${c}" belum ada.`); }
      audience = [...new Set(ids)];
    }
    const lockedRaw = val(r, "locked");
    if (!isYesNo(lockedRaw)) errs.push(`"Dikunci" harus Ya atau Tidak (isinya "${lockedRaw}").`);
    const ownerRaw = val(r, "owner");
    const owner = ownerRaw ? gs?.groups.get(k(ownerRaw)) : undefined;
    if (ownerRaw && (!owner || owner.deleted)) errs.push(`Kelompok pengelola "${ownerRaw}" belum ada (cek ejaan atau isi sheet KelompokRapat).`);
    const editRaw = val(r, "schedulerEdit");
    if (!isYesNo(editRaw)) errs.push(`"Penjadwal boleh ubah" harus Ya atau Tidak (isinya "${editRaw}").`);

    const cur = M.templates.get(k(name));
    if (cur && !cur.deleted && !errs.length) {
      const c = cur.cur;
      if (!ctx.update || cur.isNew || !c) {
        rep.skip("TemplateAcara", r.n, cur.isNew ? `Template "${name}" muncul dua kali di file.` : `Template "${name}" sudah ada.`);
        continue;
      }
      if (done.has(k(name))) { rep.err("TemplateAcara", r.n, `Template "${name}" muncul dua kali di file.`); continue; }
      done.add(k(name));
      if (c.isOnline) { rep.skip("TemplateAcara", r.n, `Template "${cur.name}" (online) diatur di aplikasi, jadi dilewati.`); continue; }
      if (c.locked) { rep.skip("TemplateAcara", r.n, `Template "${cur.name}" dikunci Superadmin, jadi tidak diubah. Buka kuncinya di aplikasi dulu.`); continue; }
      if (editRaw && yes(editRaw, false) && !owner && !c.ownerGroupId) { rep.err("TemplateAcara", r.n, `"Penjadwal boleh ubah" butuh Kelompok pengelola. Isi kolom itu dulu.`); continue; }

      const ch: string[] = [];
      const data: Prisma.EventTemplateUncheckedUpdateInput = {};
      const roomName = (id: string) => [...M.rooms.values()].find((x) => x.id === id)?.name ?? "?";
      const commName = (id: string | null) => (id ? [...M.communities.values()].find((x) => x.id === id)?.name ?? "?" : null);
      if (weekday !== c.weekday) { ch.push(chg("Hari", DAY_LABEL[c.weekday], DAY_LABEL[weekday!])); data.weekday = weekday!; c.weekday = weekday!; }
      const newOrdinal = recurrence === "MONTHLY_NTH" ? ordinal : null;
      if (recurrence !== c.recurrence || newOrdinal !== c.ordinal) {
        ch.push(chg("Pola", patternLabel(c.recurrence, c.ordinal), patternLabel(recurrence!, newOrdinal)));
        data.recurrence = recurrence!; data.ordinal = newOrdinal;
        if (recurrence === "MONTHLY_NTH" && c.skipOrdinals.length) { data.skipOrdinals = []; c.skipOrdinals = []; }
        c.recurrence = recurrence!; c.ordinal = newOrdinal;
      }
      if (start !== c.startTime) { ch.push(chg("Jam mulai", c.startTime, start)); data.startTime = start!; c.startTime = start!; }
      if (r.v.dur.trim() && dur !== c.durationMin) { ch.push(chg("Durasi", c.durationMin, dur)); data.durationMin = dur; c.durationMin = dur; }
      if (room!.id !== c.roomId) { ch.push(chg("Ruangan", roomName(c.roomId), room!.name)); data.roomId = room!.id; c.roomId = room!.id; }
      if (mk && mode !== c.mode) { ch.push(chg("Mode kehadiran", c.mode === "NAMES" ? "Per nama" : "Jumlah saja", mode === "NAMES" ? "Per nama" : "Jumlah saja")); data.attendanceModeDefault = mode; c.mode = mode; }
      if (comm && comm.id !== c.communityId) { ch.push(chg("Komunitas daftar nama", commName(c.communityId), comm.name)); data.attendanceCommunityId = comm.id; c.communityId = comm.id; }
      if (skipOrdinals && skipOrdinals.join() !== c.skipOrdinals.join()) { ch.push(chg("Minggu dilewati", ordinalLabel(c.skipOrdinals), ordinalLabel(skipOrdinals))); data.skipOrdinals = skipOrdinals; c.skipOrdinals = skipOrdinals; }
      if (audience && [...audience].sort().join() !== [...c.audience].sort().join()) { ch.push(chg("Khusus komunitas", c.audience.map((x) => commName(x)).join(", "), audience.map((x) => commName(x)).join(", "))); data.audienceCommunityIds = audience; c.audience = audience; }
      if (owner && owner.id !== c.ownerGroupId) { ch.push(`Kelompok pengelola: ${owner.name}`); data.ownerGroupId = owner.id; c.ownerGroupId = owner.id; }
      if (editRaw && yes(editRaw, false) !== c.schedulerCanEdit) { const e = yes(editRaw, false); ch.push(chg("Penjadwal boleh ubah", c.schedulerCanEdit, e)); data.schedulerCanEdit = e; c.schedulerCanEdit = e; }
      if (lockedRaw && yes(lockedRaw, false) !== c.locked) { const l = yes(lockedRaw, false); ch.push(chg("Dikunci", c.locked, l)); data.locked = l; c.locked = l; }
      if (!ch.length) { rep.skip("TemplateAcara", r.n, `Template "${cur.name}" sudah sama.`); continue; }
      cur.mode = c.mode === "NAMES" ? "NAMES" : "COUNT";
      W.templateRevive.push({ id: cur.id, data });
      rep.upd("TemplateAcara", r.n, `${cur.name} — ${ch.join("; ")}`);
      continue;
    }
    if (editRaw && yes(editRaw, false) && !owner && !errs.length) errs.push(`"Penjadwal boleh ubah" butuh Kelompok pengelola. Isi kolom itu dulu.`);
    if (errs.length) { rep.err("TemplateAcara", r.n, errs.join(" ")); continue; }

    const data = {
      name, weekday: weekday!, recurrence: recurrence!, ordinal, startTime: start!, durationMin: dur, roomId: room!.id, attendanceModeDefault: mode, attendanceCommunityId: comm?.id ?? null,
      skipOrdinals: recurrence === "WEEKLY" ? skipOrdinals ?? [] : [], audienceCommunityIds: audience ?? [], locked: lockedRaw ? yes(lockedRaw, false) : false,
      ownerGroupId: owner?.id ?? null, schedulerCanEdit: owner ? yes(editRaw, false) : false,
    };
    if (cur?.deleted) {
      cur.deleted = false; cur.isNew = true; cur.reused = true; cur.mode = mode; cur.slots = new Map();
      W.templateRevive.push({ id: cur.id, data: { ...data, deletedAt: null } });
      W.clearSlots.push(cur.id);
    } else {
      const rec: TplRec = { id: randomUUID(), name, isNew: true, slots: new Map(), mode, reused: false };
      M.templates.set(k(name), rec);
      W.templates.push({ id: rec.id, tenantId: u.tenantId, ...data });
    }
    rep.ok("TemplateAcara");
  }
}

export function stageTemplateSlot(ctx: Ctx, st: MasterState, rows: Row[]) {
  const { M, W } = st;
  const { rep } = ctx;
  for (const r of rows) {
    rep.seen("TemplateSlot");
    const tpl = r.v.tpl ? find(M.templates, r.v.tpl) : undefined;
    const errs: string[] = [];
    if (!r.v.tpl) errs.push("Nama template wajib diisi.");
    else if (!tpl) errs.push(`Template "${r.v.tpl}" belum ada (cek ejaan atau isi sheet TemplateAcara).`);
    const f = r.v.ministry ? findMinistry(M, r.v.ministry) : { err: "Pelayanan wajib diisi." };
    if (f.err) errs.push(f.err);
    let count = 1;
    if (r.v.count) { const c = parseInt0(r.v.count); if (c === null || c < 1 || c > 10) errs.push("Jumlah kursi harus 1–10."); else count = c; }
    if (!isYesNo(r.v.rehearsal)) errs.push(`"Wajib latihan" harus Ya atau Tidak.`);
    if (errs.length) { rep.err("TemplateSlot", r.n, errs.join(" ")); continue; }
    if (!tpl!.isNew) { rep.skip("TemplateSlot", r.n, `Template "${tpl!.name}" sudah ada, posisinya tidak diubah.`); continue; }
    if (tpl!.slots.has(f.rec!.id)) { rep.err("TemplateSlot", r.n, `${f.rec!.name} muncul dua kali di template ${tpl!.name}. Pakai Jumlah kursi untuk beberapa kursi.`); continue; }
    const rehearsal = yes(r.v.rehearsal, f.rec!.rehearsal);
    tpl!.slots.set(f.rec!.id, { count, rehearsal });
    for (let i = 1; i <= count; i++) W.slots.push({ templateId: tpl!.id, ministryId: f.rec!.id, slotNo: i, rehearsalRequired: rehearsal });
    rep.ok("TemplateSlot");
  }
}

/** Tulis semua data master dalam satu transaksi: berhasil semua atau tidak sama sekali. */
export async function flushMaster(st: MasterState) {
  const { W, M } = st;
  const live = { deletedAt: null };
  const people = [...M.persons.values()].filter((p) => p.isNew && p.data).map((p) => p.data!);
  await prisma.$transaction(
    async (tx) => {
      if (W.positions.length) await tx.personPosition.createMany({ data: W.positions });
      if (W.positionRevive.length) await tx.personPosition.updateMany({ where: { id: { in: W.positionRevive } }, data: live });
      if (W.cgs.length) await tx.cgGroup.createMany({ data: W.cgs });
      if (W.cgRevive.length) await tx.cgGroup.updateMany({ where: { id: { in: W.cgRevive } }, data: live });
      if (W.communities.length) await tx.community.createMany({ data: W.communities });
      if (W.communityRevive.length) await tx.community.updateMany({ where: { id: { in: W.communityRevive } }, data: live });
      if (W.teams.length) await tx.teamType.createMany({ data: W.teams });
      if (W.teamRevive.length) await tx.teamType.updateMany({ where: { id: { in: W.teamRevive } }, data: live });
      if (W.rooms.length) await tx.room.createMany({ data: W.rooms });
      for (const x of W.roomRevive) await tx.room.update({ where: { id: x.id }, data: { ...live, isActive: x.active, isExternal: x.external, ...(x.floor !== null ? { floor: x.floor } : {}) } });
      for (const x of W.roomUpdates) await tx.room.update({ where: { id: x.id }, data: x.data });
      if (W.ministries.length) await tx.ministry.createMany({ data: W.ministries });
      for (const x of W.ministryRevive) await tx.ministry.update({ where: { id: x.id }, data: { ...live, rehearsalRequiredDefault: x.rehearsal, bandOnly: x.bandOnly } });
      for (const x of W.ministryUpdates) await tx.ministry.update({ where: { id: x.id }, data: x.data });
      if (people.length) await tx.person.createMany({ data: people });
      if (W.personMinistries.length) await tx.personMinistry.createMany({ data: W.personMinistries, skipDuplicates: true });
      if (W.personCommunities.length) await tx.personCommunity.createMany({ data: W.personCommunities, skipDuplicates: true });
      for (const x of W.personUpdates) await tx.person.update({ where: { id: x.id }, data: x.data });
      if (W.extraRemove.length) await tx.personExtraPosition.deleteMany({ where: { OR: W.extraRemove } });
      if (W.extraPositions.length) await tx.personExtraPosition.createMany({ data: W.extraPositions, skipDuplicates: true });
      for (const [personId, cgId] of W.cgUpdates) await tx.person.update({ where: { id: personId }, data: { cgGroupId: cgId } });
      if (W.leaders.length) await tx.cgLeader.createMany({ data: W.leaders, skipDuplicates: true });
      if (W.users.length) await tx.user.createMany({ data: W.users });
      if (W.userRoles.length) await tx.userRole.createMany({ data: W.userRoles });
      if (W.clearSlots.length) await tx.eventTemplateSlot.deleteMany({ where: { templateId: { in: W.clearSlots } } });
      if (W.templates.length) await tx.eventTemplate.createMany({ data: W.templates });
      for (const x of W.templateRevive) await tx.eventTemplate.update({ where: { id: x.id }, data: x.data });
      if (W.slots.length) await tx.eventTemplateSlot.createMany({ data: W.slots });
    },
    { timeout: 120_000, maxWait: 20_000 },
  );
}
