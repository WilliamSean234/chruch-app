/**
 * Aturan murni peminjaman ruangan (tanpa database), supaya mudah diuji.
 * Peminjaman dicatat oleh Admin Ruangan: siapa yang meminjam, dari kelompok apa, untuk acara apa, di ruangan dan jam berapa.
 */

export const LOAN_LIMITS = { name: 80, group: 80, purpose: 120, maxHours: 12 } as const;

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Pesan galat untuk jam yang tidak boleh dipakai; null bila boleh. Jam berbentuk "HH:MM" pada hari yang sama. */
export function loanTimeError(startTime: string, endTime: string): string | null {
  const s = minutes(startTime);
  const e = minutes(endTime);
  if (e <= s) return "Jam selesai harus setelah jam mulai.";
  if (e - s > LOAN_LIMITS.maxHours * 60) return `Peminjaman paling lama ${LOAN_LIMITS.maxHours} jam.`;
  return null;
}

/** Sebutan singkat di papan ruangan dan pesan bentrok: "Rapat panitia natal (Pemuda)". */
export const loanLabel = (purpose: string, groupName: string): string => `${purpose} (${groupName})`;

/** Hapus spasi ganda di tengah dan tepi, supaya "  Rapat   panitia " sama dengan "Rapat panitia". */
export const tidy = (s: string): string => s.replace(/\s+/g, " ").trim();
