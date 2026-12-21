/** Aturan murni pengingat terjadwal (jam tetap): kapan sebuah pengingat jatuh tempo. Tanpa database supaya mudah diuji. */

export const DAY_NAMES = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"] as const;

/** Pemicu luar memanggil tiap beberapa menit; pengingat tetap dikirim bila pemanggilan pertama terlambat, selama masih dalam jendela ini. */
export const NUDGE_WINDOW_MIN = 180;

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Sudah lewat jam pengingat, dan belum lewat jendela? (`now` dan `set` berbentuk "HH:MM" pada tanggal yang sama.) */
export function nudgeDue(now: string, set: string, windowMin = NUDGE_WINDOW_MIN): boolean {
  const d = minutes(now) - minutes(set);
  return d >= 0 && d < windowMin;
}

/** Hari dalam pekan untuk tanggal "YYYY-MM-DD": 0 = Minggu ... 6 = Sabtu. */
export const weekdayOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();

/** Tanggal pengingat bulanan dibatasi 1-28 supaya selalu ada di setiap bulan. */
export const MAX_NUDGE_DATE = 28;
