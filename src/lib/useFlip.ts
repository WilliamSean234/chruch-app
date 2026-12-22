"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Daftar yang urutannya berubah: setiap anak (data-flip="kunci") meluncur dari posisi lamanya ke posisi barunya,
 * bukan melompat (teknik FLIP). Pasang `ref` pada pembungkus; `order` = urutan kunci (berubah => animasi jalan).
 * Posisi dibaca dari offsetTop/Left, jadi tidak terpengaruh scroll. Mati bila HP memakai "kurangi animasi".
 */
export function useFlip<T extends HTMLElement>(order: string) {
  const ref = useRef<T>(null);
  const last = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { x: number; y: number }>();
    el.querySelectorAll<HTMLElement>(":scope > [data-flip]").forEach((c) => {
      const k = c.dataset.flip!;
      const pos = { x: c.offsetLeft, y: c.offsetTop };
      next.set(k, pos);
      const prev = last.current.get(k);
      if (!prev || reduce) return;
      const dx = prev.x - pos.x;
      const dy = prev.y - pos.y;
      if (dx || dy) c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(0.3, 1.1, 0.4, 1)" });
    });
    last.current = next;
  }, [order]);
  return ref;
}
