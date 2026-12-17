/**
 * Daftar lagu ibadah: aturan murni (tanpa database) supaya bisa dipakai di server dan browser, dan mudah diuji.
 * Isinya: batas isian, pengenal tautan YouTube dan Google Drive,
 * pembuat teks untuk dibagikan ke WhatsApp, dan pencocokan posisi pelayan dengan chord instrumennya.
 */

export const MAX_SONGS = 40;
export const MAX_ARRANGEMENT = 24;
export const MAX_CHORDS_PER_SONG = 8;
export const LIMIT = { title: 120, artist: 120, note: 300, step: 30, url: 300, instrument: 24, hymnCode: 20 } as const;

/** Bagian lagu yang bisa diketuk saat menyusun alur. Teks bebas tetap boleh (mis. "Chorus 2", "Coda 2x"). */
export const SECTIONS = ["Intro", "Verse", "Pre-Chorus", "Chorus", "Interlude", "Bridge", "Instrumental", "Ending"] as const;

/** Pilihan instrumen untuk chord. "Semua" = berlaku untuk semua posisi (mis. partitur lengkap). Teks bebas lain tetap boleh. */
export const INSTRUMENTS = ["Piano", "Violin", "Drum", "Bass", "Gitar", "Kajon", "Vokal", "Semua"] as const;

/** Kategori lagu: HYMN (himne, mis. KJ atau NKB) atau NON_HYMN. */
export const CATEGORIES = ["NON_HYMN", "HYMN"] as const;
export type SongCategory = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<SongCategory, string> = { HYMN: "Hymn", NON_HYMN: "Non-hymn" };
export const asCategory = (v: unknown): SongCategory => (v === "HYMN" ? "HYMN" : "NON_HYMN");

/** Kode hymn (mis. "KPPK 326", "IJK 12"): opsional, hanya untuk kategori Hymn. Dirapikan: spasi tunggal dan huruf besar. */
export const normalizeHymnCode = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().toUpperCase().slice(0, LIMIT.hymnCode) : "");
/** Kode yang dipakai: hanya bila kategorinya Hymn. */
export const hymnCodeFor = (category: unknown, code: unknown): string => (asCategory(category) === "HYMN" ? normalizeHymnCode(code) : "");

/** Buku nyanyian yang kodenya dikenali di awal judul. */
const HYMN_BOOKS = "KPPK|PKJ|NKB|KJ|NR|IJK";
const HYMN_PREFIX = new RegExp(`^(${HYMN_BOOKS})\\s*\\.?\\s*(\\d{1,4}[A-Za-z]?)\\s*(?:[-–—:.)]\\s*|\\s+)(\\S.*)$`, "i");
/** Memisahkan kode hymn dari judul yang diawali kode, mis. "KPPK 326 - Jadikan Aku" → { code: "KPPK 326", title: "Jadikan Aku" }; null bila tidak ada kode. */
export function splitHymnCode(title: string): { code: string; title: string } | null {
  const m = HYMN_PREFIX.exec(title.trim());
  return m ? { code: `${m[1]!.toUpperCase()} ${m[2]!.toUpperCase()}`, title: m[3]!.trim() } : null;
}

export type SongDraft = { title: string; artist: string; youtubeUrl: string; arrangement: string[]; medley: boolean; /** lagu bernomor sama satu medley (hanya untuk teks bagikan) */ medleyGroup?: number | null; note: string; /** nada dasar, opsional (mis. "G", "Am") */ songKey: string; category?: SongCategory; /** kode hymn, opsional; hanya berarti bila kategorinya Hymn */ hymnCode?: string };

/**
 * Medley: lagu bernomor grup sama (dalam satu daftar) adalah satu medley. Grup yang anggotanya kurang dari dua, atau lagu yang
 * bukan medley, tidak punya grup. Nomor dirapikan menurut urutan kemunculan, supaya ganti nomor saja tidak terhitung perubahan.
 */
