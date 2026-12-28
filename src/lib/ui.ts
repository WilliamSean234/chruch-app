/** Helper tampilan (aman dipakai di server maupun klien). */
export const TZ = "Asia/Jakarta";

export const ymd = (d: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
export const hm = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));
export const dayLong = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(d));
export const dayShort = (d: Date | string) => new Intl.DateTimeFormat("id-ID", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(new Date(d));

/** Tanggal 1 sampai tanggal terakhir bulan dari `iso` (YYYY-MM-DD): isian awal semua filter "Dari – Sampai". */
export function monthRange(iso: string) {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** Jendela bulan yang dimuat di Jadwal saya: sekian bulan ke belakang dan ke depan dari bulan ini. */
export const MONTHS_BACK = 3;
export const MONTHS_AHEAD = 6;

export const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export const WEEKDAYS = ["MIN", "SEN", "SEL", "RAB", "KAM", "JUM", "SAB"];

/** Kotak kalender sebulan penuh (mulai Minggu), termasuk hari dari bulan sebelum/sesudahnya. */
export function monthGrid(year: number, month0: number) {
  const first = new Date(Date.UTC(year, month0, 1));
  const dim = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const offset = first.getUTCDay();
  const total = Math.ceil((offset + dim) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(Date.UTC(year, month0, 1 - offset + i));
    return { iso: d.toISOString().slice(0, 10), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month0, weekday: d.getUTCDay() };
  });
}

export type EventTone = { bg: string; fg: string; dot: string; short: string };

/**
 * Warna yang bisa dipilih penjadwal untuk satu acara (mis. Natal). Sengaja tidak memakai warna yang sudah dipegang jenis lain
 * (lihat RESERVED_COLORS) supaya tanggal dengan acara khusus tidak tertukar dengan ibadah, latihan, rapat, atau ulang tahun.
 */
export const EVENT_COLORS = {
  merah: { label: "Merah", bg: "#FBE4E8", fg: "#8B1230", dot: "#C41E3A" },
  hijau: { label: "Hijau daun", bg: "#E3F3E7", fg: "#14532D", dot: "#2E7D32" },
  langit: { label: "Biru langit", bg: "#DDEEFA", fg: "#0C4A6E", dot: "#0284C7" },
  lime: { label: "Lime", bg: "#EEF6D8", fg: "#3F5F0B", dot: "#65A30D" },
  cokelat: { label: "Cokelat", bg: "#EFE5DA", fg: "#5B3A1E", dot: "#8A5A2B" },
  arang: { label: "Arang", bg: "#E5E7EB", fg: "#111827", dot: "#1F2937" },
} as const;
export type EventColorKey = keyof typeof EVENT_COLORS;
export const EVENT_COLOR_KEYS = Object.keys(EVENT_COLORS) as [EventColorKey, ...EventColorKey[]];
export const isEventColor = (k: unknown): k is EventColorKey => typeof k === "string" && k in EVENT_COLORS;

/** Warna bebas: kode hex #RRGGBB (dari pemilih warna lengkap). Disimpan apa adanya di colorKey, huruf besar. */
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (k: unknown): k is string => typeof k === "string" && HEX_COLOR_RE.test(k);
const mixHex = (hex: string, to: number, t: number) =>
  "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, "0")).join("");
/** Latar = warna sangat muda, teks = warna gelap, titik = warna aslinya. */
export const toneFromHex = (hex: string) => ({ bg: mixHex(hex, 255, 0.86), fg: mixHex(hex, 0, 0.58), dot: hex.toUpperCase() });
/** Nama warna untuk ditampilkan: preset punya nama, warna bebas memakai kodenya. */
export const colorLabel = (k: string | null | undefined) => (isEventColor(k) ? EVENT_COLORS[k].label : isHexColor(k) ? k.toUpperCase() : "Otomatis");

/** Warna yang sudah dipakai jenis kegiatan bawaan, ditampilkan di pemilih warna sebagai info. */
export const RESERVED_COLORS: { label: string; dot: string }[] = [
  { label: "Minggu", dot: "#3037A8" },
  { label: "Mandarin", dot: "#B7791F" },
  { label: "Fellowship", dot: "#0F766E" },
  { label: "Latihan", dot: "#6B7090" },
  { label: "Rapat", dot: "#C0562D" },
  { label: "Ulang tahun", dot: "#D6336C" },
];

/** Penanda di tanggal untuk acara khusus (kalender). LINGKARAN = coretan tangan berwarna acara; sisanya stiker. */
export const EVENT_MARKERS = {
  LINGKARAN: "Coret",
  POHON: "Pohon",
  BINTANG: "Bintang",
  SALIB: "Salib",
  HATI: "Hati",
} as const;
export type EventMarker = keyof typeof EVENT_MARKERS;
export const EVENT_MARKER_KEYS = Object.keys(EVENT_MARKERS) as [EventMarker, ...EventMarker[]];
export const isEventMarker = (k: unknown): k is EventMarker => typeof k === "string" && k in EVENT_MARKERS;

/**
 * Warna per jenis acara (dikenali dari judulnya, jadi acara dinamis tetap punya warna).
 * `colorKey` = warna pilihan penjadwal untuk acara ini; bila ada, mengalahkan warna dari judul.
 */
export function toneFor(title: string, colorKey?: string | null): EventTone {
  const short0 = title.replace(/^ibadah\s+/i, "");
  if (isEventColor(colorKey)) { const c = EVENT_COLORS[colorKey]; return { bg: c.bg, fg: c.fg, dot: c.dot, short: short0 }; }
  if (isHexColor(colorKey)) return { ...toneFromHex(colorKey), short: short0 };
  const t = title.toLowerCase();
  const short = title.replace(/^ibadah\s+/i, "");
  if (t.includes("fellowship")) return { bg: "#DDF3EF", fg: "#0B5F57", dot: "#0F766E", short };
  if (t.includes("mandarin")) return { bg: "#FBEFD6", fg: "#6F4304", dot: "#B7791F", short };
  // Ibadah Minggu I dan II selalu sama warnanya ("minggu i" juga mengenai "minggu ii")
  if (t.includes("minggu i")) return { bg: "#E8E9FA", fg: "#2A2F8F", dot: "#3037A8", short };
  return { bg: "#E9ECF3", fg: "#2F3550", dot: "#5B6285", short };
}
export const REHEARSAL_TONE: EventTone = { bg: "#ECEEF4", fg: "#3A3F58", dot: "#6B7090", short: "Latihan" };
/** Peminjaman ruangan (dicatat Admin Ruangan). */
export const LOAN_TONE: EventTone = { bg: "#EAF3DD", fg: "#3F5F12", dot: "#7BA23A", short: "Pinjam" };

export const STATUS_LABEL: Record<string, { text: string; bg: string; fg: string }> = {
  PUBLISHED: { text: "Terbit", bg: "#E3F3E7", fg: "#1B6B34" },
  DRAFT: { text: "Draf", bg: "#FBEFD6", fg: "#6F4304" },
  CANCELLED: { text: "Dibatalkan", bg: "#FBE4E4", fg: "#9B1C1C" },
};

export const ROLE_LABEL: Record<string, string> = {
  SUPERADMIN: "Superadmin", PENJADWAL: "Penjadwal", ADMIN_TIM: "Admin Tim", ADMIN_JEMAAT: "Admin Jemaat", ADMIN_RUANGAN: "Admin Ruangan", PENULIS_RENUNGAN: "Penulis Renungan", PETUGAS_ABSEN: "Petugas Absen", PELAYAN: "Pelayan", PENGAWAS: "Pengawas",
};

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** "Lantai 4" untuk ruangan berlantai; kosong bila lantainya belum diisi. */
export const floorText = (floor: number | null | undefined) => (floor === null || floor === undefined ? "" : floor === 0 ? "Lantai dasar" : floor < 0 ? `Basement ${-floor}` : `Lantai ${floor}`);

/** Kunci sessionStorage: layar pembuka tampil sekali tiap aplikasi dibuka (satu sesi), tidak di tiap pindah halaman atau muat ulang. */
export const SPLASH_KEY = "splash-seen";
/** Dijalankan di <body> sebelum halaman tampil: bila sesi ini sudah melihat layar pembuka, sembunyikan sejak awal (tanpa berkedip). */
export const SPLASH_GUARD = `try{if(sessionStorage.getItem("${SPLASH_KEY}"))document.documentElement.dataset.splash="off"}catch(e){}`;

/** Warna tetap untuk satu tim (dari namanya), supaya kelompok petugas mudah dibedakan. */
const TEAM_TONES: EventTone[] = [
  { bg: "#E8E9FA", fg: "#2A2F8F", dot: "#3037A8", short: "" },
  { bg: "#DDF3EF", fg: "#0B5F57", dot: "#0F766E", short: "" },
  { bg: "#FBEFD6", fg: "#6F4304", dot: "#B7791F", short: "" },
  { bg: "#FBE3EA", fg: "#8A1C3E", dot: "#C2255C", short: "" },
  { bg: "#E6F3DF", fg: "#2B5E12", dot: "#4C9A2A", short: "" },
  { bg: "#EFE5F8", fg: "#5A2A86", dot: "#7E3FB5", short: "" },
  { bg: "#FDE7DA", fg: "#8A3A0E", dot: "#D2641C", short: "" },
  { bg: "#DEEEF9", fg: "#0F4C75", dot: "#2A86C4", short: "" },
];
export function teamTone(name: string): EventTone {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TEAM_TONES[h % TEAM_TONES.length]!;
}
