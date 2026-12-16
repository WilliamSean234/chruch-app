/** Tautan dari notifikasi ke rincian satu acara di Jadwal saya: rinciannya langsung terbuka, bisa langsung di tab tertentu. */
export type SayaTab = "saya" | "petugas" | "lagu";
export const SAYA_TABS: readonly SayaTab[] = ["saya", "petugas", "lagu"];
export const sayaEventUrl = (eventId: string, tab?: SayaTab): string => `/saya?acara=${encodeURIComponent(eventId)}${tab ? `&tab=${tab}` : ""}`;
/** Membaca parameter tautan; tab yang tidak dikenal diabaikan. */
export function parseSayaFocus(acara: string | undefined, tab: string | undefined): { eventId: string; tab?: SayaTab } | null {
  if (!acara) return null;
  return { eventId: acara, ...(SAYA_TABS.includes(tab as SayaTab) ? { tab: tab as SayaTab } : {}) };
}
