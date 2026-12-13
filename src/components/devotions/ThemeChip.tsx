import { themeColor } from "@/lib/devotionThemeColors";

/** Penanda tema: titik berwarna dan nama tema, dengan warna tema itu. */
export default function ThemeChip({ theme, className = "" }: { theme: { name: string; color: string } | null; className?: string }) {
  if (!theme) return null;
  const c = themeColor(theme.color);
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold ${className}`} style={{ background: c.soft, color: c.ink }}>
      <span className="size-2 flex-none rounded-full" style={{ background: c.solid }} aria-hidden="true" />
      <span className="truncate">{theme.name}</span>
    </span>
  );
}
