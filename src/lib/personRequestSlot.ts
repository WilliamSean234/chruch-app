// Murni (tanpa database): bentuk kursi pengajuan orang baru dan pembacaan nama pelayanannya.

/** Satu kursi di file jadwal tempat nama yang diajukan tertulis. `ministryId` kosong bila pelayanannya baru dibuat saat unggah; kursinya lalu dicari lewat nama pelayanannya (`ministry`). */
export type FillSlot = { date: string; label: string; ministryId?: string | null; ministry?: string | null; slotNo?: number | null; service?: 1 | 2 | null };
/** Nama pelayanan sebuah kursi. Pengajuan lama belum menyimpan nama sendiri, jadi dibaca dari label ("KU1 2 · Ibadah Minggu I"). */
export function slotMinistryName(s: FillSlot): string {
  if (s.ministry?.trim()) return s.ministry.trim();
  let n = s.label.replace(/ · Ibadah Minggu (I|II)$/, "").trim();
  const no = s.slotNo ?? 1;
  if (no > 1) n = n.replace(new RegExp(` ${no}$`), "").trim();
  return n;
}
