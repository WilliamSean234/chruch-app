/** Nilai pilihan "Di luar gereja…" pada isian ruangan di formulir acara (bukan id ruangan sungguhan). */
export const EXTERNAL_ROOM = "__di_luar_gereja__";
export const VENUE_MIN = 2;
export const VENUE_MAX = 80;

/** Nama tempat dirapikan: spasi ganda dibuang. Kosong bila belum cukup panjang. */
export const cleanVenue = (raw: string | null | undefined): string => (raw ?? "").replace(/\s+/g, " ").trim();
export const venueProblem = (raw: string | null | undefined): string | null => {
  const v = cleanVenue(raw);
  if (v.length < VENUE_MIN) return "Isi nama tempat acara di luar gereja.";
  if (v.length > VENUE_MAX) return `Nama tempat paling banyak ${VENUE_MAX} huruf.`;
  return null;
};
