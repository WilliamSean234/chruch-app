import { randomUUID } from "node:crypto";
import { nameKey } from "../names";
import { chg, isYesNo, k, parseInt0, splitList, val, yes, type Ctx, type Row } from "./common";
import type { MasterState } from "./master";
import { ADMIN_TIM_CAPS, ADMIN_TIM_POSITION, isAdminTimName } from "../groupRules";
import { adminTeamsOfGroup } from "../groupTeamAdmin";
import { ADMIN_TEAMS, ADMIN_TEAM_LABEL, type AdminTeam } from "../teamAdmin";

/** Kunci jabatan di peta: "Admin Tim" (nama lama di file Excel yang sudah beredar) dipetakan ke Pengelola Kelompok. */
const pk = (name: string) => k(isAdminTimName(name) ? ADMIN_TIM_POSITION : name);

/**
 * Kelompok rapat dari Excel: sheet KelompokRapat, JabatanKelompok, AnggotaKelompok.
 * Bagian ini murni (tanpa database): data yang sudah ada dimuat lebih dulu (lihat groupsIO.ts) lalu dicocokkan di sini.
 * Aturan sama dengan di aplikasi: setiap kelompok baru otomatis punya jabatan "Anggota" tanpa hak khusus dan jabatan "Pengelola Kelompok" (hak penuh),
 * jadi anggota di file yang sama boleh langsung diberi jabatan Pengelola Kelompok tanpa menuliskannya di sheet JabatanKelompok,
 * dan yang sudah ada TIDAK diubah (dilewati dengan catatan), supaya file boleh diunggah berulang kali.
 */

export type Caps = { schedule: boolean; write: boolean; finalize: boolean; manage: boolean };
export type GPos = {
  id: string; name: string; isNew: boolean; auto?: boolean; deleted?: boolean; sortOrder: number; caps: Caps; seats: number | null; row?: number;
  events?: boolean; // boleh menjadwalkan acara dari template yang diurus kelompok
  adminTeam?: AdminTeam | null; // jabatan Admin Tim sebuah tim (Usher/PAW di kelompok TKI, EBM di kelompok EBM)
  dirty?: boolean; // mode perbarui: hak atau jumlah orangnya berubah dan harus disimpan
};
export type GMem = { id: string; personId: string; name: string; isNew: boolean; left: boolean; rejoin?: boolean; positionIds: string[]; row?: number };
export type Grp = {
  id: string; name: string; isNew: boolean; deleted: boolean; quorum: number | null; sortOrder: number; row?: number;
  autoPositionIds?: string[]; // posisi gereja yang terhubung (yang pertama = utama)
  dirty?: boolean; // mode perbarui: kuorum atau posisi terhubung berubah dan harus disimpan
  autoChanged?: boolean; // posisi terhubung baru/berubah: pemegang posisinya perlu dimasukkan setelah disimpan
  positions: Map<string, GPos>; // kunci: k(nama jabatan)
  members: Map<string, GMem>; // kunci: personId
};
export type GroupState = { groups: Map<string, Grp> }; // kunci: k(nama kelompok)

export const NO_CAPS: Caps = { schedule: false, write: false, finalize: false, manage: false };
export const BASE_POSITION = "Anggota";

/** Anggota aktif kelompok (termasuk yang baru dari file ini). */
export const activeCount = (g: Grp) => [...g.members.values()].filter((m) => !m.left).length;

export function stageGroups(ctx: Ctx, st: MasterState, gs: GroupState, rows: { KelompokRapat: Row[]; JabatanKelompok: Row[]; AnggotaKelompok: Row[] }) {
  stageGroupDefs(ctx, st, gs, rows);
  stageGroupMembers(ctx, st, gs, rows);
}

const groupOf = (ctx: Ctx, gs: GroupState, sheet: "JabatanKelompok" | "AnggotaKelompok", r: Row): Grp | undefined => {
  const name = r.v.group.trim();
  if (!name) { ctx.rep.err(sheet, r.n, "Kelompok wajib diisi."); return; }
  const g = gs.groups.get(k(name));
  if (!g || g.deleted) { ctx.rep.err(sheet, r.n, `Kelompok "${name}" belum ada (cek ejaan atau isi sheet KelompokRapat).`); return; }
  return g;
};

