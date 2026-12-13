/**
 * Gambar untuk dibagikan dari mode baca renungan: satu layar (Ayat, Renungan, Refleksi, Doa, Bagikan imanmu) digambar ulang
 * di kanvas 1080 x 1920 dengan latar gradasi warna tema. Fungsi murni di sini (mixHex, wrapText, fitText) bisa diuji tanpa peramban.
 */

export const IMG_W = 1080;
export const IMG_H = 1920;
export const DARK = "#0b0d16";

/** Campur warna heksa `hex` sebanyak pct% dengan `base` (seperti color-mix pada CSS). */
export function mixHex(hex: string, pct: number, base = DARK): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const k = Math.min(Math.max(pct, 0), 100) / 100;
  const c = [0, 1, 2].map((i) => Math.round(p(hex, i) * k + p(base, i) * (1 - k)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export type Measure = (s: string) => number;

/** Pecah teks per baris sesuai lebar; baris baru asli dipertahankan, kata yang lebih panjang dari lebar dipotong. */
export function wrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (measure(w) > maxWidth && w.length > 1) { // kata sangat panjang: potong
        let n = w.length - 1;
        while (n > 1 && measure(w.slice(0, n)) > maxWidth) n--;
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, n));
        w = w.slice(n);
      }
      const t = line ? `${line} ${w}` : w;
      if (line && measure(t) > maxWidth) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * Pilih ukuran huruf terbesar (dari `max` turun ke `min`) agar teks muat dalam `maxHeight`. Bila di ukuran terkecil masih meluap,
 * baris dipotong dan diakhiri "…".
 */
export function fitText(text: string, maxWidth: number, maxHeight: number, o: { max: number; min: number; lineHeight: number; measureAt: (size: number) => Measure }): { size: number; lines: string[]; cut: boolean } {
  for (let size = o.max; size >= o.min; size -= 2) {
    const lines = wrapText(text, maxWidth, o.measureAt(size));
    if (lines.length * size * o.lineHeight <= maxHeight) return { size, lines, cut: false };
  }
  const size = o.min;
  const m = o.measureAt(size);
  const all = wrapText(text, maxWidth, m);
  const keep = Math.max(1, Math.floor(maxHeight / (size * o.lineHeight)));
  const lines = all.slice(0, keep);
  let last = (lines[keep - 1] ?? "").replace(/[\s,.;:–-]+$/, "");
  while (last && m(`${last}…`) > maxWidth) last = last.slice(0, -1);
  lines[lines.length - 1] = `${last}…`;
  return { size, lines, cut: true };
}

export type ShareStep = "ayat" | "isi" | "refleksi" | "doa" | "bagikan";
export type ShareContent = { step: ShareStep; kicker: string; title?: string; text: string; reference?: string; footer: string };

/** Menggambar kartu ke kanvas. `sans` dan `serif` = daftar font CSS. */
export function drawCard(ctx: CanvasRenderingContext2D, c: ShareContent, o: { solid: string; accent: string; sans: string; serif: string }) {
  const PAD = 100, W = IMG_W - PAD * 2;
  const g = ctx.createLinearGradient(0, 0, IMG_W * 0.36, IMG_H);
  g.addColorStop(0, mixHex(o.solid, 72)); g.addColorStop(0.52, mixHex(o.solid, 26)); g.addColorStop(1, DARK);
  ctx.fillStyle = g; ctx.fillRect(0, 0, IMG_W, IMG_H);

  const serif = c.step === "ayat" || c.step === "refleksi" || c.step === "bagikan";
  const family = serif ? o.serif : o.sans;
  const weight = 500;
  const top = 260, bottom = IMG_H - 220;
  ctx.font = `800 60px ${o.sans}`;
  const titleLines = c.title ? wrapText(c.title, W, (t) => ctx.measureText(t).width).slice(0, 2) : [];
  const titleH = titleLines.length ? titleLines.length * 74 + 50 : 0, refH = c.reference ? 120 : 0, kickH = 90;
  const area = bottom - top - kickH - titleH - refH;
  const fit = fitText(c.text, W, area, {
    max: c.step === "isi" ? 50 : c.step === "doa" ? 58 : 76, min: c.step === "isi" ? 30 : 40, lineHeight: c.step === "isi" ? 1.62 : 1.42,
    measureAt: (size) => { ctx.font = `${weight} ${size}px ${family}`; return (s) => ctx.measureText(s).width; },
  });
  const textH = fit.lines.length * fit.size * (c.step === "isi" ? 1.62 : 1.42);
  const blockH = kickH + titleH + textH + refH;
  let y = Math.max(top, (IMG_H - blockH) / 2 - 20);

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = o.accent; ctx.font = `800 34px ${o.sans}`;
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = "6px";
  ctx.fillText(c.kicker.toUpperCase(), PAD, y + 34);
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px";
  y += kickH;
  if (titleLines.length) {
    ctx.fillStyle = "#fff"; ctx.font = `800 60px ${o.sans}`;
    titleLines.forEach((l, i) => ctx.fillText(l, PAD, y + 50 + i * 74));
    y += titleH;
  }
  ctx.fillStyle = c.step === "isi" ? "rgba(255,255,255,0.92)" : "#fff";
  ctx.font = `${weight} ${fit.size}px ${family}`;
  const lh = fit.size * (c.step === "isi" ? 1.62 : 1.42);
  fit.lines.forEach((l, i) => ctx.fillText(l, PAD, y + fit.size + i * lh));
  y += textH;
  if (c.reference) { ctx.fillStyle = o.accent; ctx.font = `800 44px ${o.sans}`; ctx.fillText(c.reference, PAD, y + 80); }

  ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.font = `700 30px ${o.sans}`; ctx.textAlign = "center";
  ctx.fillText(c.footer, IMG_W / 2, IMG_H - 110); ctx.textAlign = "left";
}
