/** Aturan renungan (murni, mudah diuji). */

export const DEVOTION_LIMITS = { title: 120, reference: 80, verse: 3000, body: 10000, reflection: 600, prayer: 2000, shareLine: 300, videoUrl: 300, videoNote: 500, option: 80, options: 4, answer: 500 } as const;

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

/**
 * Ayat pertama saja dari teks bacaan, untuk kartu di halaman Renungan. Judul perikop dan nomor ayat dibuang.
 * Nomor ayat dikenali sebagai "(18)", atau bila tidak ada, angka di awal baris. Tanpa nomor ayat, teks dikembalikan utuh.
 */
export function firstVerse(text: string): string {
  const paren = /\(\d{1,3}\)/g;
  const marker = paren.test(text) ? paren : /^[ \t]*\d{1,3}[ \t]+/gm;
  const parts = text.split(marker);
  const verse = parts.length > 1 ? parts.slice(1).find((p) => p.trim()) : text;
  return (verse ?? text).replace(/\s+/g, " ").trim();
}

/**
 * Isi notifikasi renungan baru: ayat pertama lalu rujukannya, mis. "Jadi siapa yang ada di dalam Kristus… - 2 Korintus 5:17 TB".
 * Tanpa teks ayat, memakai rujukan dan awal isi renungan.
 */
export function devotionNoticeBody(d: { reference: string; verseText: string; body: string }): string {
  const verse = firstVerse(d.verseText ?? "");
  if (!verse) return `${d.reference}. ${excerpt(d.body, 110)}`;
  return `${excerpt(verse, 200)} - ${d.reference}`;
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
 * Layar mode baca, berurutan. Ayat dan Renungan selalu ada; Video (setelah Renungan), Refleksi, Doa, dan Bagikan hanya bila penulis mengisinya;
 * Selesai selalu terakhir (di sini renungan ditandai sudah dibaca). Tanpa teks ayat, layar Ayat tetap memuat rujukannya.
 */
export type ReaderStep = "ayat" | "isi" | "video" | "refleksi" | "doa" | "bagikan" | "selesai";
export function readerSteps(d: { reflection: string; prayer: string; shareLine: string; videoUrl?: string }): ReaderStep[] {
  const steps: ReaderStep[] = ["ayat", "isi"];
  if (d.videoUrl?.trim()) steps.push("video");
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


/**
 * Pindah layar di pembaca renungan. Gulir bebas selama jari menarik; saat dilepas (atau gulir berhenti)
 * pembaca hanya pindah ke layar tetangga bila sudah ditarik cukup jauh (bawaan 40% jarak antar layar),
 * selain itu kembali ke layar asal. Tidak pernah melompati lebih dari satu layar.
 * Layar yang lebih tinggi dari tampilan boleh digulir bebas di dalamnya.
 * Mengembalikan posisi tujuan, atau null bila posisi sudah baik (tidak perlu digeser).
 */
export function pageTarget(tops: number[], heights: number[], viewport: number, pos: number, origin: number, threshold = 0.4): number | null {
  const n = tops.length;
  if (n === 0) return null;
  const ends = tops.map((t, i) => Math.max(t, t + (heights[i] ?? viewport) - viewport));
  let o = 0;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const d = origin < tops[i]! ? tops[i]! - origin : origin > ends[i]! ? origin - ends[i]! : 0;
    if (d < best) { best = d; o = i; }
  }
  if (pos >= tops[o]! - 0.5 && pos <= ends[o]! + 0.5) return null;
  if (pos > ends[o]!) {
    if (o >= n - 1) return ends[o]!;
    const progress = (pos - ends[o]!) / Math.max(1, tops[o + 1]! - ends[o]!);
    return progress >= threshold ? tops[o + 1]! : ends[o]!;
  }
  if (o === 0) return tops[0]!;
  const progress = (tops[o]! - pos) / Math.max(1, tops[o]! - ends[o - 1]!);
  return progress >= threshold ? ends[o - 1]! : tops[o]!;
}


/**
 * Tautan video: kosong = tanpa video. Alamat tanpa skema (mis. "youtu.be/abc") dilengkapi https://. Hanya http dan https yang diterima
 * (bukan javascript: dan sejenisnya), harus punya nama situs bertitik, dan paling banyak DEVOTION_LIMITS.videoUrl. Tidak valid = null.
 */
export function cleanVideoUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return "";
  if (/\s/.test(s) || s.length > DEVOTION_LIMITS.videoUrl) return null;
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(javascript|data|vbscript|file|mailto|blob):/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(full);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname.includes(".")) return null;
    return u.toString();
  } catch { return null; }
}

/** Nama situs untuk label tombol, mis. "youtube.com". */
export function videoHost(url: string): string {
  try { return new URL(url).hostname.replace(/^(www|m)\./i, ""); } catch { return ""; }
}
