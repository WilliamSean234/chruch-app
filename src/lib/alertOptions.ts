/** Pilihan waktu alert pelayan. Aman dipakai di sisi browser (tanpa impor server). */
export const ALERT_OPTIONS = [
  { minutes: 0, label: "Saat acara dimulai" },
  { minutes: 5, label: "5 menit sebelumnya" },
  { minutes: 10, label: "10 menit sebelumnya" },
  { minutes: 15, label: "15 menit sebelumnya" },
  { minutes: 30, label: "30 menit sebelumnya" },
  { minutes: 60, label: "1 jam sebelumnya" },
  { minutes: 120, label: "2 jam sebelumnya" },
  { minutes: 1440, label: "1 hari sebelumnya" },
  { minutes: 2880, label: "2 hari sebelumnya" },
] as const;

export const ALERT_SLOTS = [1, 2] as const;
export type AlertSlot = (typeof ALERT_SLOTS)[number];
export const MAX_ALERT_MINUTES = 2880;

const VALID = new Set<number>(ALERT_OPTIONS.map((o) => o.minutes));
export const isAlertMinutes = (v: unknown): v is number => typeof v === "number" && VALID.has(v);
export const alertLabel = (minutes: number | null) => (minutes === null ? "Tidak ada" : ALERT_OPTIONS.find((o) => o.minutes === minutes)?.label ?? `${minutes} menit sebelumnya`);

/** Saat alert berbunyi. */
export const alertFireAt = (startsAt: Date | string | number, minutes: number) => new Date(new Date(startsAt).getTime() - minutes * 60_000);

/** Kalimat "mulai ... lagi" untuk judul pesan. */
export function alertWhen(minutes: number): string {
  if (minutes === 0) return "dimulai sekarang";
  if (minutes < 60) return `${minutes} menit lagi`;
  if (minutes < 1440) return minutes % 60 === 0 ? `${minutes / 60} jam lagi` : `${minutes} menit lagi`;
  return `${minutes / 1440} hari lagi`;
}
