"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";

/**
 * Tombol aksi yang seragam di seluruh aplikasi:
 * - IconButton: tombol ikon saja (ubah, hapus, ganti, tutup) dengan tooltip nama saat disorot mouse atau difokus keyboard (tooltip tidak terpotong daftar yang bisa digeser).
 * - RowActions: pasangan ubah + hapus di ujung baris daftar.
 * - AddButton / AddLink: tombol tambah dengan ikon plus (primary, soft, atau dashed untuk tambah di dalam daftar).
 */
const PATHS = {
  plus: <path d="M12 5v14M5 12h14" />,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  trash: <><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v5M14 11v5" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  swap: <><path d="M7 7h11" /><path d="m15 4 3 3-3 3" /><path d="M17 17H6" /><path d="m9 14-3 3 3 3" /></>,
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-[18px]" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
  );
}

/**
 * Tooltip nama tombol. Digambar di lapisan tersendiri di atas halaman (fixed, lewat portal), bukan di dalam baris tombol,
 * supaya tidak terpotong atau memunculkan scrollbar di daftar atau tabel yang bisa digeser.
 */
function Tip({ label, rect }: { label: string; rect: DOMRect }) {
  const below = rect.top < 44; // tidak muat di atas: tampil di bawah tombol
  const x = Math.min(Math.max(rect.left + rect.width / 2, 70), window.innerWidth - 70);
  return createPortal(
    <span role="tooltip" style={{ position: "fixed", left: x, top: below ? rect.bottom + 6 : rect.top - 6, transform: below ? "translateX(-50%)" : "translate(-50%, -100%)" }}
      className="pointer-events-none z-[1000] whitespace-nowrap rounded-lg bg-[#171A2C] px-2.5 py-1 text-xs font-bold text-white shadow-lg">{label}</span>,
    document.body,
  );
}

export function IconButton({ label, icon, onClick, tone = "default", size = "md", disabled, type = "button", className = "" }: {
  label: string; icon: IconName; onClick?: () => void; tone?: "default" | "danger"; size?: "md" | "sm"; disabled?: boolean; type?: "button" | "submit"; className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const show = () => { if (ref.current) setRect(ref.current.getBoundingClientRect()); };
  const hide = () => setRect(null);
  useEffect(() => { // digeser atau ukuran berubah: sembunyikan, supaya tidak tertinggal di tempat lama
    if (!rect) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => { window.removeEventListener("scroll", hide, true); window.removeEventListener("resize", hide); };
  }, [rect]);
  const tones = tone === "danger"
    ? "text-[#9B1C1C] hover:border-[#F0C9C9] hover:bg-[#FFF5F5]"
    : "text-[var(--ink-2)] hover:bg-[var(--bg)] hover:text-[var(--primary-ink)]";
  return (
    <span className="inline-flex flex-none">
      <button ref={ref} type={type} disabled={disabled} aria-label={label}
        onClick={() => { hide(); onClick?.(); }}
        onMouseEnter={show} onMouseLeave={hide} onPointerDown={hide} onBlur={hide}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) show(); }}
        className={`grid ${size === "sm" ? "size-8" : "size-9"} place-items-center rounded-[10px] border border-[var(--line)] bg-white transition-colors disabled:opacity-50 ${tones} ${className}`}>
        <Icon name={icon} className={size === "sm" ? "size-4" : "size-[18px]"} />
      </button>
      {rect && <Tip label={label} rect={rect} />}
    </span>
  );
}

/** Ubah + hapus di ujung baris daftar. `onDelete` kosong = tombol hapus tidak ditampilkan. */
export function RowActions({ onEdit, onDelete, editLabel = "Ubah", deleteLabel = "Hapus", disabled, size = "md" }: {
  onEdit?: () => void; onDelete?: () => void; editLabel?: string; deleteLabel?: string; disabled?: boolean; size?: "md" | "sm";
}) {
  return (
    <span className="flex flex-none items-center gap-1.5">
      {onEdit && <IconButton label={editLabel} icon="edit" onClick={onEdit} disabled={disabled} size={size} />}
      {onDelete && <IconButton label={deleteLabel} icon="trash" tone="danger" onClick={onDelete} disabled={disabled} size={size} />}
    </span>
  );
}

const ADD_BASE = "inline-flex items-center justify-center gap-2 font-bold transition-colors disabled:opacity-50";
const ADD_VARIANT = {
  primary: "h-11 rounded-xl bg-[var(--primary)] px-4 text-sm text-white hover:brightness-110",
  soft: "h-10 rounded-xl border border-[#D0D3E8] bg-white px-3.5 text-[13px] text-[var(--primary-ink)] hover:bg-[#f3f4f9]",
  chip: "h-9 rounded-xl border border-dashed border-[#B9BDDA] px-3.5 text-[13px] text-[var(--primary-ink)] hover:bg-[#f3f4fb]",
  dashed: "h-10 w-full rounded-xl border border-dashed border-[#B9BDDA] text-sm text-[var(--primary-ink)] hover:bg-[#f3f4fb]",
} as const;
type AddVariant = keyof typeof ADD_VARIANT;

export function AddButton({ label, onClick, variant = "primary", disabled, type = "button", className = "" }: {
  label: ReactNode; onClick?: () => void; variant?: AddVariant; disabled?: boolean; type?: "button" | "submit"; className?: string;
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${ADD_BASE} ${ADD_VARIANT[variant]} ${className}`}>
      <Icon name="plus" className="size-4" />{label}
    </button>
  );
}

/** Tautan bergaya tombol tambah (mis. "Buat jadwal" di judul halaman, server component). */
export function AddLink({ href, label, variant = "primary", className = "" }: { href: string; label: string; variant?: AddVariant; className?: string }) {
  return (
    <Link href={href} className={`${ADD_BASE} ${ADD_VARIANT[variant]} ${className}`}>
      <Icon name="plus" className="size-4" />{label}
    </Link>
  );
}
