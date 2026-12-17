export type DevotionItem = {
  id: string; title: string; reference: string; verseText: string; body: string; reflection: string; reflectionOptions: string[]; answer?: { choice: string; text: string } | null; prayer: string; shareLine: string; videoUrl: string; videoNote: string; state: "DRAFT" | "SCHEDULED" | "LIVE"; notify: boolean; notified: boolean;
  publishAt: string | null; date: string | null; time: string | null; author: string; read?: boolean;
  theme: { id: string; name: string; color: string } | null;
};

export type ThemeItem = { id: string; name: string; description: string; color: string; total: number; live: number };

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...o }).format(new Date(iso));
export const dayLabel = (iso: string) => fmt(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const dayShort = (iso: string) => fmt(iso, { weekday: "short", day: "numeric", month: "short" });
export const timeLabel = (iso: string) => fmt(iso, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(":", ".");
export const sameDay = (a: string, b: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(a)) === new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(b);

export const STATE_CHIP: Record<DevotionItem["state"], { text: string; cls: string }> = {
  DRAFT: { text: "Draf", cls: "bg-[#ECEEF4] text-[#3A3F58]" },
  SCHEDULED: { text: "Terjadwal", cls: "bg-[#FBEFD6] text-[#6F4304]" },
  LIVE: { text: "Terbit", cls: "bg-[#E3F1EC] text-[#1F5F4A]" },
};
