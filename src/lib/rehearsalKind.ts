/** Jenis sesi latihan dan selisih harinya dengan ibadah: dipakai form acara, kalender, dan Jadwal saya agar tampilannya sama. */
export const KINDS = [["LATIHAN", "Latihan"], ["GLADI_KOTOR", "Gladi kotor"], ["GLADI_BERSIH", "Gladi bersih"]] as const;
export const isGladiKind = (k: string | undefined | null) => k === "GLADI_KOTOR" || k === "GLADI_BERSIH";
export const kindName = (k: string | undefined | null) => KINDS.find((x) => x[0] === k)?.[1] ?? "Latihan";

/** Selisih hari sesi latihan dengan ibadahnya: "H-3", "Hari H", atau "Sesudah ibadah". Tanggal berbentuk YYYY-MM-DD. */
export const hMinus = (sessionYmd: string, eventYmd: string) => {
  const t = (x: string) => Date.UTC(Number(x.slice(0, 4)), Number(x.slice(5, 7)) - 1, Number(x.slice(8, 10)));
  const n = Math.round((t(eventYmd) - t(sessionYmd)) / 86400000);
  return n > 0 ? `H-${n}` : n === 0 ? "Hari H" : "Sesudah ibadah";
};
