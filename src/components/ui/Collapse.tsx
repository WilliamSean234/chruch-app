"use client";

import type { ReactNode } from "react";

/**
 * Bagian yang bisa dilipat dengan animasi tinggi (grid 0fr ke 1fr). Isi tetap terpasang agar gerakannya mulus;
 * saat tertutup disembunyikan dari pembaca layar dan tidak bisa difokus (inert). Jarak atas 8px ikut dilipat.
 */
export default function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!open}
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="flex flex-col gap-2 pt-2">{children}</div>
      </div>
    </div>
  );
}

/** Panah lipat: ▸ yang berputar 90° menjadi ▾ (bukan ganti karakter). */
export function Chevron({ open, className = "" }: { open: boolean; className?: string }) {
  return <span aria-hidden="true" className={`inline-block transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-90" : ""} ${className}`}>▸</span>;
}
