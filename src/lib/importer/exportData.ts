import { prisma } from "../prisma";
import { buildXlsx, colLetter, type XCell, type XSheetSpec } from "../xlsxWrite";
import { COLS, SHEET_LIST, type SheetKey } from "./common";
import { BASE_POSITION } from "./groups";
import { ADMIN_TEAM_LABEL, isAdminTeam } from "../teamAdmin";

/**
 * Unduh data yang ada sekarang dalam format yang sama dengan template impor,
 * jadi file bisa diedit lalu diunggah lagi (mode "Tambah + perbarui"). Kata sandi tidak pernah ikut.
 */

type Cell = string | number;
type Rec = Record<string, Cell>;

const yn = (b: boolean) => (b ? "Ya" : "Tidak");
const DAY = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const ROLE_LABEL: Record<string, string> = {
  PENJADWAL: "Penjadwal", ADMIN_TIM: "Admin Tim", ADMIN_JEMAAT: "Admin Jemaat", ADMIN_RUANGAN: "Admin Ruangan",
  PENULIS_RENUNGAN: "Penulis Renungan", PETUGAS_ABSEN: "Petugas Absen", PELAYAN: "Pelayan",
};
const ordLabel = (n: number) => (n === 5 ? "terakhir" : String(n));
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, "id");

export const isSheetKey = (x: string): x is SheetKey => SHEET_LIST.some((s) => s.key === x);

