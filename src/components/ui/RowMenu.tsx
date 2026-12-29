"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Menu tiga titik di ujung baris tabel: satu tombol yang membuka semua aksi baris itu.
 * Digambar lewat portal dengan posisi fixed supaya tidak terpotong tabel yang bisa digeser; menutup saat klik di luar, Escape, atau halaman digeser.
 */
const I = {
  dots: <><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>,
  user: <><circle cx="12" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /></>,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>,
  key: <><path d="m21 2-9.6 9.6" /><circle cx="7.5" cy="15.5" r="5.5" /><path d="m15.5 7.5 3 3L22 7l-3-3" /></>,
  shield: <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />,
  shieldCheck: <><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m9 12 2 2 4-4" /></>,
  shieldOff: <><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m3 3 18 18" /></>,
  userX: <><circle cx="9" cy="7" r="4" /><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2" /><path d="m17 8 5 5M22 8l-5 5" /></>,
  userCheck: <><circle cx="9" cy="7" r="4" /><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2" /><path d="m16 11 2 2 4-4" /></>,
} as const;
export type MenuIcon = Exclude<keyof typeof I, "dots">;

export type MenuItem = { label: string; icon: MenuIcon; onClick: () => void; tone?: "danger"; show?: boolean };
/** "sep" = garis pemisah kelompok; garis di ujung atau dobel otomatis dibuang. */
export type MenuEntry = MenuItem | "sep";

function Svg({ children, className = "size-[17px]" }: { children: ReactNode; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

const W = 232;

export default function RowMenu({ label, entries }: { label: string; entries: MenuEntry[] }) {
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);

  const clean: MenuEntry[] = [];
  for (const e of entries) {
    if (e !== "sep" && e.show === false) continue;
    if (e === "sep" && (clean.length === 0 || clean[clean.length - 1] === "sep")) continue;
    clean.push(e);
  }
  while (clean[clean.length - 1] === "sep") clean.pop();

  const close = () => setPos(null);
  function toggle() {
    if (pos) return close();
    const r = btn.current!.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.right - W), window.innerWidth - W - 8);
    const needed = clean.length * 38 + 16;
    setPos(window.innerHeight - r.bottom < needed && r.top > needed ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
  }

  useEffect(() => {
    if (!pos) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); btn.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = [...(box.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    box.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  if (!clean.some((e) => e !== "sep")) return null;
  return (
    <>
      <button ref={btn} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={!!pos} onClick={toggle}
        className={`inline-grid size-8 place-items-center rounded-lg border border-[var(--line)] text-[var(--ink-2)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary-ink)] ${pos ? "bg-[var(--primary-soft)] text-[var(--primary-ink)]" : "bg-white"}`}>
        <Svg className="size-[18px]">{I.dots}</Svg>
      </button>
      {pos && createPortal(
        <div ref={box} role="menu" aria-label={label} style={{ position: "fixed", left: pos.left, top: pos.top, bottom: pos.bottom, width: W }}
          className="z-[1000] rounded-xl border border-[var(--line)] bg-white p-1.5 text-left shadow-[0_8px_24px_rgba(20,24,50,0.14)]">
          {clean.map((e, i) => e === "sep"
            ? <div key={`s${i}`} role="separator" className="mx-1 my-1 h-px bg-[var(--line-2)]" />
            : (
              <button key={e.label} type="button" role="menuitem" onClick={() => { close(); e.onClick(); }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold focus:outline-none ${e.tone === "danger" ? "text-[#9B1C1C] hover:bg-[#FFF5F5] focus:bg-[#FFF5F5]" : "text-[var(--ink)] hover:bg-[var(--primary-soft)] focus:bg-[var(--primary-soft)]"}`}>
                <span className={e.tone === "danger" ? "" : "text-[var(--ink-2)]"}><Svg>{I[e.icon]}</Svg></span>{e.label}
              </button>
            ))}
        </div>,
        document.body,
      )}
    </>
  );
}
