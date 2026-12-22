"use client";

import { useEffect } from "react";

/**
 * Penanda tab yang bergeser mulus. Berlaku untuk setiap [role="tablist"] di aplikasi tanpa mengubah komponennya:
 * tampilan tab aktif (warna, bayangan, sudut) disalin ke sebuah penanda (::before di globals.css) yang berpindah
 * posisi dan lebar saat tab lain dipilih. Bila tab aktif tidak punya latar sama sekali, daftar tab itu dilewati.
 */
const ACTIVE = '[role="tab"][aria-selected="true"]';

export default function MotionEnhancer() {
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const seen = new WeakSet<HTMLElement>();

    const setup = (list: HTMLElement) => {
      if (seen.has(list)) return;
      seen.add(list);
      let styled = false;
      let skip = false;
      let frame = 0;

      const place = () => {
        if (skip) return;
        const tab = list.querySelector<HTMLElement>(ACTIVE);
        if (!tab || tab.offsetWidth === 0) return;
        if (!styled) {
          const cs = getComputedStyle(tab);
          const bg = cs.backgroundColor;
          if ((bg === "rgba(0, 0, 0, 0)" || bg === "transparent") && cs.boxShadow === "none") { skip = true; return; }
          list.style.setProperty("--tab-bg", bg);
          list.style.setProperty("--tab-shadow", cs.boxShadow);
          list.style.setProperty("--tab-r", cs.borderRadius);
          if (getComputedStyle(list).position === "static") list.style.position = "relative";
          styled = true;
        }
        list.style.setProperty("--tab-x", `${tab.offsetLeft}px`);
        list.style.setProperty("--tab-y", `${tab.offsetTop}px`);
        list.style.setProperty("--tab-w", `${tab.offsetWidth}px`);
        list.style.setProperty("--tab-h", `${tab.offsetHeight}px`);
        if (!list.dataset.slide) {
          list.dataset.slide = "init"; // penempatan pertama tanpa gerak
          frame = requestAnimationFrame(() => { list.dataset.slide = "on"; });
        }
      };

      place();
      const mo = new MutationObserver(place);
      mo.observe(list, { attributes: true, attributeFilter: ["aria-selected"], childList: true, subtree: true });
      const ro = new ResizeObserver(place);
      ro.observe(list);
      cleanups.push(() => { mo.disconnect(); ro.disconnect(); cancelAnimationFrame(frame); });
    };

    const scan = (root: ParentNode) => root.querySelectorAll<HTMLElement>('[role="tablist"]').forEach(setup);
    scan(document);
    const watch = new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach((n) => {
        if (!(n instanceof HTMLElement)) return;
        if (n.matches('[role="tablist"]')) setup(n);
        scan(n);
      });
    });
    watch.observe(document.body, { childList: true, subtree: true });
    return () => { watch.disconnect(); cleanups.forEach((c) => c()); };
  }, []);
  return null;
}
