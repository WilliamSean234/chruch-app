import Link from "next/link";
import { themeColor } from "@/lib/devotionThemeColors";
import ThemeChip from "./ThemeChip";
import { dayShort, STATE_CHIP, timeLabel, type DevotionItem } from "./devotionUi";

/** Tab Kelola (hanya Penulis Renungan dan Superadmin): semua renungan dengan statusnya. Ketuk untuk mengubah. */
export default function DevotionManage({ items }: { items: DevotionItem[] }) {
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[13.5px] font-medium leading-relaxed text-[var(--ink-2)]">Ketuk renungan untuk mengubah. Yang sudah terbit tetap bisa diperbaiki, tanpa notifikasi baru.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/renungan/tema" className="flex h-11 items-center rounded-xl border border-[#D0D3E8] bg-white px-4 text-sm font-bold text-[var(--primary-ink)] hover:bg-[#f3f4f9]">Kelola tema</Link>
          <Link href="/renungan/baru" className="flex h-11 items-center rounded-xl bg-[var(--primary)] px-5 text-sm font-extrabold text-white hover:brightness-110">+ Tulis renungan</Link>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="m-0 rounded-[20px] border border-[var(--line)] bg-white p-6 text-sm font-semibold text-[var(--ink-2)]">Belum ada renungan. Tulis yang pertama.</p>
      ) : (
        <ul className="m-0 list-none overflow-hidden rounded-[20px] border border-[var(--line)] bg-white p-0 lg:grid lg:grid-cols-2 lg:gap-4 2xl:grid-cols-3 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent">
          {items.map((i) => {
            const chip = STATE_CHIP[i.state];
            return (
              <li key={i.id} className="border-b border-[var(--line-2)] last:border-b-0 lg:overflow-hidden lg:rounded-[20px] lg:border lg:border-[var(--line)] lg:bg-white lg:last:border-b">
                <Link href={`/renungan/${i.id}/ubah`} className="flex items-center gap-3 border-l-4 px-4 py-3.5 hover:bg-[var(--bg)]" style={{ borderLeftColor: i.theme ? themeColor(i.theme.color).solid : "transparent" }}>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {i.theme && <ThemeChip theme={i.theme} className="mb-0.5 self-start" />}
                    <span className="text-[15px] font-extrabold leading-snug">{i.title}</span>
                    <span className="text-[13px] font-medium text-[var(--ink-2)]">{i.reference} · {i.publishAt ? `${dayShort(i.publishAt)} ${timeLabel(i.publishAt)}` : "belum ada tanggal"}</span>
                    <span className="text-[12.5px] font-medium text-[var(--ink-2)]">Oleh {i.author}</span>
                  </span>
                  <span className={`flex-none whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-extrabold ${chip.cls}`}>{chip.text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
