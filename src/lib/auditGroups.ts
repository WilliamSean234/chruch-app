/**
 * Catatan yang lahir dari satu aksi besar (unggah jadwal tim untuk puluhan tanggal, setujui semua pengajuan) ditampilkan sebagai satu baris
 * yang bisa dibuka. Satu kelompok = catatan berurutan dari pengguna dan jenis aksi yang sama dengan jeda antar catatan paling lama GAP_MS.
 */
export const GROUPABLE = new Set(["assignment.upload", "person.request.submit", "person.request.approve", "person.request.reject"]);
export const GAP_MS = 20 * 60 * 1000;
/** Di atas jumlah catatan ini (setelah filter) daftar kembali per baris biasa, supaya pemindaian tidak berat. */
export const GROUP_SCAN_LIMIT = 5000;

export type LightRow = { id: string; createdAt: Date; action: string; userId: string | null };

/** Baris (urut terbaru dulu) → kelompok berurutan. Kelompok berisi satu baris berarti baris biasa. */
export function groupRuns<T extends LightRow>(rows: T[]): T[][] {
  const runs: T[][] = [];
  for (const r of rows) {
    const run = runs[runs.length - 1];
    const prev = run?.[run.length - 1];
    if (run && prev && GROUPABLE.has(r.action) && prev.action === r.action && prev.userId === r.userId && prev.createdAt.getTime() - r.createdAt.getTime() <= GAP_MS) run.push(r);
    else runs.push([r]);
  }
  return runs;
}
