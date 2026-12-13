/** Aturan renungan (murni, mudah diuji). */

export const DEVOTION_LIMITS = { title: 120, reference: 80, verse: 3000, body: 10000 } as const;

/** Satu baris: spasi berlebih dirapikan. */
export const tidyLine = (s: string): string => s.replace(/\s+/g, " ").trim();
/** Teks panjang: baris baru dipertahankan, tetapi spasi di ujung baris dan baris kosong berlebih dibuang. */
export const tidyText = (s: string): string => s.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** Potongan awal teks untuk notifikasi dan popup: dipotong di batas kata, diakhiri "…" bila ada yang terpotong. */
export function excerpt(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

export type DevotionState = "DRAFT" | "SCHEDULED" | "LIVE";

/** Sudah tayang bila dijadwalkan dan waktunya tiba. Sebelum itu hanya terlihat penulis. */
export function devotionState(d: { status: string; publishAt: Date | null }, now: Date): DevotionState {
  if (d.status !== "SCHEDULED" || !d.publishAt) return "DRAFT";
  return d.publishAt.getTime() <= now.getTime() ? "LIVE" : "SCHEDULED";
}

/** Notifikasi yang terlambat lebih dari ini tidak dikirim lagi (mis. pemicu luar mati semalaman); renungannya tetap tayang. */
export const NOTIFY_MAX_LATE_MS = 12 * 3_600_000;

/** Perlu dikirim sekarang: tayang, minta notifikasi, belum terkirim, dan tidak terlalu terlambat. */
export function dueForNotice(d: { status: string; publishAt: Date | null; notify: boolean; notifiedAt: Date | null }, now: Date): boolean {
  if (!d.notify || d.notifiedAt || devotionState(d, now) !== "LIVE") return false;
  return now.getTime() - d.publishAt!.getTime() <= NOTIFY_MAX_LATE_MS;
}