async function rowsOf(key: SheetKey, tenantId: string): Promise<Rec[]> {
  switch (key) {
    case "Pilihan": {
      const [pos, cgs, comms, teams] = await Promise.all([
        prisma.personPosition.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
        prisma.cgGroup.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true } }),
        prisma.community.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true } }),
        prisma.teamType.findMany({ where: { tenantId, eventId: null, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
      ]);
      const n = Math.max(pos.length, cgs.length, comms.length, teams.length);
      return Array.from({ length: n }, (_, i) => ({ position: pos[i]?.name ?? "", cg: cgs[i]?.name ?? "", community: comms[i]?.name ?? "", team: teams[i]?.name ?? "" }));
    }
    case "Pelayanan": {
      const list = await prisma.ministry.findMany({
        where: { tenantId, deletedAt: null, teamType: { eventId: null, deletedAt: null } },
        orderBy: [{ teamType: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
        select: { name: true, rehearsalRequiredDefault: true, bandOnly: true, teamType: { select: { name: true } } },
      });
      return list.map((m) => ({ team: m.teamType.name, name: m.name, rehearsal: yn(m.rehearsalRequiredDefault), bandOnly: yn(m.bandOnly) }));
    }
    case "Ruangan": {
      const list = await prisma.room.findMany({ where: { tenantId, deletedAt: null, isOnline: false }, orderBy: [{ floor: "asc" }, { name: "asc" }], select: { name: true, floor: true, isActive: true, isExternal: true } });
      return list.map((r) => ({ name: r.name, floor: r.floor ?? "", active: yn(r.isActive), external: yn(r.isExternal) }));
    }
    case "Orang": {
      const list = await prisma.person.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { name: "asc" },
        select: {
          title: true, name: true, nickname: true, birthDate: true, gender: true, origin: true, originChurch: true,
          position: { select: { name: true } }, extraPositions: { select: { position: { select: { name: true } } } }, cgGroup: { select: { name: true } },
          communities: { select: { community: { select: { name: true } } } }, ministries: { select: { ministry: { select: { name: true } } } },
        },
      });
      return list.map((p) => ({
        title: p.title ?? "", name: p.name, nickname: p.nickname ?? "", birth: p.birthDate ? p.birthDate.toISOString().slice(0, 10) : "", gender: p.gender,
        position: p.position.name, cg: p.cgGroup?.name ?? "", community: p.communities.map((c) => c.community.name).sort().join(", "),
        origin: p.origin === "LUAR" ? "Luar" : "Dalam", originChurch: p.originChurch ?? "", ministries: p.ministries.map((m) => m.ministry.name).sort().join(", "),
        extraPositions: p.extraPositions.map((x) => x.position.name).sort().join(", "),
      }));
    }
    case "CGLeader": {
      const list = await prisma.cgLeader.findMany({ where: { cgGroup: { tenantId, deletedAt: null }, person: { deletedAt: null } }, select: { cgGroup: { select: { name: true } }, person: { select: { name: true } } } });
      return list.sort((a, b) => a.cgGroup.name.localeCompare(b.cgGroup.name, "id") || a.person.name.localeCompare(b.person.name, "id")).map((l) => ({ cg: l.cgGroup.name, person: l.person.name }));
    }
    case "Akun": {
      const list = await prisma.user.findMany({
        where: { tenantId, deletedAt: null, isOwner: false, personId: { not: null }, person: { deletedAt: null } },
        select: { email: true, person: { select: { name: true } }, roles: { select: { role: { select: { code: true } }, teamType: { select: { name: true } } } } },
      });
      const out: Rec[] = [];
      for (const u of list) {
        if (u.roles.some((r) => !ROLE_LABEL[r.role.code])) continue; // Superadmin dan role lain tidak dibuat lewat impor
        const roles = u.roles.map((r) => ROLE_LABEL[r.role.code]!);
        const team = u.roles.find((r) => r.role.code === "ADMIN_TIM")?.teamType?.name ?? "";
        out.push({ person: u.person!.name, email: u.email, role: roles.join(", ") || "Tanpa role", team });
      }
      return out.sort((a, b) => String(a.person).localeCompare(String(b.person), "id"));
    }
    case "TemplateAcara": {
      const [tpls, comms, groups] = await Promise.all([
        prisma.eventTemplate.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }, { name: "asc" }], include: { room: { select: { name: true } } } }),
        prisma.community.findMany({ where: { tenantId }, select: { id: true, name: true } }),
        prisma.meetingGroup.findMany({ where: { tenantId }, select: { id: true, name: true } }),
      ]);
      const cn = new Map(comms.map((c) => [c.id, c.name]));
      const gn = new Map(groups.map((g) => [g.id, g.name]));
      return tpls.map((t) => ({
        name: t.name, pattern: t.recurrence === "MONTHLY_NTH" ? "Bulanan" : "Mingguan", day: DAY[t.weekday]!, nth: t.recurrence === "MONTHLY_NTH" ? t.ordinal ?? "" : "",
        start: t.startTime, dur: t.durationMin, room: t.room.name, mode: t.attendanceModeDefault === "NAMES" ? "Per nama" : "Jumlah saja",
        community: t.attendanceCommunityId ? cn.get(t.attendanceCommunityId) ?? "" : "",
        skip: t.skipOrdinals.map(ordLabel).join(", "), audience: t.audienceCommunityIds.map((x) => cn.get(x) ?? "").filter(Boolean).join(", "),
        locked: yn(t.locked), owner: t.ownerGroupId ? gn.get(t.ownerGroupId) ?? "" : "", schedulerEdit: t.ownerGroupId ? yn(t.schedulerCanEdit) : "",
      }));
    }
    case "TemplateSlot": {
      const tpls = await prisma.eventTemplate.findMany({
        where: { tenantId, deletedAt: null }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }, { name: "asc" }],
        select: { name: true, slots: { orderBy: [{ ministryId: "asc" }, { slotNo: "asc" }], select: { ministryId: true, rehearsalRequired: true, ministry: { select: { name: true } } } } },
      });
      const out: Rec[] = [];
      for (const t of tpls) {
        const per = new Map<string, { name: string; count: number; rehearsal: boolean }>();
        for (const s of t.slots) {
          const cur = per.get(s.ministryId);
          if (cur) cur.count++;
          else per.set(s.ministryId, { name: s.ministry.name, count: 1, rehearsal: s.rehearsalRequired });
        }
        for (const m of [...per.values()].sort(byName)) out.push({ tpl: t.name, ministry: m.name, count: m.count, rehearsal: yn(m.rehearsal) });
      }
      return out;
    }
    case "KelompokRapat": {
      const [groups, pos] = await Promise.all([
        prisma.meetingGroup.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true, quorumMin: true, autoPositionIds: true } }),
        prisma.personPosition.findMany({ where: { tenantId }, select: { id: true, name: true } }),
      ]);
      const pn = new Map(pos.map((p) => [p.id, p.name]));
      return groups.map((g) => ({ name: g.name, quorum: g.quorumMin ?? "", autoPositions: g.autoPositionIds.map((x) => pn.get(x) ?? "").filter(Boolean).join(", ") }));
    }
    case "JabatanKelompok": {
      const groups = await prisma.meetingGroup.findMany({
        where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { name: true, positions: { where: { deletedAt: null, NOT: { name: BASE_POSITION } }, orderBy: { sortOrder: "asc" }, select: { name: true, seats: true, canSchedule: true, canWriteMinutes: true, canFinalize: true, canManageMembers: true, canScheduleEvents: true, adminTeam: true } } },
      });
      return groups.flatMap((g) => g.positions.map((p) => ({
        group: g.name, name: p.name, seats: p.seats ?? "tanpa batas", schedule: yn(p.canSchedule), write: yn(p.canWriteMinutes), finalize: yn(p.canFinalize), manage: yn(p.canManageMembers), scheduleEvents: yn(p.canScheduleEvents), adminTeam: p.adminTeam && isAdminTeam(p.adminTeam) ? ADMIN_TEAM_LABEL[p.adminTeam] : "",
      })));
    }
    case "AnggotaKelompok": {
      const groups = await prisma.meetingGroup.findMany({
        where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          name: true, positions: { select: { id: true, name: true } },
          members: { where: { leftAt: null, person: { deletedAt: null } }, select: { person: { select: { name: true } }, positions: { select: { positionId: true } } } },
        },
      });
      return groups.flatMap((g) => {
        const pn = new Map(g.positions.map((p) => [p.id, p.name]));
        return g.members
          .map((m) => ({ group: g.name, person: m.person.name, positions: m.positions.map((x) => pn.get(x.positionId) ?? "").filter((x) => x && x !== BASE_POSITION).join(", ") }))
          .sort((a, b) => a.person.localeCompare(b.person, "id"));
      });
    }
  }
}

