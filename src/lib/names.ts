/**
 * Gelar formal di depan nama (Ev., Pdt., Pnt., Dkn., Dr., dst.). Gelar bukan bagian dari nama asli: "Ev. Andreias" dan "Andreias" orang yang sama.
 * Sapaan akrab (Ko, Ce, Kak, Om, Tante, Pak, Bu) dipisah: bukan gelar, tetapi juga bukan bagian nama asli (biasanya masuk nama panggilan).
 */
export const FORMAL_TITLES = new Set(["pdt", "pdm", "pdp", "ps", "pt", "pnt", "dkn", "dkm", "ptr", "ev", "evg", "vik", "dr", "drs", "ir", "prof", "bpk", "bapak", "ibu", "sdr", "sdri", "mr", "mrs"]);
const SAPAAN = new Set(["ko", "koko", "ce", "cece", "ci", "cici", "kak", "kk", "om", "tante", "pak", "bu", "bro", "sis", "suk", "sukong", "cik"]);
const TITLES = [...FORMAL_TITLES, "kak", "ko", "cik"];

const wordKey = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Buang gelar formal di depan nama (huruf kecil, tanda baca dirapikan). "Ev. Andreias" menjadi "andreias". Nama yang hanya berisi gelar dibiarkan. */
export function stripFormalTitles(name: string): string {
  const w = name.toLowerCase().replace(/[.,]/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  while (w.length > 1 && FORMAL_TITLES.has(w[0]!)) w.shift();
  return w.join(" ");
}

/**
 * Pisahkan nama di file jadwal menjadi gelar, nama asli, dan nama panggilan, untuk mengisi formulir orang baru.
 * "Ev. Andreias" → gelar "Ev.", nama "Andreias". "Pdt. Dr. Budi" → gelar "Pdt. Dr.", nama "Budi". "Ko Yosi" → nama "Yosi", panggilan "Ko Yosi".
 */
export function splitName(raw: string): { title: string; name: string; nickname: string } {
  const words = raw.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  const titles: string[] = [];
  while (words.length > 1 && FORMAL_TITLES.has(wordKey(words[0]!))) {
    const t = words.shift()!.replace(/,$/, "");
    titles.push(/\.$/.test(t) || t.length > 4 ? t : `${t}.`);
  }
  let nickname = "";
  if (words.length > 1 && SAPAAN.has(wordKey(words[0]!))) { nickname = words.join(" "); words.shift(); }
  return { title: titles.join(" ").slice(0, 20), name: words.join(" "), nickname: nickname.slice(0, 40) };
}

/** Kunci pembanding nama: huruf kecil, tanpa gelar dan tanda baca, spasi dirapikan. Cegah orang dobel. */
export function nameKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && TITLES.includes(words[0])) words.shift();
  return words.join(" ");
}

/** Usia penuh pada hari ini menurut zona waktu gereja; null bila tanggal lahir kosong. */
export function ageFrom(birthDate: Date | null, now = new Date(), tz = process.env.APP_TIMEZONE ?? "Asia/Jakarta"): number | null {
  if (!birthDate) return null;
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  const [y, m, d] = p;
  let age = y - birthDate.getUTCFullYear();
  const bm = birthDate.getUTCMonth() + 1;
  if (m < bm || (m === bm && d < birthDate.getUTCDate())) age--;
  return age;
}