/** Kelompok dan jabatannya. Hanya butuh data posisi gereja, jadi bisa dijalankan sebelum template (yang menunjuk kelompok pengelola). */
export function stageGroupDefs(ctx: Ctx, st: MasterState, gs: GroupState, rows: { KelompokRapat: Row[]; JabatanKelompok: Row[] }) {
  const { rep } = ctx;
  const { M } = st;
  let nextOrder = Math.max(0, ...[...gs.groups.values()].map((g) => g.sortOrder));
  const touched = new Set<string>(); // kelompok lama yang sudah diproses di file ini (mode perbarui)
  const doneHolders = new Set<string>(); // jabatan lama yang sudah diproses di file ini (mode perbarui)

  // ── Kelompok ──
  for (const r of rows.KelompokRapat) {
    rep.seen("KelompokRapat");
    const name = r.v.name.trim().replace(/\s+/g, " ");
    const errs: string[] = [];
    if (!name) errs.push("Nama kelompok wajib diisi.");
    if (name.length > 80) errs.push("Nama kelompok terlalu panjang (maks 80 huruf).");
    let quorum: number | null = null;
    const qs = r.v.quorum.trim().replace(/%$/, "").trim();
    if (qs) {
      const q = parseInt0(qs);
      if (q === null || q < 1 || q > 100) errs.push(`Kuorum harus angka 1 sampai 100 (isinya "${r.v.quorum}"). Kosongkan bila tanpa kuorum.`);
      else quorum = q;
    }
    // posisi gereja yang terhubung: pemegangnya otomatis anggota kelompok
    let autoIds: string[] | null = null;
    const autoRaw = val(r, "autoPositions");
    if (autoRaw) {
      const ids: string[] = [];
      for (const x of splitList(autoRaw)) {
        const e = M.positions.get(k(x));
        if (!e || e.deleted) errs.push(`Posisi terhubung "${x}" belum ada (cek ejaan atau isi sheet Pilihan).`);
        else if (!ids.includes(e.id)) ids.push(e.id);
      }
      if (ids.length > 10) errs.push("Posisi terhubung paling banyak 10.");
      autoIds = ids;
    }
    if (errs.length) { rep.err("KelompokRapat", r.n, errs.join(" ")); continue; }
    const ex = gs.groups.get(k(name));
    if (ex) {
      if (ex.deleted) rep.err("KelompokRapat", r.n, `Nama "${name}" dipakai kelompok yang sudah dihapus. Pakai nama lain.`);
      else if (ex.isNew) rep.err("KelompokRapat", r.n, `Kelompok "${name}" muncul dua kali di file.`);
      else if (ctx.update) {
        if (touched.has(ex.id)) { rep.err("KelompokRapat", r.n, `Kelompok "${ex.name}" muncul dua kali di file.`); continue; }
        touched.add(ex.id);
        const ch: string[] = [];
        if (quorum !== null && quorum !== ex.quorum) { ch.push(chg("Kuorum", ex.quorum, quorum)); ex.quorum = quorum; ex.dirty = true; }
        if (autoIds && autoIds.length && autoIds.join() !== (ex.autoPositionIds ?? []).join()) {
          const nameOf = (id: string) => [...M.positions.values()].find((x) => x.id === id)?.name ?? "?";
          ch.push(chg("Posisi terhubung", (ex.autoPositionIds ?? []).map(nameOf).join(", "), autoIds.map(nameOf).join(", ")));
          ex.autoPositionIds = autoIds; ex.dirty = true; ex.autoChanged = true;
        }
        if (ex.dirty) ex.row = r.n;
        if (ch.length) rep.upd("KelompokRapat", r.n, `${ex.name} — ${ch.join("; ")}`);
        else rep.skip("KelompokRapat", r.n, `Kelompok "${ex.name}" sudah sama.`);
      } else rep.skip("KelompokRapat", r.n, `Kelompok "${ex.name}" sudah ada, jadi dilewati (kuorum dan jabatannya tidak diubah).`);
      continue;
    }
    const base: GPos = { id: randomUUID(), name: BASE_POSITION, isNew: true, auto: true, sortOrder: 99, caps: { ...NO_CAPS }, seats: null };
    // Pengelola Kelompok wajib ada di setiap kelompok baru; dibuat di sini supaya anggota di file yang sama bisa langsung memakainya.
    const adminTim: GPos = { id: randomUUID(), name: ADMIN_TIM_POSITION, isNew: true, auto: true, sortOrder: 0, caps: { schedule: ADMIN_TIM_CAPS.canSchedule, write: ADMIN_TIM_CAPS.canWriteMinutes, finalize: ADMIN_TIM_CAPS.canFinalize, manage: ADMIN_TIM_CAPS.canManageMembers }, seats: null };
    gs.groups.set(k(name), {
      id: randomUUID(), name, isNew: true, deleted: false, quorum, sortOrder: ++nextOrder, row: r.n, autoPositionIds: autoIds ?? [], autoChanged: !!autoIds?.length,
      positions: new Map([[k(BASE_POSITION), base], [k(ADMIN_TIM_POSITION), adminTim]]), members: new Map(),
    });
    rep.ok("KelompokRapat");
  }

  // ── Jabatan ──
  for (const r of rows.JabatanKelompok) {
    rep.seen("JabatanKelompok");
    const g = groupOf(ctx, gs, "JabatanKelompok", r);
    if (!g) continue;
    const name = r.v.name.trim().replace(/\s+/g, " ");
    const errs: string[] = [];
    if (!name) errs.push("Nama jabatan wajib diisi.");
    if (name.length > 60) errs.push("Nama jabatan terlalu panjang (maks 60 huruf).");
    const flags = { schedule: r.v.schedule, write: r.v.write, finalize: r.v.finalize, manage: r.v.manage, scheduleEvents: val(r, "scheduleEvents") };
    const label = { schedule: "Boleh menjadwalkan rapat", write: "Boleh menulis notulen", finalize: "Boleh memfinalkan notulen", manage: "Boleh mengatur anggota", scheduleEvents: "Boleh menjadwalkan acara" };
    const atRaw = val(r, "adminTeam");
    let adminTeam: AdminTeam | null = null;
    if (atRaw) {
      const hit = ADMIN_TEAMS.find((t) => ADMIN_TEAM_LABEL[t].toLowerCase() === atRaw.toLowerCase());
      if (!hit) errs.push(`Admin Tim untuk: isi ${ADMIN_TEAMS.map((t) => ADMIN_TEAM_LABEL[t]).join(", ")} atau kosongkan (isinya "${atRaw}").`);
      else if (!adminTeamsOfGroup(g.name).includes(hit)) errs.push(`Admin Tim ${ADMIN_TEAM_LABEL[hit]} hanya bisa ada di kelompok ${hit === "EBM" ? "EBM" : "TKI"}.`);
      else adminTeam = hit;
    }
    const seatsRaw = r.v.seats.trim();
    let seats: number | null = 1; // kosong = 1 orang, sama dengan jabatan baru di aplikasi
    if (seatsRaw) {
      if (/^(bebas|tanpa batas|tidak terbatas|-|∞)$/i.test(seatsRaw)) seats = null;
      else {
        const n = parseInt0(seatsRaw);
        if (n === null || n < 1 || n > 500) errs.push(`Jumlah orang harus angka 1 sampai 500, atau tulis "tanpa batas" (isinya "${r.v.seats}"). Kosong = 1 orang.`);
        else seats = n;
      }
    }
    for (const [key, v] of Object.entries(flags)) if (!isYesNo(v)) errs.push(`${label[key as keyof typeof label]}: isi Ya atau Tidak (isinya "${v}"; kosong = Tidak).`);
    if (errs.length) { rep.err("JabatanKelompok", r.n, errs.join(" ")); continue; }
    const ex = g.positions.get(pk(name));
    if (ex) {
      if (ex.deleted) rep.err("JabatanKelompok", r.n, `Jabatan "${name}" di ${g.name} pernah dihapus. Pakai nama lain.`);
      else if (ex.auto && isAdminTimName(name)) { ex.seats = seats; ex.row = r.n; rep.ok("JabatanKelompok"); } // Pengelola Kelompok sudah otomatis ada (hak penuh); dari sheet hanya jumlah orangnya yang dipakai
      else if (ctx.update && !ex.isNew && !ex.auto) {
        if (doneHolders.has(ex.id)) { rep.err("JabatanKelompok", r.n, `Jabatan "${ex.name}" muncul dua kali di kelompok ${g.name}.`); continue; }
        doneHolders.add(ex.id);
        const admin = isAdminTimName(ex.name); // Pengelola Kelompok: hak penuh tetap, hanya jumlah orang yang bisa diubah
        const ch: string[] = [];
        if (seatsRaw && seats !== ex.seats) {
          const held = [...g.members.values()].filter((m) => !m.left && m.positionIds.includes(ex.id)).length;
          if (seats !== null && held > seats) { rep.err("JabatanKelompok", r.n, `Jabatan "${ex.name}" di ${g.name} sudah dipegang ${held} orang, jadi jumlah orang tidak bisa jadi ${seats}.`); continue; }
          ch.push(chg("Jumlah orang", ex.seats ?? "tanpa batas", seats ?? "tanpa batas"));
          ex.seats = seats;
        }
        if (!admin) {
          for (const key of ["schedule", "write", "finalize", "manage"] as const) {
            const now = yes(flags[key], false);
            if (flags[key].trim() && now !== ex.caps[key]) { ch.push(chg(label[key], ex.caps[key], now)); ex.caps[key] = now; }
          }
          const ev = yes(flags.scheduleEvents, false);
          if (flags.scheduleEvents && ev !== !!ex.events) { ch.push(chg(label.scheduleEvents, !!ex.events, ev)); ex.events = ev; }
          if (atRaw && adminTeam !== (ex.adminTeam ?? null)) { ch.push(chg("Admin Tim untuk", ex.adminTeam ? ADMIN_TEAM_LABEL[ex.adminTeam] : "bukan", ADMIN_TEAM_LABEL[adminTeam!])); ex.adminTeam = adminTeam; }
        }
        if (ch.length) { ex.dirty = true; ex.row = r.n; rep.upd("JabatanKelompok", r.n, `${g.name} / ${ex.name} — ${ch.join("; ")}`); }
        else rep.skip("JabatanKelompok", r.n, `Jabatan "${ex.name}" di ${g.name} sudah sama.`);
      }
      else if (ex.auto) rep.skip("JabatanKelompok", r.n, `Jabatan ${ex.name} otomatis ada di setiap kelompok baru, jadi dilewati.`);
      else if (ex.isNew) rep.err("JabatanKelompok", r.n, `Jabatan "${name}" muncul dua kali di kelompok ${g.name}.`);
      else rep.skip("JabatanKelompok", r.n, `Jabatan "${ex.name}" di ${g.name} sudah ada, haknya tidak diubah.`);
      continue;
    }
    const used = [...g.positions.values()].filter((p) => p.sortOrder < 99).map((p) => p.sortOrder);
    g.positions.set(pk(name), {
      id: randomUUID(), name, isNew: true, sortOrder: Math.max(0, ...used) + 1, row: r.n, seats,
      caps: { schedule: yes(flags.schedule, false), write: yes(flags.write, false), finalize: yes(flags.finalize, false), manage: yes(flags.manage, false) },
      events: yes(flags.scheduleEvents, false), adminTeam,
    });
    rep.ok("JabatanKelompok");
  }

}