// ---- dropdown: sumbernya sheet tersembunyi "Daftar", selalu ikut walau hanya satu sheet yang diunduh ----
const LIST_KEYS = ["posisi", "cg", "komunitas", "tim", "pelayanan", "ruangan", "orang", "template", "kelompok"] as const;
type ListKey = (typeof LIST_KEYS)[number];
export type Lookups = Record<ListKey, string[]>;
export const DAFTAR_SHEET = "Daftar";
const YT = '"Ya,Tidak"';
const ROLE_LIST = `"Tanpa role,${Object.values(ROLE_LABEL).join(",")}"`;
/** Kolom yang punya dropdown: id kolom → nama daftar (di sheet Daftar) atau pilihan tetap (diawali tanda kutip). */
const DROP: Partial<Record<SheetKey, Record<string, ListKey | string>>> = {
  Pelayanan: { team: "tim", rehearsal: YT, bandOnly: YT },
  Ruangan: { active: YT, external: YT },
  Orang: { gender: '"L,P"', position: "posisi", cg: "cg", community: "komunitas", origin: '"Dalam,Luar"', ministries: "pelayanan", extraPositions: "posisi" },
  CGLeader: { cg: "cg", person: "orang" },
  Akun: { person: "orang", role: ROLE_LIST, team: "tim" },
  TemplateAcara: { pattern: '"Mingguan,Bulanan"', day: '"Minggu,Senin,Selasa,Rabu,Kamis,Jumat,Sabtu"', room: "ruangan", mode: '"Jumlah saja,Per nama"', community: "komunitas", audience: "komunitas", locked: YT, owner: "kelompok", schedulerEdit: YT },
  TemplateSlot: { tpl: "template", ministry: "pelayanan", rehearsal: YT },
  KelompokRapat: { autoPositions: "posisi" },
  JabatanKelompok: { group: "kelompok", schedule: YT, write: YT, finalize: YT, manage: YT, scheduleEvents: YT },
  AnggotaKelompok: { group: "kelompok", person: "orang" },
};
const DROP_LAST_ROW = 2000;