export function canonMedleyGroups(list: { medley: boolean; medleyGroup?: number | null }[]): (number | null)[] {
  const count = new Map<number, number>();
  for (const s of list) if (s.medley && s.medleyGroup != null) count.set(s.medleyGroup, (count.get(s.medleyGroup) ?? 0) + 1);
  const ids = new Map<number, number>();
  return list.map((s) => {
    if (!s.medley || s.medleyGroup == null || (count.get(s.medleyGroup) ?? 0) < 2) return null;
    if (!ids.has(s.medleyGroup)) ids.set(s.medleyGroup, ids.size + 1);
    return ids.get(s.medleyGroup)!;
  });
}
/** Untuk tiap lagu: indeks (mulai 0) lagu lain yang satu medley dengannya. */
export function medleyPartners(list: { medley: boolean; medleyGroup?: number | null }[]): number[][] {
  const g = canonMedleyGroups(list);
  return g.map((x, i) => (x == null ? [] : g.flatMap((y, j) => (j !== i && y === x ? [j] : []))));
}

/**
 * Penomoran daftar lagu. Lagu pertama dalam satu medley berpasangan memakai nomor baru; lagu berikutnya yang berurutan dalam medley
 * yang sama tidak bernomor baru, ditulis "Medley Judul" di bawah lagu sebelumnya.
 * - nums: nomor baru tiap lagu, atau null untuk lanjutan medley
 * - shown: nomor yang berlaku bagi tiap lagu (lanjutan medley memakai nomor lagu pertama medleynya)
 * - far: pasangan medley yang tidak berurutan dengannya (jarang; editor biasanya merapatkan anggota medley), sebagai nomor tampil
 */
export function medleyNumbering(list: { medley: boolean; medleyGroup?: number | null }[]): { nums: (number | null)[]; shown: number[]; far: number[][] } {
  const g = canonMedleyGroups(list);
  let n = 0;
  const nums = list.map((_, i) => (g[i] != null && i > 0 && g[i - 1] === g[i] ? null : ++n));
  const shown: number[] = [];
  nums.forEach((x, i) => shown.push(x ?? shown[i - 1]!));
  const far = medleyPartners(list).map((ps, i) => [...new Set(ps.filter((j) => shown[j] !== shown[i]).map((j) => shown[j]!))]);
  return { nums, shown, far };
}

/**
 * Lagu yang masuk perpustakaan: lagu biasa dan anggota medley berpasangan (tiap lagunya berdiri sendiri).
 * Yang dilewati hanya medley satu judul (mis. "Medley KJ 99 dan KJ 100"), karena isinya beberapa lagu.
 */
export const isLibrarySong = (s: { medley: boolean; medleyGroup?: number | null }): boolean => !s.medley || s.medleyGroup != null;

export const emptySong = (): SongDraft => ({ title: "", artist: "", youtubeUrl: "", arrangement: [], medley: false, note: "", songKey: "" });

// ---------------------------------------------------------------------------------------------------------------------
// Nada dasar

