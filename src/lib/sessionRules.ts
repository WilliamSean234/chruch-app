/**
 * Aturan murni untuk sesi login (tanpa database, supaya mudah diuji).
 * Sesi dicabut bila dibuat sebelum `validFrom` (kata sandi diganti atau direset admin). Sesi lama tanpa cap waktu ikut dicabut
 * begitu `validFrom` terisi.
 */
export function sessionRevoked(authAt: number | undefined, validFrom: Date | null | undefined): boolean {
  if (!validFrom) return false;
  return authAt === undefined || authAt < validFrom.getTime();
}

/** Cache singkat: satu pembacaan database melayani banyak permintaan beruntun dari pengguna yang sama. */
export const LIVE_TTL_MS = 10_000;
export const LIVE_MAX = 500;

/** Akun yang bisa membuka data pribadi jemaat diminta masuk lagi setelah sesinya setua ini (sesi biasa: 30 hari). */
export const PRIVILEGED_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

/** Sesi akun berdata pribadi yang sudah lewat 7 hari. Sesi tanpa cap waktu tidak ikut, karena umurnya tidak diketahui. */
export function sessionTooOld(authAt: number | undefined, now: number, privileged: boolean): boolean {
  return privileged && authAt !== undefined && now - authAt > PRIVILEGED_SESSION_MS;
}