async function loadLookups(tenantId: string): Promise<Lookups> {
  const names = (a: { name: string }[]) => a.map((x) => x.name);
  const [pos, cgs, comms, teams, mins, rooms, people, tpls, groups] = await Promise.all([
    prisma.personPosition.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
    prisma.cgGroup.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true } }),
    prisma.community.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true } }),
    prisma.teamType.findMany({ where: { tenantId, eventId: null, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
    prisma.ministry.findMany({ where: { tenantId, deletedAt: null, teamType: { eventId: null, deletedAt: null } }, orderBy: [{ teamType: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
    prisma.room.findMany({ where: { tenantId, deletedAt: null, isOnline: false }, orderBy: [{ floor: "asc" }, { name: "asc" }], select: { name: true } }),
    prisma.person.findMany({ where: { tenantId, deletedAt: null }, orderBy: { name: "asc" }, select: { name: true } }),
    prisma.eventTemplate.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ weekday: "asc" }, { startTime: "asc" }, { name: "asc" }], select: { name: true } }),
    prisma.meetingGroup.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
  ]);
  return { posisi: names(pos), cg: names(cgs), komunitas: names(comms), tim: names(teams), pelayanan: names(mins), ruangan: names(rooms), orang: names(people), template: names(tpls), kelompok: names(groups) };
}

const LIST_TITLE: Record<ListKey, string> = { posisi: "Posisi di gereja", cg: "Kelompok CG", komunitas: "Komunitas", tim: "Tim pelayanan", pelayanan: "Pelayanan", ruangan: "Ruangan", orang: "Nama orang", template: "Template acara", kelompok: "Kelompok rapat" };

/** Sheet tersembunyi berisi sumber dropdown. Diabaikan importer. */
export function daftarSheet(lk: Lookups): XSheetSpec {
  const cells: XCell[] = [];
  LIST_KEYS.forEach((key, ci) => {
    cells.push({ r: 1, c: ci + 1, v: LIST_TITLE[key], s: "head" });
    lk[key].forEach((v, ri) => cells.push({ r: 2 + ri, c: ci + 1, v, s: "plain" }));
  });
  return { name: DAFTAR_SHEET, cols: LIST_KEYS.map(() => 26), cells, hidden: true };
}

export function sheetSpec(key: SheetKey, label: string, rows: Rec[], lk?: Lookups): XSheetSpec {
  const ids = Object.keys(COLS[key]);
  const titles = Object.values(COLS[key]);
  const cells: XCell[] = [
    { r: 1, c: 1, v: `${label} — data saat ini`, s: "bold" },
    { r: 2, c: 1, v: "Diunduh dari aplikasi. Ubah isinya, lalu unggah lagi di Impor data dengan mode Tambah + perbarui. Sel kosong tidak menghapus data.", s: "note" },
    ...titles.map((t, i): XCell => ({ r: 3, c: i + 1, v: t, s: "head" })),
  ];
  const widths = titles.map((t) => Math.max(t.length + 4, 12));
  rows.forEach((row, ri) => {
    ids.forEach((id, ci) => {
      const v = row[id] ?? "";
      cells.push({ r: 4 + ri, c: ci + 1, v, s: "cell" });
      widths[ci] = Math.min(48, Math.max(widths[ci]!, String(v).length + 2));
    });
  });
  const lists: { sqref: string; formula: string }[] = [];
  if (lk) {
    for (const [id, src] of Object.entries(DROP[key] ?? {})) {
      const ci = ids.indexOf(id);
      if (ci < 0) continue;
      const col = colLetter(ci + 1);
      let formula = src;
      if (!src.startsWith('"')) {
        const li = LIST_KEYS.indexOf(src as ListKey);
        if (lk[src as ListKey].length === 0) continue; // daftar kosong: tanpa dropdown
        const dc = colLetter(li + 1);
        formula = `${DAFTAR_SHEET}!$${dc}$2:$${dc}$${1 + lk[src as ListKey].length}`;
      }
      lists.push({ sqref: `${col}4:${col}${DROP_LAST_ROW}`, formula });
    }
  }
  return { name: key, cols: widths, cells, freezeRows: 3, ...(lists.length ? { lists } : {}) };
}

/** File Excel berisi data saat ini untuk sheet yang dipilih (urutan sama dengan template). Dropdown tetap ada walau hanya satu sheet. */
export async function exportCurrent(tenantId: string, keys: SheetKey[]): Promise<{ file: Buffer; counts: Record<string, number> }> {
  const want = SHEET_LIST.filter((s) => keys.includes(s.key));
  const counts: Record<string, number> = {};
  const lk = await loadLookups(tenantId);
  const specs: XSheetSpec[] = [];
  for (const s of want) {
    const rows = await rowsOf(s.key, tenantId);
    counts[s.key] = rows.length;
    specs.push(sheetSpec(s.key, s.label, rows, lk));
  }
  specs.push(daftarSheet(lk));
  return { file: buildXlsx(specs), counts };
}
