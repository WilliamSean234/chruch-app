"use client";

import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type PointerEvent as RPointerEvent } from "react";

export type DragHandleProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "style">;

type Pos = { x: number; y: number };
type Drag = { i: number; startY: number; rects: { top: number; h: number }[]; gap: number; to: number };

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Daftar yang bisa diurutkan. Pasang `ref` pada pembungkus; tiap anak diberi `data-flip="kunci"`.
 * - Urutan berubah (tombol naik/turun, atau lepas seret): anak meluncur ke tempat barunya (FLIP).
 * - Seret: `handle(i)` dipasang pada pegangan item ke-i. Item mengikuti jari, item lain bergeser memberi tempat,
 *   lalu saat dilepas `onMove(dari, ke)` dipanggil. Selama animasi hanya transform yang berubah.
 * `order` = urutan kunci digabung, berubah => animasi jalan.
 */
export function useSortable<T extends HTMLElement>(order: string, onMove: (from: number, to: number) => void) {
  const ref = useRef<T>(null);
  const last = useRef(new Map<string, Pos>());
  const dropped = useRef(false);
  const drag = useRef<Drag | null>(null);
  const move = useRef(onMove);
  move.current = onMove;
  const items = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(":scope > [data-flip]") ?? []);

  useLayoutEffect(() => {
    const fromDrop = dropped.current;
    dropped.current = false;
    const next = new Map<string, Pos>();
    const skip = fromDrop || reduced();
    for (const c of items()) {
      if (fromDrop) { c.style.transition = ""; c.style.transform = ""; c.style.zIndex = ""; c.style.boxShadow = ""; c.style.position = ""; }
      const k = c.dataset.flip!;
      const pos = { x: c.offsetLeft, y: c.offsetTop };
      next.set(k, pos);
      const prev = last.current.get(k);
      if (!prev || skip) continue;
      const dx = prev.x - pos.x;
      const dy = prev.y - pos.y;
      if (dx || dy) c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(0.3, 1.1, 0.4, 1)" });
    }
    last.current = next;
  }, [order]);

  const reset = (animate: boolean) => {
    for (const c of items()) {
      c.style.transition = animate ? "transform 200ms ease-out, box-shadow 200ms ease-out" : "";
      c.style.transform = "";
      c.style.boxShadow = "";
      if (animate) setTimeout(() => { c.style.transition = ""; c.style.zIndex = ""; c.style.position = ""; }, 220);
      else { c.style.zIndex = ""; c.style.position = ""; }
    }
  };

  const handle = (i: number): DragHandleProps => ({
    style: { touchAction: "none", cursor: "grab" },
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const els = items();
      if (els.length < 2) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const rects = els.map((c) => { const r = c.getBoundingClientRect(); return { top: r.top, h: r.height }; });
      const gap = Math.max(0, rects[1]!.top - (rects[0]!.top + rects[0]!.h));
      drag.current = { i, startY: e.clientY, rects, gap, to: i };
      els.forEach((c, j) => {
        c.style.position = "relative";
        if (j === i) { c.style.transition = "box-shadow 160ms ease-out"; c.style.zIndex = "30"; c.style.boxShadow = "0 14px 30px -12px rgba(30,35,80,.4)"; }
        else c.style.transition = reduced() ? "" : "transform 200ms ease-out";
      });
    },
    onPointerMove: (e: RPointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (!d) return;
      const els = items();
      const dy = e.clientY - d.startY;
      const me = d.rects[d.i]!;
      const center = me.top + me.h / 2 + dy;
      let to = 0;
      d.rects.forEach((r, j) => { if (j !== d.i && r.top + r.h / 2 < center) to++; });
      d.to = to;
      const shift = me.h + d.gap;
      els.forEach((c, j) => {
        if (j === d.i) c.style.transform = `translateY(${dy}px)`;
        else if (d.i < to && j > d.i && j <= to) c.style.transform = `translateY(${-shift}px)`;
        else if (to < d.i && j >= to && j < d.i) c.style.transform = `translateY(${shift}px)`;
        else c.style.transform = "";
      });
    },
    onPointerUp: () => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (d.to === d.i) { reset(true); return; }
      dropped.current = true; // gaya seret dibersihkan di layout effect, tepat saat urutan baru tampil
      move.current(d.i, d.to);
    },
    onPointerCancel: () => { if (drag.current) { drag.current = null; reset(true); } },
  });

  return { ref, handle };
}