/** Anggota kelompok (dicocokkan dengan data Orang, jadi dijalankan setelah sheet Orang). Selalu hanya menambah. */
export function stageGroupMembers(ctx: Ctx, st: MasterState, gs: GroupState, rows: { AnggotaKelompok: Row[] }) {
  const { rep } = ctx;
  const { M } = st;
  for (const r of rows.AnggotaKelompok) {
    rep.seen("AnggotaKelompok");
    const g = groupOf(ctx, gs, "AnggotaKelompok", r);
    if (!g) continue;
    const errs: string[] = [];
    const person = r.v.person.trim() ? M.persons.get(nameKey(r.v.person)) : undefined;
    if (!r.v.person.trim()) errs.push("Nama orang wajib diisi.");
    else if (!person) errs.push(`"${r.v.person}" belum ada di data Orang (isi sheet Orang atau cek ejaan).`);
    const wanted = splitList(r.v.positions);
    const ids: string[] = [];
    for (const w of wanted.length ? wanted : [BASE_POSITION]) {
      const p = g.positions.get(pk(w));
      if (!p || p.deleted) errs.push(`Jabatan "${w}" belum ada di kelompok ${g.name} (daftarkan di sheet JabatanKelompok).`);
      else if (!ids.includes(p.id)) ids.push(p.id);
    }
    // jabatan yang berjumlah orang terbatas: tolak bila sudah penuh (termasuk yang diisi baris-baris sebelumnya di file ini)
    for (const pid of ids) {
      const p = [...g.positions.values()].find((x) => x.id === pid);
      if (!p || p.seats === null) continue;
      const held = [...g.members.values()].filter((m) => !m.left && m.personId !== person?.id && m.positionIds.includes(pid)).length;
      if (held >= p.seats) errs.push(`Jabatan "${p.name}" di ${g.name} sudah penuh (${held} dari ${p.seats} orang).`);
    }
    if (errs.length) { rep.err("AnggotaKelompok", r.n, errs.join(" ")); continue; }
    const cur = g.members.get(person!.id);
    if (cur && !cur.left) {
      if (cur.isNew || cur.rejoin) rep.err("AnggotaKelompok", r.n, `${person!.name} muncul dua kali di kelompok ${g.name}.`);
      else rep.skip("AnggotaKelompok", r.n, `${person!.name} sudah anggota ${g.name}, jabatannya tidak diubah.`);
      continue;
    }
    if (cur) { // pernah keluar: bergabung kembali, sama seperti di aplikasi
      cur.left = false; cur.rejoin = true; cur.positionIds = ids; cur.row = r.n;
      rep.note("AnggotaKelompok", r.n, `${person!.name} pernah keluar dari ${g.name}, sekarang bergabung kembali.`);
    } else {
      g.members.set(person!.id, { id: randomUUID(), personId: person!.id, name: person!.name, isNew: true, left: false, positionIds: ids, row: r.n });
    }
    rep.ok("AnggotaKelompok");
  }
}
