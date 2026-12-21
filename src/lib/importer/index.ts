import { audit } from "../audit";
import { randomUUID } from "node:crypto";
import type { AuthUser } from "../rbac";
import { COLS, Report, SHEET_LIST, type Ctx, type ImportResult } from "./common";
import { parseWorkbook } from "./parse";
import { flushMaster, loadMaster, stageAkun, stageCgLeader, stageOrang, stagePelayanan, stagePilihan, stageRuangan, stageTemplate, stageTemplateSlot } from "./master";
import { stageGroupDefs, stageGroupMembers } from "./groups";
import { flushGroups, loadGroups } from "./groupsIO";
import { prisma } from "../prisma";
import { syncEbmGroup } from "../ebmGroup";
import { joinHolders, syncGroupsForPositionChange } from "../positionGroups";
import { syncTkiGroup } from "../tkiGroup";

/**
 * Impor data dari Excel. mode "preview" hanya memeriksa (tidak menulis apa pun);
 * mode "apply" menulis data master dalam satu transaksi, lalu kelompok rapat dan anggotanya.
 * update=false (bawaan): hanya menambah, data yang sudah ada dilewati. update=true: isian data yang sudah ada diisi ulang dari file
 * (sel kosong tidak menghapus apa pun; komunitas, pelayanan, posisi tambahan, template slot, akun, dan anggota kelompok hanya bertambah).
 * Acara, penugasan, latihan, dan rapat tidak diimpor: semuanya dibuat lewat aplikasi.
 */
export async function runImport(u: AuthUser, file: Buffer, mode: "preview" | "apply", update = false, allowed?: ReadonlySet<string>): Promise<ImportResult> {
  const rep = new Report();
  const ctx: Ctx = { u, apply: mode === "apply", rep, update };
  let meta: Partial<ImportResult> = {};
  const base = (extra: Partial<ImportResult>): ImportResult => ({ mode, ok: true, sheets: rep.list(), credentials: [], unknownSheets: [], retiredSheets: [], ...meta, ...extra });

  let parsed;
  try {
    parsed = parseWorkbook(file);
  } catch (e) {
    console.error("[impor] gagal membaca Excel:", e);
    return base({ ok: false, fatal: "File tidak bisa dibaca. Pastikan formatnya .xlsx (bukan .xls atau .csv) dan tidak rusak." });
  }
  if (allowed) { // sheet kosong (hanya judul kolom, mis. dari template lengkap) tidak masalah; yang ada isinya dan tidak diizinkan menolak seluruh file
    const denied = SHEET_LIST.filter((s) => parsed.found.has(s.key) && !allowed.has(s.key) && parsed.rows[s.key].length > 0).map((s) => s.label);
    if (denied.length) return base({ ok: false, fatal: `Anda tidak boleh mengimpor sheet: ${denied.join(", ")}. Hapus sheet itu dari file, lalu coba lagi.`, unknownSheets: parsed.unknownSheets, retiredSheets: parsed.retiredSheets });
  }
  if (parsed.source) meta = { source: parsed.source, notes: parsed.notes };
  for (const key of parsed.found) rep.get(key).found = true;
  for (const [key, msgs] of Object.entries(parsed.headerErrors)) for (const m of msgs!) rep.err(key, 0, m);
  if (!parsed.found.size) return base({ ok: false, fatal: "Tidak ada sheet yang dikenali. Pakai template resmi dan jangan ganti nama sheet.", unknownSheets: parsed.unknownSheets, retiredSheets: parsed.retiredSheets });
  // sheet dengan judul kolom rusak tidak diproses
  const rows = Object.fromEntries(SHEET_LIST.map((s) => [s.key, parsed.headerErrors[s.key] ? [] : parsed.rows[s.key]])) as typeof parsed.rows;
  for (const s of SHEET_LIST) for (const r of rows[s.key]) for (const id of Object.keys(COLS[s.key])) r.v[id] ??= ""; // kolom yang tidak ada di file lama = kosong

  const st = await loadMaster(u.tenantId);
  stagePilihan(ctx, st, rows.Pilihan);
  stagePelayanan(ctx, st, rows.Pelayanan);
  stageRuangan(ctx, st, rows.Ruangan);
  stageOrang(ctx, st, rows.Orang);
  stageCgLeader(ctx, st, rows.CGLeader);
  await stageAkun(ctx, st, rows.Akun);
  // Kelompok dan jabatannya dulu (template bisa menunjuk kelompok pengelola), anggotanya setelah Orang dan template
  const gs = await loadGroups(u.tenantId);
  stageGroupDefs(ctx, st, gs, { KelompokRapat: rows.KelompokRapat, JabatanKelompok: rows.JabatanKelompok });
  stageTemplate(ctx, st, rows.TemplateAcara, gs);
  stageTemplateSlot(ctx, st, rows.TemplateSlot);
  stageGroupMembers(ctx, st, gs, { AnggotaKelompok: rows.AnggotaKelompok });

  if (mode === "apply") {
    try {
      await flushMaster(st);
    } catch (e) {
      console.error(e);
      return base({ ok: false, fatal: "Data master gagal disimpan, jadi tidak ada yang berubah. Coba periksa ulang file lalu impor lagi.", unknownSheets: parsed.unknownSheets, retiredSheets: parsed.retiredSheets });
    }
    await flushGroups(ctx, gs);
    // posisi gereja berubah / orang baru: masukkan ke kelompok yang terhubung dengan posisinya (sama seperti saat disimpan di aplikasi)
    try {
      for (const c of st.W.positionChanges) await syncGroupsForPositionChange(prisma, u.tenantId, c.personId, c.before, c.after, u.userId);
      for (const g of gs.groups.values()) if (g.autoChanged && (g.autoPositionIds?.length ?? 0) > 0) await joinHolders(prisma, u.tenantId, g.id, u.userId);
    } catch (e) { console.error(e); }
    // yang melayani di EBM masuk kelompok EBM (setelah kelompok dari file ditulis, supaya tidak bentrok nama)
    try { await syncEbmGroup(prisma, u.tenantId, { only: [...new Set(st.W.personMinistries.map((x) => x.personId))], userId: u.userId }); } catch (e) { console.error(e); }
    try { await syncTkiGroup(prisma, u.tenantId, { userId: u.userId }); } catch (e) { console.error(e); } // akun Penjadwal dari file masuk kelompok TKI
    await audit({
      tenantId: u.tenantId, userId: u.userId, action: "import.apply", entity: "Import", entityId: randomUUID(),
      payload: { mode: update ? "perbarui" : "tambah", ...Object.fromEntries(rep.list().filter((s) => s.found).map((s) => [s.key, { dibuat: s.created, diperbarui: s.updated, dilewati: s.skipped, error: s.errors.length }])) },
    });
  }
  return base({ credentials: st.credentials, unknownSheets: parsed.unknownSheets, retiredSheets: parsed.retiredSheets });
}
