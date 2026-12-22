"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Angka yang menghitung dari nilai sebelumnya ke nilai baru (±450 ms). Lebar angka tetap (tabular-nums) agar teks di
 * sebelahnya tidak goyang. Muncul pertama kali langsung tanpa hitung; mati bila HP memakai "kurangi animasi".
 */
export default function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { from.current = value; setShown(value); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 450);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(start + (value - start) * eased);
      from.current = cur;
      setShown(cur);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf); // bila nilai berubah lagi di tengah jalan, lanjut dari angka yang sedang tampil
  }, [value]);
  return <span className="tabular-nums">{shown.toLocaleString("id-ID")}</span>;
}