/** Pilihan nada dasar untuk daftar pilihan: mayor lalu minor. Ketikan bebas tetap dibaca lewat normalizeKey. */
export const KEY_ROOTS = ["C", "C#", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;
export const KEYS = [...KEY_ROOTS, ...KEY_ROOTS.map((k) => `${k}m`)] as const;

/** "g" → "G", "bbm" → "Bbm", "F♯ minor" → "F#m"; null bila bukan nada. Kosong = null juga. */
export function normalizeKey(raw: string): string | null {
  const m = /^\s*([A-Ga-g])\s*([#♯♭b])?\s*(m|min|minor|mayor|major|maj)?\s*$/i.exec(raw.replace(/\bmajor\b/i, "maj"));
  if (!m) return null;
  const acc = m[2] === "♯" ? "#" : m[2] === "♭" || (m[2] ?? "").toLowerCase() === "b" ? "b" : m[2] ?? "";
  const q = (m[3] ?? "").toLowerCase();
  return `${m[1]!.toUpperCase()}${acc}${q === "m" || q === "min" || q === "minor" ? "m" : ""}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Perpustakaan lagu: pencocokan judul

/** Berapa bulan ke belakang untuk "dipakai berapa kali". */
export const USAGE_MONTHS = 4;
/** Batas judul dianggap mirip (0..1). */
export const SIMILAR_MIN = 0.8;

const words = (t: string): string[] =>
  t.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

/** Kunci judul untuk mencegah dobel: tanpa huruf besar, aksen, tanda baca, dan spasi ("Be Still!" = "bestill"). */
export const libraryKey = (title: string): string => words(title).join("");

/** Versi arrangement pada judul: "Judul v.02". Lagu asli tanpa akhiran dihitung versi 1. */
const VERSION_END = /\s+v\.\s*(\d{1,3})\s*$/i;
export const versionParts = (title: string): { base: string; n: number | null } => {
  const t = title.trim();
  const m = VERSION_END.exec(t);
  return m ? { base: t.slice(0, m.index).trim(), n: Number(m[1]) } : { base: t, n: null };
};
export const versionLabel = (n: number): string => `v.${String(n).padStart(2, "0")}`;
export const versionedTitle = (base: string, n: number): string => `${base.trim()} ${versionLabel(n)}`;
/** Nomor versi berikutnya untuk satu judul dasar, dari judul-judul yang sudah ada (resmi maupun usulan). Minimal 2, tidak pernah bentrok. */
export function nextVersion(base: string, existingTitles: string[]): number {
  const key = libraryKey(versionParts(base).base);
  let max = 1;
  for (const t of existingTitles) {
    const p = versionParts(t);
    if (libraryKey(p.base) === key) max = Math.max(max, p.n ?? 1);
  }
  return max + 1;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** Kemiripan dua judul, 0..1. 1 = sama (setelah dirapikan). Judul yang memuat judul lain utuh (≥2 kata) dihitung 0,9, mis. tambahan "(Live)". */
export function titleSimilarity(a: string, b: string): number {
  const ka = libraryKey(a), kb = libraryKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const wa = words(a), wb = words(b);
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  const contained = short.length >= 2 && short.every((w) => long.includes(w)) ? 0.9 : 0;
  const ratio = 1 - editDistance(ka, kb) / Math.max(ka.length, kb.length);
  return Math.max(contained, ratio);
}

export type TitleMatch = "SAME" | "SIMILAR" | "NONE";
export const matchKind = (sim: number): TitleMatch => (sim >= 1 ? "SAME" : sim >= SIMILAR_MIN ? "SIMILAR" : "NONE");

const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"]);

/** Tautan YouTube yang rapi (https), atau null bila bukan tautan YouTube. Tanpa "https://" pun diterima. */
export function normalizeYoutube(raw: string): string | null {
  const t = raw.trim();
  if (!t || t.length > LIMIT.url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (!YT_HOSTS.has(u.hostname.toLowerCase())) return null;
    if (u.hostname.toLowerCase().endsWith("youtu.be") ? u.pathname.length < 2 : !/^\/(watch|shorts|live|embed|playlist)/.test(u.pathname)) return null;
    u.protocol = "https:";
    u.hash = "";
    const s = u.toString();
    return s.length <= LIMIT.url ? s : null;
  } catch { return null; }
}

const DRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com", "drive.usercontent.google.com"]);
const DRIVE_ID = /^[A-Za-z0-9_-]{15,80}$/;

/** Id berkas Google Drive dari tautannya (…/file/d/ID/view, …open?id=ID, …uc?id=ID), atau null. Hanya id yang disimpan. */
export function driveFileId(raw: string): string | null {
  const t = raw.trim();
  if (!t || t.length > 600) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (!DRIVE_HOSTS.has(u.hostname.toLowerCase())) return null;
    const m = /\/(?:file|document|presentation|spreadsheets)\/d\/([^/?#]+)/.exec(u.pathname) ?? /\/d\/([^/?#]+)/.exec(u.pathname);
    const id = m?.[1] ?? u.searchParams.get("id") ?? "";
    return DRIVE_ID.test(id) ? id : null;
  } catch { return null; }
}

/** Tautan folder Google Drive yang rapi, atau null. */
export function driveFolderUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t || t.length > LIMIT.url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (u.hostname.toLowerCase() !== "drive.google.com" || !u.pathname.startsWith("/drive/")) return null;
    u.protocol = "https:";
    u.hash = "";
    return u.toString();
  } catch { return null; }
}

/** Instrumen chord yang cocok dengan nama posisi (mis. "Keyboard" → "Piano"), atau null untuk posisi tanpa chord khusus. */
export function instrumentOfSeat(ministryName: string): string | null {
  const n = ministryName.toLowerCase();
  if (/piano|keyboard|keys|psr/.test(n)) return "Piano";
  if (/violin|biola/.test(n)) return "Violin";
  if (/drum/.test(n)) return "Drum";
  if (/bass/.test(n)) return "Bass";
  if (/gitar|guitar/.test(n)) return "Gitar";
  if (/kajon|cajon/.test(n)) return "Kajon";
  if (/singer|vokal|vocal|backing|^wl\b|liturgos/.test(n)) return "Vokal";
  return null;
}

/** Chord ini untuk posisi saya? "Semua" berlaku untuk siapa pun. Pembanding tidak peka huruf besar-kecil. */
export const chordIsMine = (instrument: string, myInstruments: string[]): boolean =>
  instrument.trim().toLowerCase() === "semua" || myInstruments.some((i) => i.toLowerCase() === instrument.trim().toLowerCase());

// ---------------------------------------------------------------------------------------------------------------------
// Teks untuk dibagikan ke WhatsApp

/**
 * Teks daftar lagu untuk grup WhatsApp (format WhatsApp: judul tebal, alur miring). Chord tidak ikut: tautan Drive tidak dibagikan ke pelayan.
 * Lagu medley berpasangan tidak memakai nomor baru: lagu keduanya dan seterusnya ditulis "Medley Judul" di bawah lagu pertamanya.
 */
export function buildShareText(heading: string, songs: SongDraft[]): string {
  const lines = [`*${heading}*`, "Daftar lagu", ""];
  const { nums, far } = medleyNumbering(songs);
  songs.forEach((s, i) => {
    const name = s.medley && s.medleyGroup == null ? s.title : s.artist ? `${s.title} – ${s.artist}` : s.title;
    const code = hymnCodeFor(s.category, s.hymnCode);
    const full = code ? `${code} ${name}` : name;
    lines.push(nums[i] == null ? `Medley *${full}*` : `${nums[i]}. *${full}*`);
    if (s.youtubeUrl) lines.push(s.youtubeUrl);
    if (s.arrangement.length) lines.push(`_(${s.arrangement.join(" – ")})_`);
    if (s.songKey) lines.push(`Nada dasar: ${s.songKey}`);
    if (far[i]!.length) lines.push(`Medley dengan lagu no. ${far[i]!.join(", ")}`);
    if (s.note) lines.push(`Catatan: ${s.note}`);
    lines.push("");
  });
  return lines.join("\n").trim();
}

/** Tanda isi daftar untuk memutuskan apakah ada yang berubah (tanpa tautan chord, karena tidak selalu terlihat oleh penyimpan). */
export const songsSignature = (songs: SongDraft[]): string =>
  JSON.stringify(songs.map((s) => [s.title.trim(), s.artist.trim(), s.youtubeUrl.trim(), s.arrangement, s.medley, s.medleyGroup ?? null, s.note.trim(), s.songKey, s.category ?? "NON_HYMN", hymnCodeFor(s.category, s.hymnCode)]));

/** Nama langkah berikutnya bila bagian yang sama diketuk lagi: "Chorus" lalu "Chorus 2", "Chorus 3". */
export function nextStepName(current: string[], name: string): string {
  const base = (s: string) => s.replace(/\s*(?:[x×]\s*\d+|\d+\s*[x×]?)$/i, "").trim().toLowerCase();
  const n = current.filter((s) => base(s) === base(name)).length;
  return n === 0 ? name : `${name} ${n + 1}`;
}
