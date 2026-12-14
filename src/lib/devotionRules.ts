/** Aturan renungan (murni, mudah diuji). */

export const DEVOTION_LIMITS = { title: 120, reference: 80, verse: 3000, body: 10000, reflection: 600, prayer: 2000, shareLine: 300, option: 80, options: 4, answer: 500 } as const;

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

/**
 * Layar mode baca, berurutan. Ayat dan Renungan selalu ada; Refleksi, Doa, dan Bagikan hanya bila penulis mengisinya;
 * Selesai selalu terakhir (di sini renungan ditandai sudah dibaca). Tanpa teks ayat, layar Ayat tetap memuat rujukannya.
 */
export type ReaderStep = "ayat" | "isi" | "refleksi" | "doa" | "bagikan" | "selesai";
export function readerSteps(d: { reflection: string; prayer: string; shareLine: string }): ReaderStep[] {
  const steps: ReaderStep[] = ["ayat", "isi"];
  if (d.reflection.trim()) steps.push("refleksi");
  if (d.prayer.trim()) steps.push("doa");
  if (d.shareLine.trim()) steps.push("bagikan");
  steps.push("selesai");
  return steps;
}

/** Layar yang sedang aktif menurut posisi gulir: layar terakhir yang bagian atasnya sudah melewati 40% tinggi layar. */
export function activeStep(tops: number[], scrollTop: number, height: number): number {
  let a = 0;
  for (let i = 0; i < tops.length; i++) if (tops[i]! <= scrollTop + height * 0.4) a = i;
  return a;
}

/** Pilihan jawaban refleksi: dirapikan, yang kosong dan kembar dibuang, paling banyak DEVOTION_LIMITS.options. */
export function cleanOptions(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const t = tidyLine(raw).slice(0, DEVOTION_LIMITS.option);
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= DEVOTION_LIMITS.options) break;
  }
  return out;
}

/**
 * Jawaban refleksi: satu pilihan yang memang ada di daftar, ATAU jawaban sendiri; salah satunya. Keduanya kosong = menghapus jawaban.
 * Mengembalikan null bila tidak sah (pilihan tak dikenal, atau dua-duanya terisi).
 */
export function normalizeAnswer(input: { choice?: string | null; text?: string | null }, options: string[]): { choice: string; text: string } | null {
  const choice = tidyLine(input.choice ?? "");
  const text = tidyText(input.text ?? "");
  if (choice && text) return null;
  if (text.length > DEVOTION_LIMITS.answer) return null;
  if (choice && !options.includes(choice)) return null;
  return { choice, text };
}

/**
 * Posisi gulir sebagai angka berlanjut di antara layar: 0 = layar pertama tepat di atas, 1,5 = separuh jalan dari layar kedua ke ketiga.
 * Dipakai penanda kemajuan yang mengisi mulus mengikuti jari. Di layar yang tinggi (isi panjang) angkanya naik pelan selama dibaca.
 */
export function stepPosition(tops: number[], scrollTop: number): number {
  if (tops.length < 2 || scrollTop <= tops[0]!) return 0;
  for (let i = 0; i < tops.length - 1; i++) {
    if (scrollTop < tops[i + 1]!) return i + (scrollTop - tops[i]!) / Math.max(1, tops[i + 1]! - tops[i]!);
  }
  return tops.length - 1;
}

